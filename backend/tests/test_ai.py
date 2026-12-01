"""AI output is always checked by code; failures fall back silently. No network here."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient

import main
from app import ai

CATALOG = {
    "1042": {"description": "Queijo Mussarela kg", "current_price": 46.11},
    "1058": {"description": "Torrada 160g", "current_price": 28.28},
}


@pytest.fixture
def ai_on(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    """Pretend a key is set and script the model's JSON answers."""
    answers: list[Any] = []
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")
    monkeypatch.setattr(ai, "_ask_json", lambda system, user, schema, max_tokens: answers.pop(0) if answers else None)
    return answers


def _row(**over: Any) -> ai.RowForAi:
    context = {
        "linha": "P-073", "produto": "1042", "preco_promocional": 4.65, "solicitante": "Renata Alves",
        "motivos": [{"codigo": "deep_discount", "fatos": {"discount_pct": 90, "current_price": "46.11", "price": "4.65"}}],
    }
    return ai.RowForAi(**{"row_id": 7, "reason_id": 70, "context": context, "wants_suggestion": False, **over})


# --- guardrail ------------------------------------------------------------------------

@pytest.mark.parametrize(
    "text",
    [
        "Mussarela a R$ 4,65 está 90% abaixo do preço atual (R$ 46,11). Confirme com Renata Alves.",
        "Preço 4.65 contra 46,11 na linha P-073 do produto 1042.",
        "Promoção de 13/12/2026 a 22/12 parece correta.",
    ],
)
def test_grounded_numbers_pass(text: str) -> None:
    facts = ["4.65", "46.11", 90, "P-073", "1042", "2026-12-13", "2026-12-22"]
    assert ai.numbers_are_grounded(text, facts)


@pytest.mark.parametrize("text", ["Desconto de 89% sobre R$ 46,11.", "Custa R$ 5,00 no concorrente.", "Válida até 31/12."])
def test_invented_numbers_fail(text: str) -> None:
    assert not ai.numbers_are_grounded(text, ["4.65", "46.11", 90])


def test_branch_codes_are_not_numbers() -> None:
    assert ai.numbers_are_grounded("Filial F06 está ativa.", [])


# --- 7.1 / 7.3 ------------------------------------------------------------------------

def test_explain_keeps_checked_text_and_discards_invented_numbers(ai_on: list[Any]) -> None:
    good, bad = _row(), _row(row_id=8, reason_id=80)
    ai_on.append({"linhas": [
        {"row_id": 7, "explicacao": "R$ 4,65 é 90% abaixo de R$ 46,11; confirme com Renata Alves.", "codigo_sugerido": None},
        {"row_id": 8, "explicacao": "Preço 12% abaixo do mercado.", "codigo_sugerido": None},
        {"row_id": 999, "explicacao": "linha que não existe", "codigo_sugerido": None},
    ]})
    assert ai.explain([good, bad], CATALOG) == {70: "R$ 4,65 é 90% abaixo de R$ 46,11; confirme com Renata Alves."}


def test_suggestion_must_exist_in_catalog_and_is_never_applied(ai_on: list[Any]) -> None:
    rows = [_row(wants_suggestion=True), _row(row_id=8, reason_id=80, wants_suggestion=True)]
    ai_on.append({"linhas": [
        {"row_id": 7, "explicacao": "Descrição não bate com o código.", "codigo_sugerido": "1058"},
        {"row_id": 8, "explicacao": "Descrição não bate com o código.", "codigo_sugerido": "9999"},
    ]})
    notes = ai.explain(rows, CATALOG)
    assert notes[70].endswith("Sugestão (não aplicada): produto 1058 · Torrada 160g.")
    assert notes[80] == "Descrição não bate com o código."


def test_explain_falls_back_on_failure(ai_on: list[Any]) -> None:
    assert ai.explain([_row()], CATALOG) == {}  # no scripted answer -> None from the model


def test_no_key_means_no_call(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(ai, "_ask_json", lambda *a, **k: pytest.fail("must not call the API without a key"))
    assert ai.explain([_row()], CATALOG) == {}
    assert ai.propose_mapping(["a"], [["1"]]) is None
    assert ai.read_values([ai.UnreadableCell("0:preco_promocional", "preco_promocional", "doze")], date(2026, 11, 30)) == {}


def test_enrich_endpoint_without_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    response = TestClient(main.app).post("/svc/api/enrich/1")
    assert response.status_code == 200 and response.json()["ai"] == "disabled"


# --- 7.2 mapping ------------------------------------------------------------------------

HEADERS = ["Item", "Ponto de venda", "Oferta", "De", "Ate", "Obs"]
PREVIEW = [["1001", "F01", "16,00", "07/12/2026", "14/12/2026", "x"], ["1002", "f02", "5.10", "2026-12-08", "2026-12-20", ""]]
GOOD = {"Item": "cod_produto", "Ponto de venda": "filial", "Oferta": "preco_promocional", "De": "data_inicio", "Ate": "data_fim", "Obs": "ignore"}


def test_mapping_checks_accept_plausible_proposal() -> None:
    assert ai.check_mapping(GOOD, HEADERS, PREVIEW) == GOOD


@pytest.mark.parametrize(
    "change",
    [
        {"Obs": "filial"},  # field used twice
        {"Ate": "ignore"},  # required field missing
        {"Oferta": "valor"},  # unknown field
        {"Item": "filial", "Ponto de venda": "cod_produto"},  # codes don't look like branches
        {"De": "preco_promocional", "Oferta": "data_inicio"},  # dates aren't prices
    ],
)
def test_mapping_checks_reject_bad_proposals(change: dict[str, str]) -> None:
    assert ai.check_mapping({**GOOD, **change}, HEADERS, PREVIEW) is None


def test_propose_mapping_goes_through_checks(ai_on: list[Any]) -> None:
    ai_on.append({"mapeamento": [{"coluna": h, "campo": f} for h, f in GOOD.items()]})
    assert ai.propose_mapping(HEADERS, PREVIEW) == GOOD


# --- 7.2 value reader -------------------------------------------------------------------

def test_read_values_type_checks(ai_on: list[Any]) -> None:
    cells = [
        ai.UnreadableCell("0:data_inicio", "data_inicio", "1º de dezembro"),
        ai.UnreadableCell("1:preco_promocional", "preco_promocional", "doze e noventa"),
        ai.UnreadableCell("2:preco_promocional", "preco_promocional", "barato"),
        ai.UnreadableCell("3:data_fim", "data_fim", "fim do mês"),
    ]
    ai_on.append({"valores": [
        {"id": "0:data_inicio", "valor": "2026-12-01"},
        {"id": "1:preco_promocional", "valor": "12.90"},
        {"id": "2:preco_promocional", "valor": "cerca de 10"},
        {"id": "3:data_fim", "valor": "2026-02-31"},
    ]})
    assert ai.read_values(cells, date(2026, 11, 30)) == {"0:data_inicio": date(2026, 12, 1), "1:preco_promocional": Decimal("12.90")}
