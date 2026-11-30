from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pytest

from app.normalize import AiRead, NormalizedRow, normalize_row
from app.validate import Branch, Product, ReferenceData
from scripts.seed_reference import parse_branches, parse_products

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


@pytest.fixture(scope="session")
def reference() -> ReferenceData:
    """Catalog and branches from the provided data/ files, no existing promotions."""
    products = {
        p["code"]: Product(p["code"], p["description"], Decimal(p["current_price"]), Decimal(p["cost"]))
        for p in parse_products(DATA_DIR / "cadastro_produtos.csv")
    }
    branches = {b["code"]: Branch(b["code"], bool(b["is_active"])) for b in parse_branches(DATA_DIR / "filiais.csv")}
    return ReferenceData(products=products, branches=branches)


BASE_CELLS = {
    "id_linha": "T-001",
    "cod_produto": "1001",  # Arroz Tipo 1 5kg: current 20.02, cost 12.18
    "descricao_produto": "Arroz Tipo 1 5kg",
    "filial": "F01",
    "preco_promocional": "16.00",
    "data_inicio": "2026-12-07",
    "data_fim": "2026-12-14",
    "solicitante": "Teste",
}


def make_row(line_number: int = 2, ai_reads: tuple[AiRead, ...] = (), **overrides: str) -> NormalizedRow:
    """A valid row (registered with received_on=2026-11-30) with selected cells replaced."""
    cells = {**BASE_CELLS, **overrides}
    row = normalize_row(line_number, cells["id_linha"], cells)
    if ai_reads:
        row = NormalizedRow(**{**row.__dict__, "ai_reads": ai_reads})
    return row
