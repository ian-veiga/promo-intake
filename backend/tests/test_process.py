"""/process end to end with the database replaced by in-memory fakes."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

import main
from app import db
from app.validate import ReferenceData
from tests.conftest import DATA_DIR

FIXTURE = (DATA_DIR / "promocoes_semana.csv").read_bytes()


@pytest.fixture
def fake_db(monkeypatch: pytest.MonkeyPatch, reference: ReferenceData) -> dict[str, Any]:
    state: dict[str, Any] = {"uploads": {}, "payload": None}

    def ingest(payload: dict[str, Any]) -> dict[str, Any]:
        state["payload"] = payload
        rows = payload["rows"]
        upload_id = len(state["uploads"]) + 1
        state["uploads"][payload["upload"]["file_hash"]] = {"id": upload_id, "uploaded_at": "2026-12-01T10:00:00Z"}
        by = lambda s: sum(1 for r in rows if r["status"] == s)  # noqa: E731
        return {"upload_id": upload_id, "received": len(rows), "registered": by("registered"),
                "review": by("review"), "rejected": by("rejected")}

    monkeypatch.setattr(db, "load_reference", lambda codes: reference)
    monkeypatch.setattr(db, "find_upload_by_hash", lambda h: state["uploads"].get(h))
    monkeypatch.setattr(db, "ingest_upload", ingest)
    return state


def post(content: bytes, name: str = "promocoes_semana.csv", **form: str):
    client = TestClient(main.app)
    data = {"received_on": "2026-11-30", **form}
    return client.post("/svc/api/process", files={"file": (name, content, "text/csv")}, data=data)


def test_process_fixture(fake_db: dict[str, Any]) -> None:
    response = post(FIXTURE)
    assert response.status_code == 200, response.text
    assert response.json()["counts"] == {"upload_id": 1, "received": 150, "registered": 76, "review": 35, "rejected": 39}
    payload = fake_db["payload"]
    assert payload["upload"]["mapping_source"] == "rules" and len(payload["upload"]["file_hash"]) == 64
    p050 = next(r for r in payload["rows"] if r["source_row_id"] == "P-050")
    assert (p050["branch_code"], p050["promo_price"], p050["start_date"]) == ("F04", "12.84", "2026-12-01")
    assert p050["raw"]["preco_promocional"] == "R$ 12,84"
    p073 = next(r for r in payload["rows"] if r["source_row_id"] == "P-073")
    assert p073["primary_reason"] == "price_below_cost" and len(p073["reasons"]) == 2


def test_same_file_twice_is_refused(fake_db: dict[str, Any]) -> None:
    assert post(FIXTURE).status_code == 200
    second = post(FIXTURE)
    assert second.status_code == 409 and second.json()["error"] == "duplicate_file"
    assert second.json()["message"] == "Este arquivo já foi processado em 01/12/2026 às 07:00."


def test_missing_columns_are_reported(fake_db: dict[str, Any]) -> None:
    response = post("codigo;loja;valor\n1001;F01;12.90\n".encode())
    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "missing_columns" and "data de início" in body["message"]
    assert fake_db["payload"] is None


def test_confirmed_mapping_is_used(fake_db: dict[str, Any]) -> None:
    content = "Item;Ponto de venda;Oferta;De;Ate\n1001;F01;16,00;07/12/2026;14/12/2026\n".encode()
    mapping = '{"Item":"cod_produto","Ponto de venda":"filial","Oferta":"preco_promocional","De":"data_inicio","Ate":"data_fim"}'
    response = post(content, mapping=mapping)
    assert response.status_code == 200, response.text
    assert fake_db["payload"]["upload"]["mapping_source"] == "ai_confirmed"
    assert response.json()["counts"]["registered"] == 1


@pytest.mark.parametrize(
    ("name", "content", "form", "status"),
    [
        ("planilha.xlsx", b"x", {}, 400),
        ("a.csv", b"", {}, 400),
        ("a.csv", b"a;b\n1;2\n", {"received_on": "30/11/2026"}, 400),
    ],
)
def test_bad_requests(fake_db: dict[str, Any], name: str, content: bytes, form: dict[str, str], status: int) -> None:
    assert post(content, name=name, **form).status_code == status
