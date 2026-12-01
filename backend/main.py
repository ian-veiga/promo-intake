import json
import logging
from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse

from app import db
from app.pipeline import build_payload, counts, normalize_all, product_codes
from app.reader import FIELD_LABELS, REQUIRED_FIELDS, ColumnMapping, ReadError, parse_csv, preview_rows
from app.validate import validate

# Vercel Services mounts this app at /svc/api (see vercel.json rewrites),
# and the incoming path keeps that prefix, so routes declare it explicitly.
API_PREFIX = "/svc/api"
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
RECIFE = ZoneInfo("America/Recife")

logger = logging.getLogger("promo_intake")

app = FastAPI(
    title="Promo Intake API",
    description="Validation pipeline for the weekly promotions CSV.",
    version="0.1.0",
    docs_url=f"{API_PREFIX}/docs",
    openapi_url=f"{API_PREFIX}/openapi.json",
)


def error(status: int, message: str, kind: str = "error", **extra: object) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": kind, "message": message, **extra})


@app.get(f"{API_PREFIX}/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def _confirmed_mapping(raw: str | None, headers: tuple[str, ...]) -> ColumnMapping | None:
    """A mapping the user confirmed on screen: {sent header: field | 'ignore'}."""
    if not raw:
        return None
    try:
        proposed = json.loads(raw)
    except json.JSONDecodeError:
        raise ValueError("Mapeamento de colunas inválido.") from None
    if not isinstance(proposed, dict) or set(proposed) != set(headers):
        raise ValueError("O mapeamento confirmado não corresponde às colunas do arquivo.")
    allowed = set(FIELD_LABELS) | {"ignore"}
    used = [f for f in proposed.values() if f != "ignore"]
    if any(f not in allowed for f in proposed.values()) or len(used) != len(set(used)):
        raise ValueError("Cada campo só pode ser usado uma vez no mapeamento.")
    missing = tuple(f for f in REQUIRED_FIELDS if f not in used)
    return ColumnMapping(mapping=dict(proposed), missing_required=missing)


@app.post(f"{API_PREFIX}/process")
async def process(
    file: UploadFile = File(...),
    received_on: str = Form(...),
    mapping: str | None = Form(None),
) -> JSONResponse:
    name = file.filename or "arquivo.csv"
    if not name.lower().endswith(".csv"):
        return error(400, "Envie um arquivo .csv.")
    raw = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        return error(413, "Arquivo maior que 2 MB.")
    if not raw.strip():
        return error(400, "O arquivo está vazio.")
    try:
        received = date.fromisoformat(received_on)
    except ValueError:
        return error(400, "Data de recebimento inválida (use AAAA-MM-DD).")

    try:
        read = parse_csv(raw)
        confirmed = _confirmed_mapping(mapping, read.headers)
        if confirmed is not None:
            read = parse_csv(raw, confirmed)
    except (ReadError, ValueError) as exc:
        return error(400, str(exc))

    mapping_source = "ai_confirmed" if confirmed is not None else "rules"
    if not read.mapping.complete:
        missing = ", ".join(FIELD_LABELS[f] for f in read.mapping.missing_required)
        return error(
            422,
            f"Colunas obrigatórias não encontradas: {missing}.",
            kind="missing_columns",
            headers=list(read.headers),
            mapping=read.mapping.mapping,
            fields=FIELD_LABELS,
            required=list(REQUIRED_FIELDS),
            preview=[list(r) for r in preview_rows(raw, 3)],
        )
    if not read.rows:
        return error(400, "O arquivo não tem linhas de dados.")

    try:
        previous = db.find_upload_by_hash(read.file_hash)
        if previous:
            when = datetime.fromisoformat(previous["uploaded_at"]).astimezone(RECIFE).strftime("%d/%m/%Y às %H:%M")
            return error(409, f"Este arquivo já foi processado em {when}.", kind="duplicate_file", upload_id=previous["id"])
        rows = normalize_all(read)
        reference = db.load_reference(product_codes(rows))
        results = validate(rows, reference, received)
        payload = build_payload(
            file_name=name, read=read, rows=rows, results=results, received_on=received, mapping_source=mapping_source,
        )
        saved = db.ingest_upload(payload)
    except db.DbError as exc:
        logger.error("process failed: %s", exc.message)
        return error(exc.status, exc.message, kind=exc.kind)

    if saved.get("received") != counts(results)["received"]:
        logger.error("ingest counts differ: %s vs %s", saved, counts(results))
    return JSONResponse({"upload_id": saved["upload_id"], "counts": saved})
