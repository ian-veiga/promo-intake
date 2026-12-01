"""Read an uploaded CSV (SPEC §5.1–5.2): encoding, delimiter, header mapping.

Every cell is read as text with the standard csv module; nothing infers types.
"""

from __future__ import annotations

import csv
import hashlib
import io
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

ENCODINGS = ("utf-8-sig", "cp1252")  # provided files have a BOM; Excel BR exports use cp1252
DELIMITERS = (";", ",", "\t")

REQUIRED_FIELDS = ("cod_produto", "filial", "preco_promocional", "data_inicio", "data_fim")
OPTIONAL_FIELDS = ("id_linha", "descricao_produto", "solicitante")

# pt-BR labels shown to the user (mapping screen, error messages).
FIELD_LABELS: dict[str, str] = {
    "id_linha": "ID da linha",
    "cod_produto": "código do produto",
    "descricao_produto": "descrição do produto",
    "filial": "filial",
    "preco_promocional": "preço promocional",
    "data_inicio": "data de início",
    "data_fim": "data de fim",
    "solicitante": "solicitante",
}

# Normalized header -> canonical field.
ALIASES: dict[str, str] = {
    alias: canonical
    for canonical, aliases in {
        "id_linha": ("id_linha", "id", "linha", "id_da_linha", "cod_linha"),
        "cod_produto": ("cod_produto", "codigo_produto", "codigo", "sku", "cd_produto"),
        "descricao_produto": ("descricao_produto", "descricao", "desc_produto", "nome_produto"),
        "filial": ("filial", "loja", "unidade", "cod_filial", "cd_filial", "codigo_filial"),
        "preco_promocional": (
            "preco_promocional", "preco_promo", "preco", "valor_promocional", "valor_promo", "preco_oferta",
        ),
        "data_inicio": ("data_inicio", "inicio", "dt_inicio", "data_de_inicio", "inicio_promocao"),
        "data_fim": ("data_fim", "fim", "dt_fim", "data_final", "data_de_fim", "termino", "fim_promocao"),
        "solicitante": ("solicitante", "responsavel", "comprador", "requisitante"),
    }.items()
    for alias in aliases
}


class ReadError(Exception):
    """The file cannot be read at all. The message is user-facing (pt-BR)."""


@dataclass(frozen=True)
class ColumnMapping:
    mapping: dict[str, str]  # sent header -> canonical field ("ignore" for unknown columns)
    missing_required: tuple[str, ...]

    @property
    def complete(self) -> bool:
        return not self.missing_required


@dataclass(frozen=True)
class RawRow:
    line_number: int  # physical line in the file (header is line 1)
    cells: dict[str, str]  # canonical field -> raw text


@dataclass(frozen=True)
class ReadResult:
    file_hash: str
    encoding: str
    delimiter: str
    headers: tuple[str, ...]
    mapping: ColumnMapping
    rows: tuple[RawRow, ...]  # empty when the mapping is incomplete


def file_hash(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def decode(raw: bytes) -> tuple[str, str]:
    """Return (text, encoding). utf-8-sig first (strips the BOM), then cp1252."""
    for encoding in ENCODINGS:
        try:
            return raw.decode(encoding), encoding
        except UnicodeDecodeError:
            continue
    raise ReadError("Não foi possível ler o arquivo: codificação de caracteres desconhecida.")


def read_path(path: Path) -> tuple[str, str]:
    """Open a file from disk with the same encoding fallback as uploads."""
    for encoding in ENCODINGS:
        try:
            with open(path, encoding=encoding, newline="") as handle:
                return handle.read(), encoding
        except UnicodeDecodeError:
            continue
    raise ReadError(f"Não foi possível ler {path.name}: codificação de caracteres desconhecida.")


def sniff_delimiter(text: str) -> str:
    header = next((line for line in text.splitlines() if line.strip()), "")
    counts = {d: header.count(d) for d in DELIMITERS}
    best = max(counts, key=lambda d: counts[d])
    if counts[best] == 0:
        raise ReadError("Não foi possível identificar o separador de colunas (use ; , ou tabulação).")
    return best


def normalize_header(header: str) -> str:
    """Lowercase, no accents, spaces/hyphens -> '_'."""
    text = unicodedata.normalize("NFKD", header.strip().lower())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"[\s\-]+", "_", text)
    return re.sub(r"[^a-z0-9_]", "", text)


def map_columns(headers: list[str] | tuple[str, ...]) -> ColumnMapping:
    mapping: dict[str, str] = {}
    used: set[str] = set()
    for header in headers:
        canonical = ALIASES.get(normalize_header(header))
        if canonical is None or canonical in used:
            mapping[header] = "ignore"  # a second column for the same field is not guessed
            continue
        mapping[header] = canonical
        used.add(canonical)
    missing = tuple(f for f in REQUIRED_FIELDS if f not in used)
    return ColumnMapping(mapping=mapping, missing_required=missing)


def parse_text(text: str, mapping: ColumnMapping | None = None) -> tuple[str, tuple[str, ...], ColumnMapping, tuple[RawRow, ...]]:
    delimiter = sniff_delimiter(text)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)
    try:
        headers = tuple(h.strip() for h in next(reader))
    except StopIteration:
        raise ReadError("O arquivo está vazio.") from None
    mapping = mapping or map_columns(headers)
    if not mapping.complete:
        return delimiter, headers, mapping, ()

    rows: list[RawRow] = []
    for values in reader:
        if not any(v.strip() for v in values):
            continue  # fully empty line; line numbers still advance
        cells: dict[str, str] = {}
        for header, value in zip(headers, values):
            field = mapping.mapping.get(header, "ignore")
            if field != "ignore":
                cells[field] = value
        rows.append(RawRow(line_number=reader.line_num, cells=cells))

    if "id_linha" not in mapping.mapping.values():
        rows = [
            RawRow(row.line_number, {**row.cells, "id_linha": f"L-{i:03d}"})
            for i, row in enumerate(rows, start=1)
        ]
    return delimiter, headers, mapping, tuple(rows)


def parse_csv(raw: bytes, mapping: ColumnMapping | None = None) -> ReadResult:
    """Decode and parse an uploaded file. Pass `mapping` once the user confirmed one."""
    text, encoding = decode(raw)
    delimiter, headers, mapping, rows = parse_text(text, mapping)
    return ReadResult(
        file_hash=file_hash(raw),
        encoding=encoding,
        delimiter=delimiter,
        headers=headers,
        mapping=mapping,
        rows=rows,
    )


def preview_rows(raw: bytes, limit: int = 3) -> list[tuple[str, ...]]:
    """First data rows as sent (for the mapping confirmation screen and the AI mapper)."""
    text, _ = decode(raw)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=sniff_delimiter(text))
    next(reader, None)
    out: list[tuple[str, ...]] = []
    for values in reader:
        if any(v.strip() for v in values):
            out.append(tuple(values))
        if len(out) >= limit:
            break
    return out
