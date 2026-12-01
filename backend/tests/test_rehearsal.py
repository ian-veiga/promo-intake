"""Messy files for the live test (SPEC §12), end to end through /process with a fake DB."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from tests.test_process import fake_db, post  # noqa: F401  (fixture re-export)

FIX = Path(__file__).parent / "fixtures"


@pytest.fixture(autouse=True)
def no_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)


def _statuses(fake: dict[str, Any]) -> dict[str, str]:
    return {r["source_row_id"]: r["status"] for r in fake["payload"]["rows"]}


def test_renamed_columns_comma_extra_column_blank_line(fake_db: dict[str, Any]) -> None:  # noqa: F811
    response = post((FIX / "renomeada_virgula.csv").read_bytes(), name="renomeada_virgula.csv")
    assert response.status_code == 200, response.text
    assert response.json()["counts"] | {"upload_id": 0} == {
        "upload_id": 0, "received": 5, "registered": 2, "review": 1, "rejected": 2,
    }
    rows = {r["source_row_id"]: r for r in fake_db["payload"]["rows"]}
    assert rows["L-002"]["branch_code"] == "F02" and rows["L-002"]["promo_price"] == "6.50"
    assert rows["L-003"]["primary_reason"] == "date_invalid"  # '1º de dezembro' without AI
    assert rows["L-005"]["primary_reason"] == "branch_not_found"  # F0A is never corrected


def test_unknown_headers_cp1252_need_confirmation(fake_db: dict[str, Any]) -> None:  # noqa: F811
    content = (FIX / "colunas_desconhecidas_cp1252.csv").read_bytes()
    first = post(content, name="colunas.csv")
    assert first.status_code == 422 and first.json()["error"] == "missing_columns"
    assert first.json()["headers"][4] == "Até"  # cp1252 decoded
    mapping = {"Item": "cod_produto", "Ponto de venda": "filial", "Oferta": "preco_promocional",
               "De": "data_inicio", "Até": "data_fim", "Solicitação": "solicitante"}
    second = post(content, name="colunas.csv", mapping=json.dumps(mapping))
    assert second.status_code == 200, second.text
    assert second.json()["counts"]["received"] == 5
    assert fake_db["payload"]["upload"]["mapping_source"] == "ai_confirmed"


def test_resent_file_with_one_corrected_row_is_a_new_upload(fake_db: dict[str, Any]) -> None:  # noqa: F811
    original = (FIX.parents[2] / "data" / "promocoes_semana.csv").read_bytes()
    assert post(original).status_code == 200
    resent = post((FIX / "reenvio_corrigido.csv").read_bytes(), name="reenvio_corrigido.csv")
    assert resent.status_code == 200, resent.text  # different bytes -> different hash -> processed
    assert _statuses(fake_db)["P-011"] == "registered"
