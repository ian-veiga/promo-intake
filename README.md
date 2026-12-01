# Promo Intake

Web app that receives the weekly promotions spreadsheet (CSV). It sorts every row into **cadastrada**, **em revisão** or **rejeitada**, always with the reason, writes the registered rows into a table that stands in for the ERP, lets a person approve or reject the doubtful ones, and shows a dashboard where every number comes from SQL.

- **Live app:** https://promo-intake-six.vercel.app (public, no login)
- **Plan for decision makers (pt-BR, 1 page):** [docs/plano-da-solucao.md](docs/plano-da-solucao.md)
- **Specification and decisions:** [SPEC.md](SPEC.md) · **AI log:** [docs/ai-log.md](docs/ai-log.md)

## How it works

```
Browser ── POST /svc/api/process (CSV + data de recebimento) ──► FastAPI
   reader     encoding (utf-8-sig → cp1252), delimiter (; , tab), header aliases, every cell as text
   normalize  format only: " 1010 " → 1010, f04 → F04, "R$ 12,84" → 12.84, 13/12/2026 → 2026-12-13
   validate   pure function: 23 reason codes, status = rejected > review > registered
   ingest     one Postgres function (ingest_upload) = one transaction
Browser ── lists + dashboard ◄── Next.js server components (PostgREST, secret key, server side only)
Browser ── POST /svc/api/enrich/{id} ──► AI explanations, checked by code, saved via save_ai_notes()
```

- **Reject** means registering is impossible or meaningless (unknown product or branch, closed branch, missing/invalid price or date, inverted dates, already ended, duplicate). **Review** means possible but risky (below cost, discount > 50%, price not lower than current, conflicts, long duration, code recovered from description, description mismatch, value read by AI). When both apply, rejection wins, and every reason is kept.
- The provided file (`received_on = 2026-11-30`) gives **150 = 76 registered + 35 review + 39 rejected**. This is checked by `backend/tests/test_validate.py` with the exact row IDs.
- **The database also refuses bad data:** FKs, checks, a `btree_gist` exclusion that blocks overlapping promotions per product+branch, and a trigger that refuses closed branches. This is the second line of defense behind the Python rules.
- **Same file twice** (SHA-256 of the bytes) is refused before processing. New files are checked against what is already registered or pending review.
- **"Em vigor / agendada / encerrada"** is calculated from the dates in `America/Recife` (view `v_promotion_stages`), never stored.

## Tools used in each stage

| Stage | Tool |
|---|---|
| Planning, spec, code, tests, docs | Claude Code (Claude Opus 5.5), guided by `CLAUDE.md` + `SPEC.md`; every change reviewed and committed in small steps |
| Front end | Next.js 16 (App Router, TypeScript, Tailwind) |
| Validation pipeline and API | Python 3.12 + FastAPI, `csv` module (no pandas) |
| Database | Supabase (Postgres), schema and functions as SQL migrations |
| Hosting | Vercel (one project, Vercel Services: Next.js + FastAPI) |
| AI inside the app | OpenAI Responses API, model `gpt-6-luna`, US$ 3/month spending limit |
| Code hosting | GitHub |

## Errors found in the provided data, and the decision for each type

Received on 30/11/2026. 150 rows = 76 registered + 35 review + 39 rejected.

| What was found | Rows | Decision | Why |
|---|---|---|---|
| Lowercase branch (`f04`), spaces in product code, comma decimals, `R$` prefix, `DD/MM/YYYY` dates, UTF-8 BOM | many | **Fixed automatically**, with a note on the row | Format only; the value is unambiguous |
| Product code not in catalog ("Combo Verao", "Produto Teste", …) | 8 | Reject | Nothing to register |
| Branch blank or nonexistent (`F99`, `FXX`, `F10`, `F0A`) | 6 | Reject | `F0A` is never "corrected" to `F04`: that would be a guess |
| Closed branch (F07, F08) | 3 | Reject | A closed store cannot run a promotion |
| Blank price / blank date | 3 / 3 | Reject | Missing data |
| End date before start date | 6 | Reject (asks to resend) | Swapping them would be a guess |
| Promotion already ended before 30/11 | 5 | Reject | Meaningless to register |
| Exact duplicate of an earlier row | 5 | Reject the later copy | The first one is judged on its own |
| Same product + branch, overlapping dates, different terms | 6 pairs | **Review** (both rows) | Only a person can choose which price wins |
| Price below cost | 13 | Review | Possible (loss leader) but risky; 6 of them have 78–90% discounts, likely typos |
| Promo price not lower than the current price | 7 | Review | Not really a promotion |
| Description does not match the code | 4 | Review + AI suggestion | Which one is right, code or description? |
| Blank code, description matches a catalog item | 1 | Review with suggested code | Recoverable, but confirm |
| Promotion of ~5 months | 3 | Review | Unusual duration |

