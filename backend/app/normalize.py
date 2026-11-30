"""Cell-level parsing (SPEC §5.3). Format only, never business rules.

Each parser returns a Cell: the value it read, whether the cell was blank or
unreadable, and an optional pt-BR note describing a format fix. Notes are
information, not reasons; they never change a row's status.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Generic, TypeVar

T = TypeVar("T")


class CellState(StrEnum):
    OK = "ok"
    BLANK = "blank"
    UNREADABLE = "unreadable"


@dataclass(frozen=True)
class Cell(Generic[T]):
    raw: str
    state: CellState
    value: T | None = None
    note: str | None = None


def _blank(raw: str) -> Cell:
    return Cell(raw=raw, state=CellState.BLANK)


def _unreadable(raw: str) -> Cell:
    return Cell(raw=raw, state=CellState.UNREADABLE)


# --- codes ----------------------------------------------------------------------


def normalize_code(raw: str) -> Cell[str]:
    value = raw.strip()
    if not value:
        return _blank(raw)
    note = "Espaços removidos do código" if value != raw else None
    return Cell(raw=raw, state=CellState.OK, value=value, note=note)


def normalize_branch(raw: str) -> Cell[str]:
    """Trim and uppercase only. 'F0A' stays 'F0A': correcting it is not a format fix."""
    value = raw.strip().upper()
    if not value:
        return _blank(raw)
    note = f"Filial '{raw.strip()}' padronizada para '{value}'" if value != raw.strip() else None
    if note is None and value != raw:
        note = "Espaços removidos da filial"
    return Cell(raw=raw, state=CellState.OK, value=value, note=note)


def normalize_text(raw: str) -> Cell[str]:
    value = " ".join(raw.split())
    return Cell(raw=raw, state=CellState.OK, value=value) if value else _blank(raw)


# --- prices ---------------------------------------------------------------------

_PRICE_DOT = re.compile(r"\d+(\.\d{1,2})?")  # 12 · 12.9 · 12.90
_PRICE_BR = re.compile(r"(\d{1,3}(\.\d{3})+|\d+),\d{1,2}")  # 12,90 · 1.234,56
_CURRENCY = re.compile(r"^R\$\s*", re.IGNORECASE)

PRICE_QUANT = Decimal("0.01")


def parse_price(raw: str) -> Cell[Decimal]:
    """Accepts 12.90, 12, 12,90, R$ 12,90, 1.234,56. Anything else is unreadable.

    Ambiguous forms such as '1.234' (thousands or decimals?) are not guessed.
    """
    text = raw.strip()
    if not text:
        return _blank(raw)
    body = _CURRENCY.sub("", text).strip()
    if not body:
        return _unreadable(raw)

    if _PRICE_DOT.fullmatch(body):
        canonical = body
    elif _PRICE_BR.fullmatch(body):
        canonical = body.replace(".", "").replace(",", ".")
    else:
        return _unreadable(raw)

    try:
        value = Decimal(canonical).quantize(PRICE_QUANT)
    except InvalidOperation:
        return _unreadable(raw)
    note = None if body == canonical and body == text else f"Preço '{text}' lido como {value}"
    return Cell(raw=raw, state=CellState.OK, value=value, note=note)


# --- dates ----------------------------------------------------------------------

_DATE_ISO = re.compile(r"(\d{4})-(\d{2})-(\d{2})")
_DATE_BR = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})")  # DD/MM/YYYY and D/M/YYYY. Never MM/DD.


def parse_date(raw: str) -> Cell[date]:
    text = raw.strip()
    if not text:
        return _blank(raw)
    if m := _DATE_ISO.fullmatch(text):
        year, month, day = int(m[1]), int(m[2]), int(m[3])
        note = None
    elif m := _DATE_BR.fullmatch(text):
        day, month, year = int(m[1]), int(m[2]), int(m[3])
        note = "pending"
    else:
        return _unreadable(raw)
    try:
        value = date(year, month, day)  # rejects 31/02, and 12/31 (month 31)
    except ValueError:
        return _unreadable(raw)
    if note:
        note = f"Data '{text}' lida como {value.isoformat()}"
    return Cell(raw=raw, state=CellState.OK, value=value, note=note)


# --- rows -----------------------------------------------------------------------

FIELDS = (
    "id_linha", "cod_produto", "descricao_produto", "filial",
    "preco_promocional", "data_inicio", "data_fim", "solicitante",
)


@dataclass(frozen=True)
class AiRead:
    """A value the AI read because no rule could (SPEC §7.2). Filled in by the caller."""

    field: str  # "preco_promocional" | "data_inicio" | "data_fim"
    raw: str
    value: Decimal | date


@dataclass(frozen=True)
class NormalizedRow:
    line_number: int
    source_row_id: str
    raw: dict[str, str]
    product_code: Cell[str]
    description: Cell[str]
    branch_code: Cell[str]
    promo_price: Cell[Decimal]
    start_date: Cell[date]
    end_date: Cell[date]
    requester: Cell[str]
    ai_reads: tuple[AiRead, ...] = field(default_factory=tuple)

    @property
    def notes(self) -> list[str]:
        cells = (self.product_code, self.branch_code, self.promo_price, self.start_date, self.end_date)
        return [c.note for c in cells if c.note]


def normalize_row(line_number: int, source_row_id: str, cells: dict[str, str]) -> NormalizedRow:
    """`cells` maps canonical field names (FIELDS) to raw text; missing optional fields are blank."""
    get = lambda name: cells.get(name, "")  # noqa: E731
    return NormalizedRow(
        line_number=line_number,
        source_row_id=source_row_id,
        raw=dict(cells),
        product_code=normalize_code(get("cod_produto")),
        description=normalize_text(get("descricao_produto")),
        branch_code=normalize_branch(get("filial")),
        promo_price=parse_price(get("preco_promocional")),
        start_date=parse_date(get("data_inicio")),
        end_date=parse_date(get("data_fim")),
        requester=normalize_text(get("solicitante")),
    )
