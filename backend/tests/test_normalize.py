from datetime import date
from decimal import Decimal

import pytest

from app.normalize import CellState, normalize_branch, normalize_code, normalize_row, parse_date, parse_price


@pytest.mark.parametrize(
    ("raw", "value", "note"),
    [
        ("12.90", "12.90", None),
        ("12", "12.00", None),
        ("12.9", "12.90", None),
        ("12,90", "12.90", "Preço '12,90' lido como 12.90"),
        ("R$ 12,84", "12.84", "Preço 'R$ 12,84' lido como 12.84"),
        ("R$12,84", "12.84", "Preço 'R$12,84' lido como 12.84"),
        ("R$ 12.84", "12.84", "Preço 'R$ 12.84' lido como 12.84"),
        ("1.234,56", "1234.56", "Preço '1.234,56' lido como 1234.56"),
        ("  6.64 ", "6.64", None),
        ("0", "0.00", None),  # readable; validate rejects it as price_invalid
    ],
)
def test_price_accepted_formats(raw: str, value: str, note: str | None) -> None:
    cell = parse_price(raw)
    assert cell.state is CellState.OK
    assert cell.value == Decimal(value)
    assert cell.note == note


@pytest.mark.parametrize("raw", ["abc", "12.90.1", "1.234", "-3", "R$", "12,345", "doze", "1 234,56"])
def test_price_not_read(raw: str) -> None:
    assert parse_price(raw).state is CellState.UNREADABLE


@pytest.mark.parametrize(
    ("raw", "value", "note"),
    [
        ("2026-12-13", date(2026, 12, 13), None),
        ("13/12/2026", date(2026, 12, 13), "Data '13/12/2026' lida como 2026-12-13"),
        ("01/12/2026", date(2026, 12, 1), "Data '01/12/2026' lida como 2026-12-01"),
        ("1/2/2027", date(2027, 2, 1), "Data '1/2/2027' lida como 2027-02-01"),
    ],
)
def test_date_accepted_formats(raw: str, value: date, note: str | None) -> None:
    cell = parse_date(raw)
    assert cell.state is CellState.OK
    assert cell.value == value
    assert cell.note == note


@pytest.mark.parametrize(
    "raw",
    [
        "12/31/2026",  # MM/DD is never interpreted
        "31/02/2026",  # not a real date
        "1º de dezembro",
        "2026/12/13",
        "13-12-2026",
        "13/12/26",  # year must be explicit (SPEC §16)
        "2026-13-01",
    ],
)
def test_date_not_read(raw: str) -> None:
    assert parse_date(raw).state is CellState.UNREADABLE


def test_ambiguous_day_month_is_read_as_brazilian() -> None:
    assert parse_date("03/12/2026").value == date(2026, 12, 3)


@pytest.mark.parametrize("parser", [parse_price, parse_date, normalize_code, normalize_branch])
def test_blank_is_not_unreadable(parser) -> None:
    assert parser("").state is CellState.BLANK
    assert parser("   ").state is CellState.BLANK


def test_code_spaces_removed() -> None:
    cell = normalize_code(" 1010 ")
    assert (cell.value, cell.note) == ("1010", "Espaços removidos do código")
    assert normalize_code("1010").note is None


def test_branch_uppercased() -> None:
    cell = normalize_branch("f04")
    assert (cell.value, cell.note) == ("F04", "Filial 'f04' padronizada para 'F04'")
    assert normalize_branch("F04").note is None


def test_branch_is_never_corrected() -> None:
    # A readable but wrong value stays as sent; validate rejects it.
    for raw in ("F0A", "F99", "FXX"):
        cell = normalize_branch(raw)
        assert cell.state is CellState.OK and cell.value == raw and cell.note is None


def test_normalize_row_collects_notes_and_keeps_raw() -> None:
    cells = {
        "id_linha": "P-050", "cod_produto": "1026", "descricao_produto": "Esponja Multiuso", "filial": "f04",
        "preco_promocional": "R$ 12,84", "data_inicio": "01/12/2026", "data_fim": "22/12/2026",
        "solicitante": "Mariana Lopes",
    }
    row = normalize_row(51, "P-050", cells)
    assert row.raw == cells
    assert row.branch_code.value == "F04" and row.promo_price.value == Decimal("12.84")
    assert row.notes == [
        "Filial 'f04' padronizada para 'F04'",
        "Preço 'R$ 12,84' lido como 12.84",
        "Data '01/12/2026' lida como 2026-12-01",
        "Data '22/12/2026' lida como 2026-12-22",
    ]
