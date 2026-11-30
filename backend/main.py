from fastapi import FastAPI

# Vercel Services mounts this app at /svc/api (see vercel.json rewrites),
# and the incoming path keeps that prefix, so routes declare it explicitly.
API_PREFIX = "/svc/api"

app = FastAPI(
    title="Promo Intake API",
    description="Validation pipeline for the weekly promotions CSV.",
    version="0.1.0",
    docs_url=f"{API_PREFIX}/docs",
    openapi_url=f"{API_PREFIX}/openapi.json",
)


@app.get(f"{API_PREFIX}/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
