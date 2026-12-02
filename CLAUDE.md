# CLAUDE.md

Promo Intake: upload a weekly promotions CSV, sort each row into registered / review / rejected with reasons, store everything in Supabase, show a dashboard. Technical test for a Product IA role; deadline 02/12/2026 (received Fri 27/11, 5 calendar days).

**Read `SPEC.md` before any non-trivial change. It is the source of truth.** If you need to deviate, say so and update SPEC.md in the same commit.

## Stack

- `frontend/`: Next.js (App Router, TypeScript, Tailwind). UI text in **Brazilian Portuguese**.
- `backend/`: Python 3.12 + FastAPI. Validation pipeline + AI calls.
- `supabase/migrations/`: all schema, views and Postgres functions as SQL files.
- Deployed as one Vercel project (Vercel Services: Next.js + FastAPI). Scaffold from Vercel's official Next.js + FastAPI starter; read its README first and follow its current conventions instead of guessing.

## Commands

Keep these accurate. Vercel CLI is used via `npx vercel` (not installed globally).

```bash
npx vercel dev                             # run both services locally (needs Windows Developer Mode for symlinks)
# Windows without Developer Mode: two terminals; Next proxies /svc/api/* to :8000 in dev only
cd backend && uv run python -m uvicorn main:app --port 8000
cd frontend && npm run dev                 # http://localhost:3000
cd backend && uv run python -X utf8 -m pytest -q   # must pass before every commit touching backend/ (python -m: Windows blocks the pytest.exe shim; uv run: system python lacks deps)
cd frontend && npm run lint && npm run build
supabase db push                           # apply migrations (or paste into SQL editor)
```

## Non-negotiable rules

1. **The AI never decides a row's status.** Status comes only from `validate.py` rules. AI output may only (a) read values rules couldn't read, (b) propose a column mapping the user confirms, (c) write explanations, (d) suggest a product for ambiguous rows. Any AI-read value sends the row to review.
2. **The AI reads, it never corrects.** Never send a readable-but-invalid value (e.g. branch `F0A`) to the AI. Rules reject it.
3. **Every AI output is checked by code** (JSON schema, allowed values, numbers must exist in `facts`). On failure, timeout or missing key: fall back to fixed messages. Uploads must work with `OPENAI_API_KEY` unset.
4. **`validate.py` is a pure function.** No database, network or AI calls inside it. Reference data is passed in.
5. **Read CSV cells as text.** No pandas type inference. Open files with `utf-8-sig` first (the provided files have a BOM), then `cp1252`.
6. **Every dashboard number comes from SQL in `supabase/migrations/`.** No totals computed in TypeScript or by the AI.
7. **Never store time-dependent state.** "In effect / scheduled / ended" is calculated from dates in `America/Recife`, never UTC.
8. **Database access is server-side only**, with the Supabase secret key (`SUPABASE_SECRET_KEY`). No Supabase client in the browser, no `NEXT_PUBLIC_` secrets. RLS on, no anon policies.
9. **Secrets live in environment variables only.** Never write keys in code, README, tests, logs or commit messages. `.env*` stays git-ignored; keep `.env.example` with names only.
10. **Writes go through Postgres functions** (`ingest_upload`, `approve_row`, `reject_row`) so each action is one transaction. Never bypass a DB constraint error; it means a bug upstream.

## The test fixture is sacred

`backend/tests/test_validate.py` checks that `data/promocoes_semana.csv` with `received_on=2026-11-30` gives exactly **76 registered / 35 review / 39 rejected**, with the row IDs listed in SPEC.md §6. If a change alters these lists, **stop and ask Ian** before touching the fixture. Explain which rows moved and why.

## Conventions

- Code, identifiers, comments, commit messages: English. User-facing text and reason messages: pt-BR.
- Reason codes, severities, priorities and messages live only in `backend/app/reasons.py` (mirror the table in SPEC.md §5.4).
- Thresholds (`DEEP_DISCOUNT`, `MAX_DURATION_DAYS`) are named constants in one place.
- Production-ready: explicit error handling, clear user-facing error messages, no silent `except`.
- Prefer the standard library `csv` module over pandas for reading.

## Working style

- **Small commits, often** (the commit history is evaluated). One logical change per commit, Conventional Commits style (`feat(validate): reject inactive branches`).
- Before writing code for a library you haven't checked in this session (Supabase client, FastAPI on Vercel, OpenAI SDK), check its current docs. Don't rely on memory of old APIs.
- Don't add features outside SPEC.md (no login, no editing/cancelling, no extra pages). If something seems needed, propose it first.
- When you were wrong about something (a wrong API, a bug you introduced, a number that didn't match), add an entry to `docs/ai-log.md`: what happened, how it was noticed, what was done. This file is a required deliverable.

## Definition of done for any task

- Tests pass; the fixture is unchanged (or the change was explicitly approved).
- `received = registered + review + rejected` still holds in the DB for every upload.
- No secret in the diff.
- SPEC.md / README updated if behavior changed.
