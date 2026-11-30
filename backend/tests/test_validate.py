"""The provided file is the contract (SPEC §6). Do not edit the expected lists without Ian's OK."""

from __future__ import annotations

from collections import Counter
from datetime import date
from decimal import Decimal

import pytest

from app.normalize import AiRead, normalize_row
from app.reader import parse_csv
from app.reasons import CATALOGUE, Status
from app.validate import ExistingPromotion, ReferenceData, RowResult, validate
from tests.conftest import DATA_DIR, make_row

RECEIVED_ON = date(2026, 11, 30)


def _ids(prefix_list: str) -> set[str]:
    return {s.strip() for s in prefix_list.split(",")}


# Copied verbatim from SPEC.md §6.
EXPECTED = {
    Status.REGISTERED: _ids(
        "P-001, P-002, P-003, P-008, P-009, P-010, P-014, P-016, P-017, P-022, P-024, P-025, P-026, "
        "P-027, P-028, P-029, P-030, P-034, P-035, P-036, P-037, P-039, P-040, P-042, P-046, P-047, "
        "P-048, P-050, P-051, P-052, P-054, P-056, P-059, P-061, P-062, P-063, P-065, P-070, P-075, "
        "P-076, P-079, P-080, P-082, P-086, P-090, P-093, P-097, P-098, P-100, P-101, P-104, P-105, "
        "P-106, P-110, P-111, P-115, P-117, P-119, P-120, P-122, P-128, P-130, P-131, P-132, P-133, "
        "P-134, P-135, P-136, P-137, P-138, P-140, P-142, P-143, P-148, P-149, P-150"
    ),
    Status.REVIEW: _ids(
        "P-004, P-005, P-007, P-012, P-015, P-018, P-031, P-032, P-041, P-043, P-044, P-045, P-049, "
        "P-053, P-058, P-066, P-072, P-073, P-078, P-081, P-084, P-085, P-089, P-091, P-092, P-094, "
        "P-095, P-096, P-099, P-103, P-109, P-112, P-123, P-126, P-145"
    ),
    Status.REJECTED: _ids(
        "P-006, P-011, P-013, P-019, P-020, P-021, P-023, P-033, P-038, P-055, P-057, P-060, P-064, "
        "P-067, P-068, P-069, P-071, P-074, P-077, P-083, P-087, P-088, P-102, P-107, P-108, P-113, "
        "P-114, P-116, P-118, P-121, P-124, P-125, P-127, P-129, P-139, P-141, P-144, P-146, P-147"
    ),
}

EXPECTED_REJECTED_BY_PRIMARY = {
    "product_not_found": 8, "branch_not_found": 5, "branch_missing": 1, "branch_inactive": 3,
    "price_missing": 3, "date_missing": 3, "dates_inverted": 6, "already_expired": 5, "duplicate_in_file": 5,
}

TWO_PROBLEM_ROWS = {"P-011", "P-013", "P-023", "P-074", "P-146"}


@pytest.fixture(scope="module")
def fixture_results(reference: ReferenceData) -> list[RowResult]:
    read = parse_csv((DATA_DIR / "promocoes_semana.csv").read_bytes())
    rows = [normalize_row(r.line_number, r.cells["id_linha"], r.cells) for r in read.rows]
    return validate(rows, reference, RECEIVED_ON)


def _describe(results: list[RowResult], ids: set[str]) -> str:
    by_id = {r.source_row_id: r for r in results}
    return "\n".join(
        f"  {i}: {by_id[i].status.value} <- {[r.code for r in by_id[i].reasons]}" for i in sorted(ids) if i in by_id
    )


def test_fixture_totals(fixture_results: list[RowResult]) -> None:
    counts = Counter(r.status for r in fixture_results)
    assert len(fixture_results) == 150
    assert counts == {Status.REGISTERED: 76, Status.REVIEW: 35, Status.REJECTED: 39}


@pytest.mark.parametrize("status", list(Status))
def test_fixture_exact_rows(fixture_results: list[RowResult], status: Status) -> None:
    got = {r.source_row_id for r in fixture_results if r.status is status}
    missing, extra = EXPECTED[status] - got, got - EXPECTED[status]
    assert not missing and not extra, (
        f"{status.value}: missing\n{_describe(fixture_results, missing)}\nextra\n{_describe(fixture_results, extra)}"
    )


