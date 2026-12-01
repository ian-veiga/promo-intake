"""Glue between reader → normalize → validate and the ingest payload. No I/O here."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from app.normalize import NormalizedRow, normalize_row
from app.reader import ReadResult
from app.reasons import Status
from app.validate import RowResult


def normalize_all(read: ReadResult) -> list[NormalizedRow]:
    return [normalize_row(r.line_number, r.cells.get("id_linha", ""), r.cells) for r in read.rows]


def product_codes(rows: list[NormalizedRow]) -> set[str]:
    return {r.product_code.value for r in rows if r.product_code.value}


def _iso(value: date | None) -> str | None:
    return value.isoformat() if value else None


def _money(value: Decimal | None) -> str | None:
    return f"{value:.2f}" if value is not None else None


def _value(row: NormalizedRow, field: str, cell_value: Any) -> Any:
    """Normalized value, or the AI-read value when the cell itself was unreadable."""
    if cell_value is not None:
        return cell_value
    return next((a.value for a in row.ai_reads if a.field == field), None)


def build_payload(
    *,
    file_name: str,
    read: ReadResult,
    rows: list[NormalizedRow],
    results: list[RowResult],
    received_on: date,
    mapping_source: str,
) -> dict[str, Any]:
    payload_rows: list[dict[str, Any]] = []
    for row, result in zip(rows, results, strict=True):
        payload_rows.append({
            "line_number": row.line_number,
            "source_row_id": row.source_row_id or None,
            "raw": row.raw,
            "product_code": row.product_code.value,
            "description": row.description.value,
            "branch_code": row.branch_code.value,
            "promo_price": _money(_value(row, "preco_promocional", row.promo_price.value)),
            "start_date": _iso(_value(row, "data_inicio", row.start_date.value)),
            "end_date": _iso(_value(row, "data_fim", row.end_date.value)),
            "requester": row.requester.value,
            "suggested_product_code": result.suggested_product_code,
            "status": result.status.value,
            "primary_reason": result.primary_reason,
            "normalization_notes": row.notes,
            "reasons": [
                {
                    "code": r.code,
                    "severity": r.severity.value,
                    "priority": r.priority,
                    "message": r.message,
                    "facts": r.facts,
                }
                for r in result.reasons
            ],
        })
    return {
        "upload": {
            "file_name": file_name,
            "file_hash": read.file_hash,
            "received_on": received_on.isoformat(),
            "column_mapping": read.mapping.mapping,
            "mapping_source": mapping_source,
        },
        "rows": payload_rows,
    }


def counts(results: list[RowResult]) -> dict[str, int]:
    out = {s.value: 0 for s in Status}
    for r in results:
        out[r.status.value] += 1
    return {"received": len(results), **out}

