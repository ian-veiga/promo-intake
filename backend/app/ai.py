"""AI helpers (SPEC §7). The AI reads, explains and suggests; it never decides a status.

Provider: OpenAI (Responses API, strict JSON schema). Every output is checked by code
before use. Any failure (no key, SDK unavailable, timeout, refusal, incomplete, bad JSON,
unknown number, unknown code) returns None / {} and the caller keeps the fixed messages.
Uploads work with OPENAI_API_KEY unset.
"""

from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

from app.normalize import CellState, parse_date, parse_price
from app.reader import FIELD_LABELS, REQUIRED_FIELDS

logger = logging.getLogger("promo_intake.ai")

DEFAULT_MODEL = "gpt-6-luna"  # OpenAI's most efficient model for focused, high-volume tasks
TIMEOUT_S = 20.0
MAX_RETRIES = 1
EXPLANATION_MAX_CHARS = 240
EXPLAIN_CHUNK = 25  # rows per call; chunks run in parallel to stay within the timeout


# --- client (OpenAI Responses API) --------------------------------------------------


def enabled() -> bool:
    return bool(os.environ.get("OPENAI_API_KEY"))


def _model() -> str:
    return os.environ.get("OPENAI_MODEL") or DEFAULT_MODEL


def _client():  # -> openai.OpenAI | None
    if not enabled():
        return None
    try:
        import openai  # imported lazily: AI is optional and must never break uploads
    except ImportError as exc:
        logger.warning("openai SDK unavailable, AI disabled: %s", exc)
        return None
    return openai.OpenAI(timeout=TIMEOUT_S, max_retries=MAX_RETRIES)


def _ask_json(system: str, user: str, schema: dict[str, Any], max_tokens: int) -> Any | None:
    """One strict structured-output call. Returns parsed JSON or None on any failure."""
    client = _client()
    if client is None:
        return None
    import openai

    try:
        response = client.responses.create(
            model=_model(),
            input=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            text={"format": {"type": "json_schema", "name": "resposta", "schema": schema, "strict": True}},
            max_output_tokens=max_tokens,
        )
    except openai.APITimeoutError:
        logger.warning("AI timeout after %ss", TIMEOUT_S)
        return None
    except openai.RateLimitError:
        logger.warning("AI rate limited")
        return None
    except openai.APIStatusError as exc:
        logger.warning("AI API error %s (request %s)", exc.status_code, exc.request_id)
        return None
    except openai.APIConnectionError as exc:
        logger.warning("AI connection error: %s", exc)
        return None

    if response.status != "completed":
        reason = getattr(response.incomplete_details, "reason", None)
        logger.warning("AI response %s (%s)", response.status, reason)
        return None
    message = next((item for item in response.output if item.type == "message"), None)
    if message is not None and any(part.type == "refusal" for part in message.content):
        logger.warning("AI refused the request")
        return None
    try:
        return json.loads(response.output_text)
    except (json.JSONDecodeError, TypeError):
        logger.warning("AI returned invalid JSON")
        return None


# --- 7.1 explanations (+ 7.3 product suggestions) -------------------------------

_NUMBER = re.compile(r"(?<![A-Za-z0-9])\d+(?:[.,/]\d+)*")
_DATE_BR = re.compile(r"^(\d{1,2})/(\d{1,2})(?:/(\d{4}))?$")


def _canonical(token: str) -> str | None:
    """'4,65' / '4.65' -> '4.65'; '13/12/2026' -> '2026-12-13'; '13/12' -> '12-13'."""
    if m := _DATE_BR.match(token):
        day, month, year = int(m[1]), int(m[2]), m[3]
        return f"{year}-{month:02d}-{day:02d}" if year else f"{month:02d}-{day:02d}"
    text = token
    if "," in text:
        text = text.replace(".", "").replace(",", ".")
    try:
        return str(Decimal(text).normalize())
    except InvalidOperation:
        return None


def _allowed_numbers(facts: Iterable[Any]) -> set[str]:
    allowed: set[str] = set()
    for value in facts:
        if value is None:
            continue
        text = str(value)
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
            allowed.add(text)
            allowed.add(text[5:])  # day/month without year
            allowed.update(str(int(p)) for p in text.split("-"))
            continue
        for token in _NUMBER.findall(text):
            if (c := _canonical(token)) is not None:
                allowed.add(c)
    return allowed


def numbers_are_grounded(text: str, facts: Iterable[Any]) -> bool:
    """Every number in the AI text must exist in the row's facts (BR formatting allowed)."""
    allowed = _allowed_numbers(facts)
    for token in _NUMBER.findall(text):
        canonical = _canonical(token.rstrip(".,"))
        if canonical is None or canonical not in allowed:
            return False
    return True


