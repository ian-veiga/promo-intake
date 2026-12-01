# AI log

Required deliverable. Records the AI tools used, the main prompts, and every time the AI was wrong: what happened, how it was noticed, and what was done.

## Tools and models

- Claude Code (Claude Opus 5.5) for planning, scaffolding and code, guided by `CLAUDE.md` and `SPEC.md`.
- App runtime AI: OpenAI Responses API, model set by `OPENAI_MODEL` (default `gpt-6-luna`, see SPEC §7). Started on the Anthropic SDK; switched to OpenAI on 01/12 because Ian already had credit there. Only `backend/app/ai.py` changed: prompts, schemas and code checks are the same.

## Mistakes and corrections

### 2026-11-30 · Template location was out of date
- **What happened:** the template page linked the starter as `vercel/examples/python/nextjs-fastapi`. Fetching that path (and its raw files) returned 404.
- **How it was noticed:** the web fetch failed, and a sparse clone of `vercel/examples` had no `python/nextjs-fastapi`.
- **What was done:** listed the repo tree and found the starter at `services/nextjs-fastapi`. Read its README and `vercel.json` from there before copying anything. SPEC §3 now records the real source.

### 2026-11-30 · Template differs from what SPEC assumed
- **What happened:** the starter is plain JavaScript with no Tailwind or ESLint, ships a pnpm lockfile, and serves FastAPI under `/svc/api` rather than at the root (`/process`).
- **How it was noticed:** by reading the template files before copying them.
- **What was done:** committed the template almost verbatim (pnpm lockfile dropped; this repo uses npm). Then replaced the frontend with a `create-next-app` TypeScript + Tailwind + ESLint app, keeping the template's `turbopack.root` setting. SPEC §3 and §10 paths now use the `/svc/api` prefix.

### 2026-11-30 · `uv run pytest` blocked on Windows
- **What happened:** `uv run pytest` failed with "An Application Control policy has blocked this file".
- **How it was noticed:** the command error.
- **What was done:** run it as `uv run python -m pytest -q`, and updated CLAUDE.md's command list to match.

### 2026-11-30 · `vercel dev` fails on Windows
- **What happened:** `vercel dev` crashed with `EPERM: operation not permitted, symlink …` while installing its builders. Also, `vercel link` appended `.env*` to the end of `.gitignore`, after the `!.env.example` exception, which would have ignored `.env.example`.
- **How it was noticed:** the dev server log, and reading `git diff .gitignore` after linking.
- **What was done:** reverted the `.gitignore` change (the existing rules already cover `.env.local` and `.vercel/`). Added a development-only rewrite in `frontend/next.config.ts` that forwards `/svc/api/*` to uvicorn on :8000, so local dev doesn't need symlink rights. Production routing still comes only from `vercel.json`. Checked `/` and `/svc/api/health` through port 3000.

### 2026-12-01 · `make_reason(code, **facts)` clashed with a fact named `code`
- **What happened:** the first run of the fixture crashed with `make_reason() got multiple values for argument 'code'`, because `product_not_found` has a `{code}` placeholder.
- **How it was noticed:** the fixture run before committing `validate.py`.
- **What was done:** made the parameter positional-only (`def make_reason(code, /, **values)`) in a separate `fix(reasons)` commit.

### 2026-12-01 · Wrong count of reason codes in the plan
- **What happened:** the plan said "one test per reason code (22)". SPEC §5.4 has 23 (13 reject + 10 review).
- **How it was noticed:** `len(CATALOGUE)` printed 23.
- **What was done:** `test_every_reason_code_has_a_test` compares the covered codes against `CATALOGUE` itself, so the count is never hand-typed.

### 2026-12-01 · Ambiguous aliases and price formats removed before commit
- **What happened:** the first draft mapped the header `produto` (and `cod`) to `cod_produto`, and read `1.234` as 1234. Both are guesses: a "Produto" column often holds the name, and `1.234` could be decimals.
- **How it was noticed:** by reviewing the draft against CLAUDE.md rule 2 ("the AI reads, it never corrects"; the same applies to rules) and SPEC §5.3's accepted list.
- **What was done:** removed both. Such files go to the confirmed-mapping step or get `price_invalid`. Recorded in SPEC §16.

### 2026-12-01 · Guardrail discarded valid suggestions
- **What happened:** an AI suggestion text ends with the catalog name, for example "Torrada **160**g". The number check didn't include the catalog description among the allowed facts, so every suggestion containing a number in the name was discarded.
- **How it was noticed:** `test_suggestion_must_exist_in_catalog_and_is_never_applied` failed on its first run.
- **What was done:** the suggested product's description is now part of the facts for that row. The test keeps it fixed.

### 2026-12-01 · Data read at build time in Next.js 16
- **What happened:** with Cache Components on, the "recent uploads" list ran during `next build` and threw "Banco de dados não configurado", because it failed before reaching `fetch`, so Next.js didn't treat it as dynamic.
- **How it was noticed:** error lines in the build output, even though the build "succeeded".
- **What was done:** `await connection()` at the start of every component that reads the database. They are all inside `<Suspense>`, as the bundled Next.js docs require.

### 2026-12-01 · Anthropic SDK blocked locally by Windows Application Control (before the switch to OpenAI)
- **What happened:** importing `anthropic` failed on this machine: the native `jiter` DLL is blocked by policy.
- **How it was noticed:** a smoke import after `uv sync`.
- **What was done:** `ai.py` imports the SDK lazily, and an import failure turns AI off (fixed messages), as SPEC D10 already requires. AI tests replace the model call with scripted JSON. Real calls are checked on Vercel (Linux).

### 2026-12-01 · First draft of /process had placeholder code
- **What happened:** the first draft of the endpoint had leftover placeholder lines and an inline import inside the `try` block.
- **How it was noticed:** reviewing the diff before running it.
- **What was done:** rewrote that block (normalize, then load reference data, then validate, then ingest) before the first commit. Covered by `tests/test_process.py`.

### 2026-12-01 · Wrong prediction for the branch insight
- **What happened:** before migration 006 I told Ian the insight would show "F06 Mossoró (60,7%)". After applying it, the dashboard showed **F05 Natal Ponta Negra (66,7%)**.
- **How it was noticed:** I checked `dashboard_branch_exception_rate()` in the database and the live page after the migration.
- **What was done:** found the cause: the F06 number came from the dashboard **filtered by F06**, where F06 was the only branch listed. Told Ian the right answer with the full ranking from SQL. Lesson: quote a dashboard number only from the unfiltered query that produces it.

## Validated by hand

- (fill in as we go)
