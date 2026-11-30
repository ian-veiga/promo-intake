# AI log

Required deliverable. Records the AI tools used, the main prompts, and every time the AI was wrong: what happened, how it was noticed, and what was done.

## Tools and models

- Claude Code (Claude Opus 5.5) for planning, scaffolding and code, guided by `CLAUDE.md` and `SPEC.md`.
- App runtime AI: Anthropic API, model set by `ANTHROPIC_MODEL` (see SPEC §7). Not wired up yet.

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

## Validated by hand

- (fill in as we go)
