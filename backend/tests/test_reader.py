import pytest

from app.reader import ReadError, file_hash, map_columns, normalize_header, parse_csv
from tests.conftest import DATA_DIR

HEADER = "id_linha;cod_produto;descricao_produto;filial;preco_promocional;data_inicio;data_fim;solicitante"
LINE = "P-001;1006;Farinha de Trigo 1kg;F03;6.64;2026-12-07;2026-12-14;Joao Batista"


def test_provided_file() -> None:
    raw = (DATA_DIR / "promocoes_semana.csv").read_bytes()
    result = parse_csv(raw)
    assert result.encoding == "utf-8-sig" and result.delimiter == ";"
    assert result.headers[0] == "id_linha"  # BOM stripped
    assert result.mapping.complete and len(result.rows) == 150
    assert result.rows[0].line_number == 2 and result.rows[0].cells["id_linha"] == "P-001"
    assert result.rows[29].cells["cod_produto"] == " 1010 "  # cells kept as sent
    assert result.file_hash == file_hash(raw)


def test_cp1252_and_comma_delimiter() -> None:
    text = 'Loja,Código,Preço,Início,Fim,Descrição\nf04,1001,"12,90",01/12/2026,10/12/2026,Feijão\n'
    result = parse_csv(text.encode("cp1252"))
    assert result.encoding == "cp1252" and result.delimiter == ","
    assert result.rows[0].cells == {
        "filial": "f04", "cod_produto": "1001", "preco_promocional": "12,90",
        "data_inicio": "01/12/2026", "data_fim": "10/12/2026", "descricao_produto": "Feijão", "id_linha": "L-001",
    }


def test_tab_delimiter_extra_column_and_blank_lines() -> None:
    text = HEADER.replace(";", "\t") + "\tobs\n\n" + LINE.replace(";", "\t") + "\tqualquer\n\t\t\n"
    result = parse_csv(text.encode("utf-8"))
    assert result.delimiter == "\t"
    assert result.mapping.mapping["obs"] == "ignore"
    assert len(result.rows) == 1 and result.rows[0].line_number == 3
    assert "obs" not in result.rows[0].cells


def test_generated_row_ids_when_id_linha_missing() -> None:
    text = "cod_produto;filial;preco;inicio;fim\n1001;F01;1;2026-12-07;2026-12-14\n1002;F01;1;2026-12-07;2026-12-14\n"
    result = parse_csv(text.encode("utf-8"))
    assert [r.cells["id_linha"] for r in result.rows] == ["L-001", "L-002"]


def test_missing_required_columns_are_reported_not_guessed() -> None:
    result = parse_csv("codigo;loja;valor\n1001;F01;12.90\n".encode("utf-8"))
    assert not result.mapping.complete
    assert result.mapping.missing_required == ("preco_promocional", "data_inicio", "data_fim")
    assert result.rows == ()


def test_header_normalization_and_aliases() -> None:
    assert normalize_header(" Preço-Promocional ") == "preco_promocional"
    assert normalize_header("Data Início") == "data_inicio"
    mapping = map_columns(["Cód. Filial", "SKU", "Preço Promo", "Data Inicio", "Data Fim"])
    assert mapping.complete


def test_same_field_twice_is_not_guessed() -> None:
    mapping = map_columns(["filial", "loja", "cod_produto", "preco", "inicio", "fim"])
    assert mapping.mapping["filial"] == "filial" and mapping.mapping["loja"] == "ignore"


def test_unreadable_file() -> None:
    with pytest.raises(ReadError):
        parse_csv(b"")
    with pytest.raises(ReadError, match="separador"):
        parse_csv(b"apenas uma coluna\nvalor\n")