Five rows have two problems (e.g. inverted dates **and** below cost); rejection wins and both reasons are kept.

## Where AI is used, where fixed rules are used, and why

| Task | Who | Why |
|---|---|---|
| Format fixes, every validation rule, the status, every dashboard number, insight sentences | **Fixed rules / SQL** | Same file → same result; testable; every number traceable to a query (the dashboard's "ver origem" shows the SQL stored in the database) |
| Explaining an exception in plain Portuguese, with a suggested action | AI | Wording is a writing task; **every number in the text must exist in that row's facts**, or the text is discarded |
| Proposing a column mapping for an unknown layout | AI + **user confirms** | Checked by code (known fields, used once, required present, content plausible); nothing is saved before the click |
| Reading a value no rule can read ("1º de dezembro") | AI | The row always goes to **review**; a readable-but-wrong value (`F0A`) is never sent to the AI |
| Suggesting a product for a description that does not match | AI | The code must exist in the catalog; the suggestion is shown, **never applied** |

If the AI fails, times out (20 s, 1 retry), refuses, returns invalid JSON, or `OPENAI_API_KEY` is unset, the upload still works and the fixed messages are shown. Provider: OpenAI Responses API with a strict JSON schema; model `OPENAI_MODEL` (default `gpt-6-luna`).

## Why Supabase

A managed Postgres provides real constraints (exclusion constraint, FKs, checks), transactions through Postgres functions, views for calculated state, and an SQL editor where any dashboard number can be re-run during the call. Everything lives in versioned SQL under `supabase/migrations/`. RLS is on for every table with no policies. Only the server, holding the secret key, reads or writes, and nothing in the browser talks to the database.

## Running locally

Requirements: Node 20+, [uv](https://docs.astral.sh/uv/), a Supabase project with the migrations applied.

```bash
cp .env.example .env.local          # fill in SUPABASE_URL, SUPABASE_SECRET_KEY (+ optional OPENAI_*)
# apply supabase/migrations/*.sql in order (supabase db push, or paste into the SQL editor)
cd backend && uv run --env-file ../.env.local python scripts/seed_reference.py   # products + branches
cd frontend && npm ci
npx vercel dev                      # http://localhost:3000
```

On Windows without Developer Mode, `vercel dev` cannot create symlinks. Run the two services instead; in development Next.js forwards `/svc/api/*` to port 8000:

```bash
cd backend && uv run --env-file ../.env.local python -m uvicorn main:app --port 8000
cd frontend && npm run dev
```

Tests and checks:

```bash
cd backend && uv run python -X utf8 -m pytest -q      # includes the 76/35/39 fixture
cd frontend && npm run lint && npm run build
```

SQL invariants (one row per upload; all three must be `true`):

```sql
select * from v_invariants;   -- totals add up · registered = rows in the ERP · ERP rows are 'registered'
```

## Layout

```
backend/main.py              FastAPI: /svc/api/process, /svc/api/enrich/{id}, /svc/api/health
backend/app/                 reader, normalize, reasons, validate (pure), pipeline, db, ai
backend/scripts/             seed_reference.py, export_reason_labels.py
backend/tests/               fixture test, one test per reason code, AI guardrails, rehearsal files
frontend/app/                Enviar planilha, Lote, Dashboard, Promoções vigentes, /api/rows/{id}/approve|reject
supabase/migrations/         001 schema · 002 ingest · 003 decisions · 004 dashboard · 005 AI notes
data/                        the 3 provided CSVs (fictitious)
```

## Known limitations

- No login. The link is public, as allowed at this level, so anyone with it can approve or reject.
- No editing or cancelling of a registered promotion (v2: a `cancelled_at` column, never delete).
- Rows are never auto-corrected: inverted dates and suspicious prices need a new file or a human decision.
- Description matching in rules is exact (ignoring case and spaces); fuzzy matching is only an AI suggestion.
- AI explanations are best effort and arrive after the lists are shown; rows without one show the fixed message.
- Up to 2 MB per file, `.csv` only. Existing-promotion checks read at most the database's page size (1000 rows) per product set.
