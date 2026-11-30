"""Rules engine (SPEC §5.4). A PURE function: no database, network or AI calls.

Reference data and existing promotions are passed in. The status of every row comes
only from here: rejected if any reject reason, else review if any review reason,
else registered. Every applicable reason is kept; the primary one is the lowest
priority number.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal

from app.normalize import CellState, NormalizedRow
from app.reasons import (
    DEEP_DISCOUNT,
    MAX_DURATION_DAYS,
    Reason,
    Severity,
    Status,
    discount_pct,
    make_reason,
)


@dataclass(frozen=True)
class Product:
    code: str
    description: str
    current_price: Decimal
    cost: Decimal


@dataclass(frozen=True)
class Branch:
    code: str
    is_active: bool


@dataclass(frozen=True)
class ExistingPromotion:
    """A promotion from an earlier upload: registered, or still pending review."""

    product_code: str
    branch_code: str
    promo_price: Decimal
    start_date: date
    end_date: date
    upload_id: int
    row_label: str  # id_linha as sent (or line number) in that upload
    state: Literal["registered", "review"]


@dataclass(frozen=True)
class ReferenceData:
    products: dict[str, Product]
    branches: dict[str, Branch]
    existing: tuple[ExistingPromotion, ...] = ()


@dataclass(frozen=True)
class RowResult:
    line_number: int
    source_row_id: str
    status: Status
    reasons: tuple[Reason, ...]  # sorted by priority (most serious first)
    suggested_product_code: str | None

    @property
    def primary_reason(self) -> str | None:
        return self.reasons[0].code if self.reasons else None


def _match_key(text: str) -> str:
    """Exact description match, ignoring case and repeated spaces. Not fuzzy."""
    return " ".join(text.split()).casefold()


def _overlaps(a_start: date, a_end: date, b_start: date, b_end: date) -> bool:
    """Inclusive ranges, same semantics as daterange(start, end, '[]') in the DB."""
    return a_start <= b_end and b_start <= a_end


@dataclass
class _Work:
    """Mutable per-row state while rules run."""

    row: NormalizedRow
    reasons: list[Reason]
    product_code: str | None  # code used for checks (sent code, or suggestion)
    suggested_code: str | None
    branch: str | None
    price: Decimal | None
    start: date | None
    end: date | None

    @property
    def rejected(self) -> bool:
        return any(r.severity is Severity.REJECT for r in self.reasons)

    @property
    def key(self) -> tuple[str, str, Decimal, date, date] | None:
        parts = (self.product_code, self.branch, self.price, self.start, self.end)
        return parts if all(p is not None for p in parts) else None  # type: ignore[return-value]


def _ai_value(row: NormalizedRow, field: str) -> tuple[object, Reason] | None:
    for read in row.ai_reads:
        if read.field == field:
            return read.value, make_reason("ai_read_value", raw=read.raw, value=read.value, field=field)
    return None


def _check_row(row: NormalizedRow, ref: ReferenceData, received_on: date) -> _Work:
    reasons: list[Reason] = []
    by_description = {_match_key(p.description): p.code for p in ref.products.values()}

    # Product
    product_code: str | None = None
    suggested: str | None = None
    code_cell = row.product_code
    if code_cell.state is CellState.BLANK:
        match = by_description.get(_match_key(row.description.value or "")) if row.description.value else None
        if match:
            suggested = product_code = match
            reasons.append(make_reason("code_from_description", suggested_code=match))
        else:
            reasons.append(make_reason("product_missing"))
    else:
        product_code = code_cell.value
        if product_code not in ref.products:
            reasons.append(make_reason("product_not_found", code=product_code))
        elif row.description.value and _match_key(row.description.value) != _match_key(
            ref.products[product_code].description
        ):
            reasons.append(make_reason(
                "description_mismatch",
                sent=row.description.value,
                code=product_code,
                catalog=ref.products[product_code].description,
            ))

    # Branch
    branch = row.branch_code.value
    if row.branch_code.state is CellState.BLANK:
        reasons.append(make_reason("branch_missing"))
    elif branch not in ref.branches:
        reasons.append(make_reason("branch_not_found", branch=branch))
    elif not ref.branches[branch].is_active:
        reasons.append(make_reason("branch_inactive", branch=branch))

    # Price
    price: Decimal | None = None
    if row.promo_price.state is CellState.BLANK:
        reasons.append(make_reason("price_missing"))
    else:
        if row.promo_price.state is CellState.OK:
            price = row.promo_price.value
        elif ai := _ai_value(row, "preco_promocional"):
            price = ai[0] if isinstance(ai[0], Decimal) else None
            if price is not None:
                reasons.append(ai[1])
        if price is None or price <= 0:
            reasons.append(make_reason("price_invalid"))
            price = None

    # Dates
    dates: dict[str, date | None] = {}
    blank_date = unreadable_date = False
    for field, cell in (("data_inicio", row.start_date), ("data_fim", row.end_date)):
        dates[field] = None
        if cell.state is CellState.BLANK:
            blank_date = True
        elif cell.state is CellState.OK:
            dates[field] = cell.value
        elif (ai := _ai_value(row, field)) and isinstance(ai[0], date):
            dates[field] = ai[0]
            reasons.append(ai[1])
        else:
            unreadable_date = True
    if blank_date:
        reasons.append(make_reason("date_missing"))
    elif unreadable_date:
        reasons.append(make_reason("date_invalid"))
    start, end = dates["data_inicio"], dates["data_fim"]

    if start is not None and end is not None:
        if end < start:
            reasons.append(make_reason("dates_inverted", start=start, end=end))
        if end < received_on:
            reasons.append(make_reason("already_expired", end=end, received_on=received_on))
        elif start < received_on:
            reasons.append(make_reason("start_in_past", start=start, received_on=received_on))
        days = (end - start).days
        if days > MAX_DURATION_DAYS:
            reasons.append(make_reason("long_duration", days=days, start=start, end=end))

    # Price against the catalog (using the suggested product when the code was blank)
    product = ref.products.get(product_code) if product_code else None
    if product is not None and price is not None:
        if price < product.cost:
            reasons.append(make_reason("price_below_cost", price=price, cost=product.cost))
        if (product.current_price - price) / product.current_price > DEEP_DISCOUNT:
            reasons.append(make_reason(
                "deep_discount",
                discount_pct=discount_pct(product.current_price, price),
                current_price=product.current_price,
                price=price,
            ))
        if price >= product.current_price:
            reasons.append(make_reason("price_not_below_current", price=price, current_price=product.current_price))

    return _Work(row, reasons, product_code, suggested, branch, price, start, end)


def _status(reasons: list[Reason]) -> Status:
    if any(r.severity is Severity.REJECT for r in reasons):
        return Status.REJECTED
    if reasons:
        return Status.REVIEW
    return Status.REGISTERED


def validate(
    rows: list[NormalizedRow] | tuple[NormalizedRow, ...],
    ref: ReferenceData,
    received_on: date,
) -> list[RowResult]:
    work = [_check_row(row, ref, received_on) for row in rows]

    # duplicate_in_file: a later row identical to an earlier one.
    first_seen: dict[tuple, _Work] = {}
    for w in work:
        if (key := w.key) is None:
            continue
        if key in first_seen:
            w.reasons.append(make_reason("duplicate_in_file", other_row=first_seen[key].row.source_row_id))
        else:
            first_seen[key] = w

    # already_registered: identical to a promotion registered in an earlier upload.
    registered = {
        (e.product_code, e.branch_code, e.promo_price, e.start_date, e.end_date): e
        for e in ref.existing
        if e.state == "registered"
    }
    for w in work:
        if (key := w.key) is not None and (e := registered.get(key)) is not None:
            w.reasons.append(make_reason("already_registered", upload_id=e.upload_id, other_row=e.row_label))

    # conflict_in_file: only rows with no reject reason take part.
    candidates = [w for w in work if not w.rejected and w.key is not None]
    for i, a in enumerate(candidates):
        for b in candidates[i + 1:]:
            same_pair = a.product_code == b.product_code and a.branch == b.branch
            if same_pair and a.key != b.key and _overlaps(a.start, a.end, b.start, b.end):  # type: ignore[arg-type]
                a.reasons.append(make_reason("conflict_in_file", other_row=b.row.source_row_id))
                b.reasons.append(make_reason("conflict_in_file", other_row=a.row.source_row_id))

    # conflict_existing: overlaps a registered or pending-review promotion from an earlier upload.
    for w in candidates:
        for e in ref.existing:
            if (
                e.product_code == w.product_code
                and e.branch_code == w.branch
                and _overlaps(w.start, w.end, e.start_date, e.end_date)  # type: ignore[arg-type]
            ):
                w.reasons.append(make_reason("conflict_existing", upload_id=e.upload_id, other_row=e.row_label))

    results: list[RowResult] = []
    for w in work:
        ordered = tuple(sorted(w.reasons, key=lambda r: r.priority))
        results.append(RowResult(
            line_number=w.row.line_number,
            source_row_id=w.row.source_row_id,
            status=_status(w.reasons),
            reasons=ordered,
            suggested_product_code=w.suggested_code,
        ))
    return results
