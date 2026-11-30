# Promo Intake

Web app that receives the weekly promotions spreadsheet (CSV). It sorts each row into **cadastrada**, **em revisão** or **rejeitada**, always with the reason, stores everything in Supabase and shows a dashboard. Technical test for Product IA. Full specification: [SPEC.md](SPEC.md).

> Status: initial scaffold (hello-world deploy). The sections below get filled in as the work proceeds.

## Architecture

One Vercel project using Vercel Services, scaffolded from [`vercel/examples` → `services/nextjs-fastapi`](https://github.com/vercel/examples/tree/main/services/nextjs-fastapi):

- `frontend/`: Next.js (App Router, TypeScript, Tailwind), served at `/`.
- `backend/`: FastAPI (Python 3.12), served at `/svc/api/*` (see `vercel.json`).
- `supabase/migrations/`: schema, views and functions (coming soon).

## Running locally

Requirements: Node 20+, [uv](https://docs.astral.sh/uv/), a Vercel account.

```bash
cp .env.example .env.local        # fill in the values (never commit them)
cd frontend && npm ci && cd ..
npx vercel dev                    # http://localhost:3000 ; API at /svc/api/health
```

On Windows, `vercel dev` needs Developer Mode (it creates symlinks). Without it, run the two services separately; in development Next.js forwards `/svc/api/*` to FastAPI on port 8000:

```bash
cd backend && uv run python -m uvicorn main:app --port 8000
cd frontend && npm run dev         # http://localhost:3000
```

Tests and checks:

```bash
cd backend && uv run python -X utf8 -m pytest -q
cd frontend && npm run lint && npm run build
```

## AI vs. fixed rules

_To be written (see SPEC §7)._

## Why Supabase

_To be written._

## Known limitations

_To be written._
