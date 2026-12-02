# AI log

Required deliverable. Records the AI tools used, the main prompts, and every time the AI was wrong: what happened, how it was noticed, and what was done.

## Tools and models

- Claude Code (Claude Opus 5.5) for planning, scaffolding and code, guided by `CLAUDE.md` and `SPEC.md`.
- App runtime AI: OpenAI Responses API, model set by `OPENAI_MODEL` (default `gpt-6-luna`, see SPEC §7). Started on the Anthropic SDK; switched to OpenAI on 01/12 because Ian already had credit there. Only `backend/app/ai.py` changed: prompts, schemas and code checks are the same.

## Main prompts (Claude Code, in order)

The working rules for the model live in `CLAUDE.md` (non-negotiable rules, sacred fixture, small commits, log every mistake) and the product decisions in `SPEC.md`. Each step was a short prompt that points at them:

1. "Read CLAUDE.md and SPEC.md, scaffold from the Vercel Next.js + FastAPI starter, and deploy a hello-world before anything else." (plan approved first: public backend template, private repo)
2. "Read SPEC.md §4 and CLAUDE.md. Create supabase/migrations/001_schema.sql with all tables, constraints (including the btree_gist exclusion constraint), the inactive-branch trigger, the v_active_promotions view, and RLS on every table with no anon policies. Do NOT write ingest_upload, approve_row or reject_row yet. Then create backend/scripts/seed_reference.py … safe to run twice (upsert). Commit in separate commits."
3. "Read CLAUDE.md and SPEC.md §5.1–5.4 and §6. Implement reader.py, normalize.py, reasons.py and validate.py. validate.py must be a pure function. … write test_validate.py asserting exactly 76 registered / 35 review / 39 rejected with the exact row IDs from SPEC §6, one unit test per reason code … If the fixture doesn't match, show me which rows differ and why. Do not edit the expected lists."
4. "quero terminar isso até amanhã": ingest/approve/reject migrations, `/process`, screens, dashboard, AI, rehearsal files, README.
5. "a api vou ter que mudar para open ai, pois já tenho crédito lá": provider switch, limited to `ai.py`.
6. Migration 006 (branch insight on active branches only), proposed by the model after reading the live dashboard and approved before it was written.
7. 02/12, rehearsal: "faz um arquivo novo de teste igual eles vão fazer". The model wrote a 30-row file it had not seen run (cp1252, renamed columns, extra column, blank line, duplicates, conflicts with batch 1, an unreadable price and a US date) and predicted the result by running the real `reader → normalize → validate` code against batch 1, before Ian uploaded it.
8. 02/12, design: "use as skills dashboard-designer, ui-ux-pro-max e frontend-design… não tem nenhum botão para acessar aprovados, rejeitados e pendentes". New "Resultados" page, deep-linkable tabs, clickable KPI cards, a design system (IBM Plex, status colours only). Screenshots checked against a local stand-in database before deploying.
9. 02/12, Ian's decisions on the dashboard: "não acho que faz sentido ter [SQL] na tela do usuário… na teoria seria conectado com o ERP" → SQL removed from the screen (migration 007); "ver origem só é necessário pelo que é gerado pela IA" → origin shown only on AI explanations and AI-read values.
10. 02/12, UX review (heuristic, by the model, not tested with users): 10 findings by severity. Ian chose 4 for today: price context on review cards, confirmation before approving a price below cost or >50% off, feedback after each decision, clearer labels.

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

### 2026-12-02 · Assumed `git push` would deploy
- **What happened:** after the first design commits the model told Ian to `git push` and wait for Vercel. The live site did not change.
- **How it was noticed:** the model opened the live page after the push: still the old version, while GitHub had the new commits.
- **What was done:** the project deploys with `npx vercel --prod` (CLI), not through a GitHub integration. Ian now deploys with the CLI; connecting the repo in Vercel stays as a follow-up.

### 2026-12-02 · First "ver origem" redesign was unreadable at half width
- **What happened:** the full `CREATE FUNCTION` text was shown in a dark block inside a half-width column, with sideways scrolling.
- **How it was noticed:** Ian's screenshot ("acho que esse código no ver origem não ficou bom").
- **What was done:** first showed only the function body plus a ready-to-run call; then, by Ian's decision, removed SQL from the screen entirely (see prompt 9).

### 2026-12-02 · Mono font for prices and percentages
- **What happened:** the redesign set prices and percentages in IBM Plex Mono; the comma got a wide gap ("R$ 1 ,71", "66 ,7%").
- **How it was noticed:** reading the model's own screenshots before delivering.
- **What was done:** mono kept only for codes and IDs; numbers with decimals use the sans font with tabular figures.

### 2026-12-02 · Prerender warnings in the server log (pre-existing)
- **What happened:** pages that read filters from the URL logged `HANGING_PROMISE_REJECTION` for every Supabase call: Next 16 tried to prerender them and aborted the fetches. Pages still rendered.
- **How it was noticed:** the server log while testing the new review card locally.
- **What was done:** `await connection()` at the top of each data page, like the home page already had. Log clean on all five pages.

## Validated by hand

- **Before any code:** the expected result for the provided file (76 / 35 / 39, with every row ID and the count per reason) was worked out in SPEC §6. The automated test only checks the code against it; it was never generated from the code.
- **Migrations:** applied by Ian in the Supabase SQL editor, one file at a time. When 002–005 seemed applied but were not, the API check caught it before deploy.
- **Production run of the provided file:** 150 = 76 + 35 + 39; `select * from v_invariants` all `true`; 76 rows in `registered_promotions`; sending the same file again refused with the original date.
- **Dashboard numbers against SQL:** rejections by reason (8/6/5/5/5/3/3/3/1 = 39), branch ranking (F05 66,7% on top after migration 006, which corrected my own wrong prediction).
- **AI output read by a person:** sample explanations (P-073, P-103, P-031, P-015, P-020) read for tone and accuracy; the guardrail discarded 0 of 74 on the first real run. Suggestions are shown, never applied.
- **Rehearsal with an unseen file (02/12):** prediction 11 / 9 / 10 without AI, 11 / 11 / 8 with AI; the live upload gave **30 = 11 + 11 + 8**, conferência ✓. The AI explanation for L-004 cited 90%, which is the row's real discount. The rehearsal batch was then deleted in SQL (ERP rows → rows → batch) so the live database holds only the provided file.
- **Secrets:** key prefixes checked without printing values; keys copied to Vercel through stdin, never pasted into chat, code or commits; `git log -p` scanned for `sk-` / `eyJ` / `sb_secret`.
- **To do by Ian before the call:** approve one review row, reject one with a note, and try to approve both P-015 and P-018 (the second must fail with the conflict message).