@dataclass(frozen=True)
class RowForAi:
    row_id: int
    reason_id: int  # the primary reason, which receives the explanation
    context: dict[str, Any]  # row values + reasons with facts: everything the AI may cite
    wants_suggestion: bool  # description_mismatch / product_missing (SPEC §7.3)


_EXPLAIN_SYSTEM = (
    "Você ajuda a revisar uma planilha de promoções de supermercado. Para cada linha, escreva uma "
    f"explicação curta em português do Brasil (no máximo {EXPLANATION_MAX_CHARS} caracteres) dizendo o "
    "problema em linguagem simples e uma ação sugerida (por exemplo, confirmar com o solicitante). "
    "Use apenas números que aparecem nos dados da linha; não calcule números novos. Não diga se a linha "
    "deve ser aprovada: quem decide é uma pessoa. Quando 'sugerir_produto' for verdadeiro, indique em "
    "'codigo_sugerido' o código do catálogo mais provável para a descrição enviada, ou null se nenhum "
    "servir; caso contrário use null."
)

_EXPLAIN_SCHEMA = {
    "type": "object",
    "properties": {
        "linhas": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "row_id": {"type": "integer"},
                    "explicacao": {"type": "string"},
                    "codigo_sugerido": {"anyOf": [{"type": "string"}, {"type": "null"}]},
                },
                "required": ["row_id", "explicacao", "codigo_sugerido"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["linhas"],
    "additionalProperties": False,
}


def _flatten(value: Any) -> list[Any]:
    if isinstance(value, dict):
        return [x for v in value.values() for x in _flatten(v)]
    if isinstance(value, list):
        return [x for v in value for x in _flatten(v)]
    return [value]


def _explain_chunk(rows: list[RowForAi], catalog: dict[str, dict[str, Any]]) -> dict[int, str]:
    payload = [{"row_id": r.row_id, "sugerir_produto": r.wants_suggestion, **r.context} for r in rows]
    user = "Linhas:\n" + json.dumps(payload, ensure_ascii=False)
    if any(r.wants_suggestion for r in rows):
        lines = [f"{c};{p['description']};{p['current_price']}" for c, p in catalog.items()]
        user += "\n\nCatálogo (código;descrição;preço atual):\n" + "\n".join(lines)
    data = _ask_json(_EXPLAIN_SYSTEM, user, _EXPLAIN_SCHEMA, max_tokens=8000)
    if not isinstance(data, dict):
        return {}

    by_id = {r.row_id: r for r in rows}
    out: dict[int, str] = {}
    for item in data.get("linhas", []):
        row = by_id.get(item.get("row_id")) if isinstance(item, dict) else None
        text = str(item.get("explicacao", "")).strip() if row else ""
        if not row or not text:
            continue
        text = text[:EXPLANATION_MAX_CHARS]
        facts = _flatten(row.context)
        suggestion = item.get("codigo_sugerido")
        if row.wants_suggestion and isinstance(suggestion, str) and suggestion.strip() in catalog:
            code = suggestion.strip()
            product = catalog[code]
            facts += [code, product["current_price"], product["description"]]  # e.g. "160g" in the name
            text = f"{text} Sugestão (não aplicada): produto {code} · {product['description']}."
        if not numbers_are_grounded(text, facts):
            logger.info("AI explanation discarded for row %s: number not in facts", row.row_id)
            continue
        out[row.reason_id] = text
    return out


def explain(rows: list[RowForAi], catalog: dict[str, dict[str, Any]]) -> dict[int, str]:
    """reason_id -> checked explanation. Empty dict when AI is off or fails."""
    if not rows or not enabled():
        return {}
    chunks = [rows[i : i + EXPLAIN_CHUNK] for i in range(0, len(rows), EXPLAIN_CHUNK)]
    with ThreadPoolExecutor(max_workers=min(4, len(chunks))) as pool:
        results = list(pool.map(lambda c: _explain_chunk(c, catalog), chunks))
    merged: dict[int, str] = {}
    for r in results:
        merged.update(r)
    return merged


# --- 7.2 column mapping ---------------------------------------------------------

_MAPPING_SYSTEM = (
    "Você recebe o cabeçalho e algumas linhas de uma planilha de promoções. Diga qual campo cada coluna "
    "contém. Campos possíveis: " + ", ".join(f"{k} ({v})" for k, v in FIELD_LABELS.items()) + ". "
    "Use 'ignore' para colunas que não correspondem a nenhum campo. Cada campo só pode ser usado uma vez."
)

_BRANCH_LIKE = re.compile(r"^F\w\w$")


def _column_plausible(field: str, values: list[str]) -> bool:
    values = [v for v in values if v.strip()]
    if not values:
        return True
    def share(ok: Iterable[bool]) -> float:
        flags = list(ok)
        return sum(flags) / len(flags)
    if field == "filial":
        return share(bool(_BRANCH_LIKE.match(v.strip().upper())) for v in values) >= 0.5
    if field == "preco_promocional":
        return share(parse_price(v).state is CellState.OK for v in values) >= 0.5
    if field in ("data_inicio", "data_fim"):
        return share(parse_date(v).state is CellState.OK for v in values) >= 0.5
    return True


def check_mapping(proposal: Any, headers: list[str], preview: list[list[str]]) -> dict[str, str] | None:
    """Code checks for an AI mapping: known fields, each once, all required, plausible content."""
    if not isinstance(proposal, dict) or set(proposal) != set(headers):
        return None
    allowed = set(FIELD_LABELS) | {"ignore"}
    if any(v not in allowed for v in proposal.values()):
        return None
    used = [v for v in proposal.values() if v != "ignore"]
    if len(used) != len(set(used)) or any(f not in used for f in REQUIRED_FIELDS):
        return None
    for col, header in enumerate(headers):
        column = [row[col] for row in preview if col < len(row)]
        if not _column_plausible(proposal[header], column):
            return None
    return {h: str(proposal[h]) for h in headers}


def propose_mapping(headers: list[str], preview: list[list[str]]) -> dict[str, str] | None:
    """AI-proposed mapping that passed the checks, or None. The user still confirms it on screen."""
    if not enabled() or not headers:
        return None
    schema = {
        "type": "object",
        "properties": {
            "mapeamento": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "coluna": {"type": "string", "enum": headers},
                        "campo": {"type": "string", "enum": [*FIELD_LABELS, "ignore"]},
                    },
                    "required": ["coluna", "campo"],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["mapeamento"],
        "additionalProperties": False,
    }
    user = json.dumps({"cabecalho": headers, "linhas": preview[:3]}, ensure_ascii=False)
    data = _ask_json(_MAPPING_SYSTEM, user, schema, max_tokens=2000)
    if not isinstance(data, dict):
        return None
    proposal = {m["coluna"]: m["campo"] for m in data.get("mapeamento", []) if isinstance(m, dict)}
    return check_mapping(proposal, headers, preview)


# --- 7.2 value reader -----------------------------------------------------------

_VALUE_SYSTEM = (
    "Você lê valores de uma planilha brasileira que as regras automáticas não conseguiram ler. Para "
    "preços, responda o valor em reais com ponto decimal e duas casas (ex.: '12.90'). Para datas, "
    "responda no formato AAAA-MM-DD; se o ano não estiver escrito, use o ano da data de recebimento. "
    "Se não for possível ler com segurança, responda null. Não corrija valores: apenas leia o que está escrito."
)


@dataclass(frozen=True)
class UnreadableCell:
    key: str  # unique id within the call
    field: str  # preco_promocional | data_inicio | data_fim
    raw: str


def read_values(cells: list[UnreadableCell], received_on: date) -> dict[str, Decimal | date]:
    """key -> value read by AI, type-checked. Missing keys mean 'still unreadable'."""
    if not cells or not enabled():
        return {}
    schema = {
        "type": "object",
        "properties": {
            "valores": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"id": {"type": "string"}, "valor": {"anyOf": [{"type": "string"}, {"type": "null"}]}},
                    "required": ["id", "valor"],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["valores"],
        "additionalProperties": False,
    }
    user = json.dumps(
        {
            "data_de_recebimento": received_on.isoformat(),
            "celulas": [{"id": c.key, "campo": c.field, "texto": c.raw} for c in cells],
        },
        ensure_ascii=False,
    )
    data = _ask_json(_VALUE_SYSTEM, user, schema, max_tokens=4000)
    if not isinstance(data, dict):
        return {}
    by_key = {c.key: c for c in cells}
    out: dict[str, Decimal | date] = {}
    for item in data.get("valores", []):
        if not isinstance(item, dict) or item.get("id") not in by_key or not isinstance(item.get("valor"), str):
            continue
        cell, value = by_key[item["id"]], item["valor"].strip()
        if cell.field == "preco_promocional":
            if re.fullmatch(r"\d+\.\d{2}", value):
                out[cell.key] = Decimal(value)
        elif re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            try:
                out[cell.key] = date.fromisoformat(value)
            except ValueError:
                continue
    return out
