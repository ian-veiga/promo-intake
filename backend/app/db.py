"""Supabase access (server side only) through PostgREST with the secret key.

All writes go through Postgres functions (CLAUDE.md rule 10). Errors raised here carry
a user-facing pt-BR message.
"""

from __future__ import annotations

import os
from datetime import date
from decimal import Decimal
from typing import Any

import httpx

from app.validate import Branch, ExistingPromotion, Product, ReferenceData

TIMEOUT_S = 30.0


class DbError(Exception):
    def __init__(self, message: str, *, status: int = 502, kind: str = "db_error") -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.kind = kind


def _client() -> httpx.Client:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SECRET_KEY", "")
    if not url or not key:
        raise DbError("Banco de dados não configurado (SUPABASE_URL / SUPABASE_SECRET_KEY).", status=500)
    return httpx.Client(base_url=f"{url}/rest/v1", headers={"apikey": key}, timeout=TIMEOUT_S)


def _raise_for(response: httpx.Response, action: str) -> None:
    if not response.is_error:
        return
    try:
        body = response.json()
    except ValueError:
        body = {}
    message = body.get("message") or response.text[:300]
    if body.get("hint") == "duplicate_file":
        raise DbError(message, status=409, kind="duplicate_file")
    if body.get("hint") == "conflict":
        raise DbError(message, status=409, kind="conflict")
    if body.get("code") in {"P0002", "22023"}:  # no_data_found / invalid_parameter_value
        raise DbError(message, status=400, kind="invalid")
    raise DbError(f"Erro ao {action}: {message}", status=502)


def _get(client: httpx.Client, path: str, params: dict[str, str]) -> list[dict[str, Any]]:
    try:
        response = client.get(path, params=params)
    except httpx.HTTPError as exc:
        raise DbError(f"Não foi possível conectar ao banco ({exc.__class__.__name__}).") from exc
    _raise_for(response, f"ler {path}")
    return response.json()


def _rpc(name: str, args: dict[str, Any], action: str) -> Any:
    with _client() as client:
        try:
            response = client.post(f"/rpc/{name}", json=args)
        except httpx.HTTPError as exc:
            raise DbError(f"Não foi possível conectar ao banco ({exc.__class__.__name__}).") from exc
        _raise_for(response, action)
        return response.json()


def load_reference(product_codes: set[str]) -> ReferenceData:
    """Catalog, branches and existing promotions for the products present in the file."""
    with _client() as client:
        products = {
            p["code"]: Product(p["code"], p["description"], Decimal(str(p["current_price"])), Decimal(str(p["cost"])))
            for p in _get(client, "/products", {"select": "code,description,current_price,cost"})
        }
        branches = {b["code"]: Branch(b["code"], b["is_active"]) for b in _get(client, "/branches", {"select": "code,is_active"})}
        existing: list[ExistingPromotion] = []
        codes = sorted(c for c in product_codes if c in products)
        if codes:
            quoted = ",".join(f'"{c}"' for c in codes)
            for e in _get(client, "/v_existing_promotions", {"select": "*", "product_code": f"in.({quoted})"}):
                existing.append(ExistingPromotion(
                    product_code=e["product_code"],
                    branch_code=e["branch_code"],
                    promo_price=Decimal(str(e["promo_price"])).quantize(Decimal("0.01")),
                    start_date=date.fromisoformat(e["start_date"]),
                    end_date=date.fromisoformat(e["end_date"]),
                    upload_id=e["upload_id"],
                    row_label=e["row_label"],
                    state=e["state"],
                ))
    return ReferenceData(products=products, branches=branches, existing=tuple(existing))


def find_upload_by_hash(file_hash: str) -> dict[str, Any] | None:
    with _client() as client:
        rows = _get(client, "/uploads", {"select": "id,uploaded_at", "file_hash": f"eq.{file_hash}"})
    return rows[0] if rows else None


def ingest_upload(payload: dict[str, Any]) -> dict[str, Any]:
    return _rpc("ingest_upload", {"p": payload}, "gravar o lote")


def approve_row(row_id: int, note: str | None) -> dict[str, Any]:
    return _rpc("approve_row", {"p_row_id": row_id, "p_note": note}, "aprovar a linha")


def reject_row(row_id: int, note: str) -> dict[str, Any]:
    return _rpc("reject_row", {"p_row_id": row_id, "p_note": note}, "rejeitar a linha")


def rows_for_enrich(upload_id: int) -> list[dict[str, Any]]:
    """Review/rejected rows of an upload with their reasons (for AI explanations)."""
    with _client() as client:
        return _get(client, "/received_rows", {
            "select": "id,source_row_id,line_number,product_code,description,branch_code,promo_price,"
                      "start_date,end_date,requester,status,primary_reason,raw,"
                      "row_reasons(id,code,priority,message,facts,ai_explanation)",
            "upload_id": f"eq.{upload_id}",
            "status": "neq.registered",
            "order": "line_number.asc",
        })


def catalog() -> dict[str, dict[str, Any]]:
    with _client() as client:
        rows = _get(client, "/products", {"select": "code,description,current_price", "order": "code"})
    return {r["code"]: {"description": r["description"], "current_price": r["current_price"]} for r in rows}


def save_ai_notes(notes: dict[int, str]) -> int:
    payload = [{"reason_id": rid, "text": text} for rid, text in notes.items()]
    return _rpc("save_ai_notes", {"p": payload}, "gravar as explicações")
