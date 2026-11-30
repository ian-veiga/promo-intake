from pathlib import Path

import pytest

from scripts.seed_reference import SeedError, parse_branches, parse_products


def test_products_file_parses_all_rows() -> None:
    products = parse_products()
    assert len(products) == 60
    by_code = {p["code"]: p for p in products}
    assert by_code["1001"] == {
        "code": "1001",
        "description": "Arroz Tipo 1 5kg",
        "category": "Mercearia",
        "current_price": "20.02",
        "cost": "12.18",
    }


def test_branches_file_maps_situacao() -> None:
    branches = {b["code"]: b for b in parse_branches()}
    assert len(branches) == 8
    assert {c for c, b in branches.items() if not b["is_active"]} == {"F07", "F08"}
    assert branches["F01"]["state"] == "PB"


def test_unknown_situacao_is_an_error(tmp_path: Path) -> None:
    f = tmp_path / "filiais.csv"
    f.write_text("cod_filial;nome;cidade;uf;situacao\nF01;Loja;Recife;PE;fechada\n", encoding="utf-8")
    with pytest.raises(SeedError, match="situacao 'fechada'"):
        parse_branches(f)


def test_cp1252_fallback_and_missing_column(tmp_path: Path) -> None:
    ok = tmp_path / "ok.csv"
    ok.write_bytes("cod_filial;nome;cidade;uf;situacao\nF09;Loja São José;Recife;PE;ativa\n".encode("cp1252"))
    assert parse_branches(ok)[0]["name"] == "Loja São José"

    bad = tmp_path / "bad.csv"
    bad.write_text("cod_produto;descricao\n1;x\n", encoding="utf-8")
    with pytest.raises(SeedError, match="missing column"):
        parse_products(bad)