def test_fixture_rejected_by_primary_reason(fixture_results: list[RowResult]) -> None:
    got = Counter(r.primary_reason for r in fixture_results if r.status is Status.REJECTED)
    assert got == EXPECTED_REJECTED_BY_PRIMARY


def test_fixture_two_problem_rows_keep_both_reasons(fixture_results: list[RowResult]) -> None:
    multi = {
        r.source_row_id
        for r in fixture_results
        if r.status is Status.REJECTED and len(r.reasons) > 1
    }
    assert multi == TWO_PROBLEM_ROWS
    for r in fixture_results:
        if r.source_row_id in TWO_PROBLEM_ROWS:
            assert "price_below_cost" in [x.code for x in r.reasons]


def test_fixture_messages_are_traceable(fixture_results: list[RowResult]) -> None:
    p073 = next(r for r in fixture_results if r.source_row_id == "P-073")
    assert [x.message for x in p073.reasons] == [
        "Preço R$ 4,65 abaixo do custo R$ 33,14.",
        "Desconto de 90% sobre o preço atual R$ 46,11.",
    ]
    assert p073.reasons[1].facts == {"discount_pct": 90, "current_price": "46.11", "price": "4.65"}
    p103 = next(r for r in fixture_results if r.source_row_id == "P-103")
    assert p103.suggested_product_code == "1058"


# --- one unit test per reason code ------------------------------------------------------

SINGLE_ROW_CASES: list[tuple[str, dict[str, str], Status]] = [
    ("product_missing", {"cod_produto": "", "descricao_produto": "Produto Que Nao Existe"}, Status.REJECTED),
    ("product_not_found", {"cod_produto": "9999"}, Status.REJECTED),
    ("branch_missing", {"filial": ""}, Status.REJECTED),
    ("branch_not_found", {"filial": "F0A"}, Status.REJECTED),
    ("branch_inactive", {"filial": "F07"}, Status.REJECTED),
    ("price_missing", {"preco_promocional": ""}, Status.REJECTED),
    ("price_invalid", {"preco_promocional": "dezesseis"}, Status.REJECTED),
    ("date_missing", {"data_fim": ""}, Status.REJECTED),
    ("date_invalid", {"data_inicio": "12/31/2026"}, Status.REJECTED),
    ("dates_inverted", {"data_inicio": "2026-12-14", "data_fim": "2026-12-07"}, Status.REJECTED),
    ("already_expired", {"data_inicio": "2026-11-01", "data_fim": "2026-11-10"}, Status.REJECTED),
    ("code_from_description", {"cod_produto": ""}, Status.REVIEW),
    ("description_mismatch", {"descricao_produto": "Feijao Carioca 1kg"}, Status.REVIEW),
    ("price_below_cost", {"preco_promocional": "12.00"}, Status.REVIEW),
    ("deep_discount", {"preco_promocional": "8.00"}, Status.REVIEW),
    ("price_not_below_current", {"preco_promocional": "20.02"}, Status.REVIEW),
    ("start_in_past", {"data_inicio": "2026-11-25", "data_fim": "2026-12-05"}, Status.REVIEW),
    ("long_duration", {"data_inicio": "2026-12-01", "data_fim": "2027-02-15"}, Status.REVIEW),
]

MULTI_ROW_CODES = {"duplicate_in_file", "already_registered", "ai_read_value", "conflict_in_file", "conflict_existing"}


def test_every_reason_code_has_a_test() -> None:
    covered = {code for code, _, _ in SINGLE_ROW_CASES} | MULTI_ROW_CODES
    assert covered == set(CATALOGUE)


def test_base_row_is_registered(reference: ReferenceData) -> None:
    [result] = validate([make_row()], reference, RECEIVED_ON)
    assert result.status is Status.REGISTERED
    assert result.reasons == () and result.primary_reason is None


