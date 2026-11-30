"""Load the reference catalog (products, branches) into Supabase.

Usage (from backend/):
    uv run --env-file ../.env.local python scripts/seed_reference.py

Reads data/cadastro_produtos.csv and data/filiais.csv and upserts them by code,
so running it twice is safe. Needs SUPABASE_URL and SUPABASE_SECRET_KEY.
"""

from __future__ import annotations

import csv
import os
import sys
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path

import httpx

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
PRODUCTS_FILE = DATA_DIR / "cadastro_produtos.csv"
BRANCHES_FILE = DATA_DIR / "filiais.csv"

ENCODINGS = ("utf-8-sig", "cp1252")  # the provided files have a BOM; Excel BR exports use cp1252
SITUACAO_TO_ACTIVE = {"ativa": True, "inativa": False}
REQUEST_TIMEOUT_S = 20.0


class SeedError(Exception):
    """A problem with the input files or the upload; the message is shown to the user."""


@dataclass(frozen=True)
class CsvRow:
    line_number: int
    cells: dict[str, str]


def read_rows(path: Path, required: tuple[str, ...]) -> list[CsvRow]:
    """Read a ';' CSV with every cell as text. Skips fully empty lines."""
    raw = path.read_bytes()
    for encoding in ENCODINGS:
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise SeedError(f"{path.name}: encoding not recognised (tried {', '.join(ENCODINGS)})")

    reader = csv.DictReader(text.splitlines(), delimiter=";")
    headers = [h.strip() for h in (reader.fieldnames or [])]
    missing = [col for col in required if col not in headers]
    if missing:
        raise SeedError(f"{path.name}: missing column(s) {', '.join(missing)}")

    rows: list[CsvRow] = []
    for record in reader:
        cells = {(k or "").strip(): (v or "").strip() for k, v in record.items()}
        if not any(cells.values()):
            continue
        rows.append(CsvRow(line_number=reader.line_num, cells=cells))
    return rows


def parse_money(value: str, *, field: str, where: str) -> str:
    try:
        amount = Decimal(value)
    except InvalidOperation:
        raise SeedError(f"{where}: {field} '{value}' is not a number") from None
    if amount <= 0:
        raise SeedError(f"{where}: {field} must be > 0 (got {value})")
    return str(amount.quantize(Decimal("0.01")))


def require(cells: dict[str, str], column: str, where: str) -> str:
    value = cells.get(column, "")
    if not value:
        raise SeedError(f"{where}: {column} is blank")
    return value


def parse_products(path: Path = PRODUCTS_FILE) -> list[dict[str, str]]:
    columns = ("cod_produto", "descricao", "categoria", "preco_atual", "custo")
    products: list[dict[str, str]] = []
    seen: set[str] = set()
    for row in read_rows(path, columns):
        where = f"{path.name} line {row.line_number}"
        code = require(row.cells, "cod_produto", where)
        if code in seen:
            raise SeedError(f"{where}: duplicate product code {code}")
        seen.add(code)
        products.append({
            "code": code,
            "description": require(row.cells, "descricao", where),
            "category": require(row.cells, "categoria", where),
            "current_price": parse_money(require(row.cells, "preco_atual", where), field="preco_atual", where=where),
            "cost": parse_money(require(row.cells, "custo", where), field="custo", where=where),
        })
    return products


def parse_branches(path: Path = BRANCHES_FILE) -> list[dict[str, object]]:
    columns = ("cod_filial", "nome", "cidade", "uf", "situacao")
    branches: list[dict[str, object]] = []
    seen: set[str] = set()
    for row in read_rows(path, columns):
        where = f"{path.name} line {row.line_number}"
        code = require(row.cells, "cod_filial", where).upper()
        if code in seen:
            raise SeedError(f"{where}: duplicate branch code {code}")
        seen.add(code)
        situacao = require(row.cells, "situacao", where).lower()
        if situacao not in SITUACAO_TO_ACTIVE:
            raise SeedError(f"{where}: situacao '{situacao}' must be one of {', '.join(SITUACAO_TO_ACTIVE)}")
        state = require(row.cells, "uf", where).upper()
        if len(state) != 2:
            raise SeedError(f"{where}: uf '{state}' must have 2 letters")
        branches.append({
            "code": code,
            "name": require(row.cells, "nome", where),
            "city": require(row.cells, "cidade", where),
            "state": state,
            "is_active": SITUACAO_TO_ACTIVE[situacao],
        })
    return branches


def upsert(client: httpx.Client, table: str, rows: list[dict[str, object]]) -> None:
    response = client.post(
        f"/rest/v1/{table}",
        params={"on_conflict": "code"},
        headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        json=rows,
    )
    if response.is_error:
        raise SeedError(f"upsert into {table} failed ({response.status_code}): {response.text[:300]}")


def main() -> int:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SECRET_KEY", "")
    if not url or not key:
        print("SUPABASE_URL and SUPABASE_SECRET_KEY must be set.", file=sys.stderr)
        return 2

    try:
        branches = parse_branches()
        products = parse_products()
        with httpx.Client(base_url=url, headers={"apikey": key}, timeout=REQUEST_TIMEOUT_S) as client:
            upsert(client, "branches", branches)
            upsert(client, "products", products)
    except (SeedError, OSError) as exc:
        print(f"Seed failed: {exc}", file=sys.stderr)
        return 1
    except httpx.HTTPError as exc:
        print(f"Seed failed: could not reach Supabase ({exc.__class__.__name__}: {exc})", file=sys.stderr)
        return 1

    active = sum(1 for b in branches if b["is_active"])
    print(f"branches: {len(branches)} ({active} ativas, {len(branches) - active} inativas) | products: {len(products)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
