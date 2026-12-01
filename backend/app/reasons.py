"""Reason catalogue: codes, severities, priorities and pt-BR messages (SPEC §5.4).

This is the only place these live. Priority 1 is the most serious; a row's primary
reason is the one with the lowest priority number.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum
from typing import Any

# Thresholds (SPEC §5.4). Named constants in one place.
DEEP_DISCOUNT = Decimal("0.50")  # review when (current - price) / current > 50%
MAX_DURATION_DAYS = 60  # review when end - start > 60 days


class Severity(StrEnum):
    REJECT = "reject"
    REVIEW = "review"


class Status(StrEnum):
    REGISTERED = "registered"
    REVIEW = "review"
    REJECTED = "rejected"


@dataclass(frozen=True)
class ReasonDef:
    code: str
    severity: Severity
    priority: int
    template: str  # str.format template; placeholders are fact names
    label: str = ""  # short pt-BR name for charts and filters


_R, _V = Severity.REJECT, Severity.REVIEW

CATALOGUE: dict[str, ReasonDef] = {
    d.code: d
    for d in (
        # Reject: registering is impossible or meaningless.
        ReasonDef("product_missing", _R, 1, "Código do produto em branco.", label="Código em branco"),
        ReasonDef("product_not_found", _R, 2, "Produto {code} não existe no cadastro.", label="Produto inexistente"),
        ReasonDef("branch_missing", _R, 3, "Filial em branco.", label="Filial em branco"),
        ReasonDef("branch_not_found", _R, 4, "Filial {branch} não existe.", label="Filial inexistente"),
        ReasonDef("branch_inactive", _R, 5, "Filial {branch} está encerrada.", label="Filial encerrada"),
        ReasonDef("price_missing", _R, 6, "Preço promocional em branco.", label="Preço em branco"),
        ReasonDef("price_invalid", _R, 7, "Preço promocional inválido.", label="Preço inválido"),
        ReasonDef("date_missing", _R, 8, "Data de início ou fim em branco.", label="Data em branco"),
        ReasonDef("date_invalid", _R, 9, "Data ilegível.", label="Data ilegível"),
        ReasonDef(
            "dates_inverted", _R, 10,
            "Fim ({end}) antes do início ({start}); as datas parecem invertidas. Reenvie corrigido.", label="Datas invertidas"),
        ReasonDef(
            "already_expired", _R, 11,
            "Promoção terminou em {end}, antes do recebimento ({received_on}).", label="Já encerrada"),
        ReasonDef("duplicate_in_file", _R, 12, "Linha idêntica a {other_row}.", label="Linha duplicada"),
        ReasonDef(
            "already_registered", _R, 13,
            "Promoção idêntica já cadastrada (lote {upload_id}, linha {other_row}).", label="Já cadastrada"),
        # Review: possible but risky.
        ReasonDef("ai_read_value", _V, 20, "A IA leu '{raw}' como {value} no campo {field}.", label="Valor lido pela IA"),
        ReasonDef(
            "code_from_description", _V, 21,
            "Código em branco; pela descrição, sugerido {suggested_code}.", label="Código pela descrição"),
        ReasonDef(
            "description_mismatch", _V, 22,
            "Descrição '{sent}' não corresponde ao produto {code} ('{catalog}').", label="Descrição divergente"),
        ReasonDef(
            "conflict_in_file", _V, 23,
            "Conflita com {other_row}: mesmo produto e filial, datas sobrepostas.", label="Conflito no arquivo"),
        ReasonDef(
            "conflict_existing", _V, 24,
            "Conflita com promoção já existente (lote {upload_id}, linha {other_row}).", label="Conflito com existente"),
        ReasonDef("price_below_cost", _V, 25, "Preço R$ {price} abaixo do custo R$ {cost}.", label="Abaixo do custo"),
        ReasonDef(
            "deep_discount", _V, 26,
            "Desconto de {discount_pct}% sobre o preço atual R$ {current_price}.", label="Desconto acima de 50%"),
        ReasonDef(
            "price_not_below_current", _V, 27,
            "Preço R$ {price} não é menor que o preço atual R$ {current_price}.", label="Preço não reduzido"),
        ReasonDef(
            "start_in_past", _V, 28,
            "Início ({start}) antes do recebimento; a promoção já estaria valendo.", label="Início no passado"),
        ReasonDef("long_duration", _V, 29, "Promoção dura {days} dias.", label="Duração longa"),
    )
}


@dataclass(frozen=True)
class Reason:
    code: str
    severity: Severity
    priority: int
    message: str  # fixed pt-BR text shown to the user
    facts: dict[str, Any] = field(default_factory=dict)  # JSON-safe machine values


def format_br(value: object) -> str:
    """Display formatting for pt-BR messages: 4,65 · 13/12/2026."""
    if isinstance(value, Decimal):
        return f"{value:.2f}".replace(".", ",")
    if isinstance(value, date):
        return value.strftime("%d/%m/%Y")
    return str(value)


def to_fact(value: object) -> Any:
    """JSON-safe machine value for row_reasons.facts (decimals as '4.65', dates ISO)."""
    if isinstance(value, Decimal):
        return f"{value:.2f}"
    if isinstance(value, date):
        return value.isoformat()
    return value


def discount_pct(current_price: Decimal, price: Decimal) -> int:
    """Whole-number discount percentage, rounded half up (e.g. 89.9 -> 90)."""
    pct = (current_price - price) / current_price * 100
    return int(pct.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def make_reason(code: str, /, **values: object) -> Reason:
    """Build a Reason; `values` fill the message template and become the facts."""
    try:
        definition = CATALOGUE[code]
    except KeyError:
        raise ValueError(f"unknown reason code: {code}") from None
    message = definition.template.format(**{k: format_br(v) for k, v in values.items()})
    return Reason(
        code=code,
        severity=definition.severity,
        priority=definition.priority,
        message=message,
        facts={k: to_fact(v) for k, v in values.items()},
    )


# Dashboard-only buckets that are not reason codes.
EXTRA_LABELS: dict[str, str] = {"human_rejected": "Rejeitada na revisão"}


def labels() -> dict[str, dict[str, object]]:
    """Catalogue view exported to the frontend (frontend/lib/reason-labels.json)."""
    out: dict[str, dict[str, object]] = {
        d.code: {"label": d.label, "severity": d.severity.value, "priority": d.priority} for d in CATALOGUE.values()
    }
    for code, label in EXTRA_LABELS.items():
        out[code] = {"label": label, "severity": "reject", "priority": 99}
    return out