@pytest.mark.parametrize(("code", "overrides", "status"), SINGLE_ROW_CASES, ids=[c[0] for c in SINGLE_ROW_CASES])
def test_single_row_reason(reference: ReferenceData, code: str, overrides: dict[str, str], status: Status) -> None:
    [result] = validate([make_row(**overrides)], reference, RECEIVED_ON)
    assert code in [r.code for r in result.reasons], [r.code for r in result.reasons]
    assert result.status is status


def test_price_zero_is_invalid(reference: ReferenceData) -> None:
    [result] = validate([make_row(preco_promocional="0")], reference, RECEIVED_ON)
    assert result.primary_reason == "price_invalid"


def test_duplicate_in_file_rejects_only_the_later_row(reference: ReferenceData) -> None:
    first, second = validate([make_row(2, id_linha="A"), make_row(3, id_linha="B")], reference, RECEIVED_ON)
    assert first.status is Status.REGISTERED
    assert second.status is Status.REJECTED and second.primary_reason == "duplicate_in_file"
    assert second.reasons[0].message == "Linha idêntica a A."


def test_conflict_in_file_flags_both_rows(reference: ReferenceData) -> None:
    a, b = validate(
        [make_row(2, id_linha="A"), make_row(3, id_linha="B", preco_promocional="15.00", data_inicio="2026-12-10")],
        reference,
        RECEIVED_ON,
    )
    assert (a.status, b.status) == (Status.REVIEW, Status.REVIEW)
    assert a.primary_reason == b.primary_reason == "conflict_in_file"
    assert a.reasons[0].facts["other_row"] == "B" and b.reasons[0].facts["other_row"] == "A"


def test_rejected_row_does_not_conflict(reference: ReferenceData) -> None:
    a, b = validate(
        # B's inverted range 14/12..07/12 still "overlaps" A's dates; it must not count as a conflict.
        [
            make_row(2, id_linha="A"),
            make_row(3, id_linha="B", preco_promocional="15.00", data_inicio="2026-12-14", data_fim="2026-12-07"),
        ],
        reference,
        RECEIVED_ON,
    )
    assert b.status is Status.REJECTED
    assert a.status is Status.REGISTERED
    assert "conflict_in_file" not in [r.code for r in b.reasons]


def _existing(state: str, price: str = "16.00") -> ExistingPromotion:
    return ExistingPromotion(
        product_code="1001", branch_code="F01", promo_price=Decimal(price),
        start_date=date(2026, 12, 7), end_date=date(2026, 12, 14),
        upload_id=7, row_label="P-010", state=state,  # type: ignore[arg-type]
    )


def test_already_registered(reference: ReferenceData) -> None:
    ref = ReferenceData(reference.products, reference.branches, (_existing("registered"),))
    [result] = validate([make_row()], ref, RECEIVED_ON)
    assert result.status is Status.REJECTED and result.primary_reason == "already_registered"
    assert result.reasons[0].message == "Promoção idêntica já cadastrada (lote 7, linha P-010)."


@pytest.mark.parametrize("state", ["registered", "review"])
def test_conflict_existing(reference: ReferenceData, state: str) -> None:
    ref = ReferenceData(reference.products, reference.branches, (_existing(state, price="15.00"),))
    [result] = validate([make_row()], ref, RECEIVED_ON)
    assert result.status is Status.REVIEW and result.primary_reason == "conflict_existing"


def test_ai_read_value_sends_row_to_review(reference: ReferenceData) -> None:
    row = make_row(
        preco_promocional="dezesseis reais",
        ai_reads=(AiRead(field="preco_promocional", raw="dezesseis reais", value=Decimal("16.00")),),
    )
    [result] = validate([row], reference, RECEIVED_ON)
    assert result.status is Status.REVIEW and result.primary_reason == "ai_read_value"
    assert result.reasons[0].message == "A IA leu 'dezesseis reais' como 16,00 no campo preco_promocional."


def test_rejection_wins_over_review(reference: ReferenceData) -> None:
    [result] = validate([make_row(filial="F07", preco_promocional="12.00")], reference, RECEIVED_ON)
    assert result.status is Status.REJECTED
    assert [r.code for r in result.reasons] == ["branch_inactive", "price_below_cost"]
