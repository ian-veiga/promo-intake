# SPEC — Promo Intake (Teste Product IA, Nível I)

Source of truth for what we build and why. If code and this file disagree, fix one of them in the same commit.

Received: 30/11/2026 · Deadline: 05/12/2026 · Effort target: 5–8 h

---

## 1. Problem and goal

Every week the commercial team sends a spreadsheet of promotions (product, branch, promo price, start, end). Today a person keys each line into the ERP by hand: hours of work and pricing errors.

We build a web app where someone uploads that CSV and the app:

1. reads and cleans every row,
2. sorts each row into **registered**, **needs review** or **rejected**, always with the reason,
3. writes registered rows into a table that stands in for the ERP,
4. lets a person approve or reject the review rows,
5. shows a dashboard fed only by the database.

Public link, no login (allowed at this level).

---

## 2. Locked decisions (and why — reuse these in the README and the live call)

| # | Decision | Why |
|---|----------|-----|
| D1 | **Fixed rules decide every status. AI never decides.** AI only reads unreadable input, explains exceptions and suggests answers. | Same file → same result, every time. Every number traceable to the DB. Gives the answer to 5(a). |
| D2 | Next.js (React, TypeScript) front end + Python (FastAPI) backend in **one Vercel project**; Supabase (Postgres) database. | One repo, one deploy, no cold-start sleep in the live demo. Python is what Ian explains best; React + Supabase + Vercel already shipped before (Mestre Analytics). |
| D3 | **Reject** = registering is impossible or meaningless. **Review** = possible but risky. Rejection wins when both apply. | Simple test anyone can apply to a new case. |
| D4 | Review rows get **Approve / Reject** only. No editing or cancelling in v1. | Closes the loop without needing permissions and change history. |
| D5 | Every row keeps **all** its reasons (separate table). Status and dashboard use the **primary** (highest-priority) reason. | 5 rows in this file have 2 problems; charts must still add up. |
| D6 | "In effect" is **calculated** from dates (a view), never stored. | Stored time-dependent status goes stale every midnight. Rule: store what a person or the system decided; calculate what the calendar decides. |
| D7 | Registered promotions are **kept forever**. | Period filters, conflict checks against future files, audit. |
| D8 | The **database also refuses bad data** in the ERP table (FKs, checks, no overlapping promotions per product+branch). | Second line of defense behind the Python code; half the answer to 5(b). |
| D9 | Same file uploaded twice is **refused before processing** (content hash). New rows are checked against what is **already registered**. | Live test uploads a new file into a database that already has data. |
| D10 | If the AI fails or times out, **the upload still works**; fixed messages are shown. | The demo must not depend on an external service. |

---

## 3. Architecture

```
Browser (Next.js page)
   │ 1. upload CSV + "data de recebimento"
   ▼
FastAPI  POST /svc/api/process ──► read → map columns → normalize → validate → classify
   │                         (pure Python, no AI unless input is unreadable)
   │ 2. one RPC call: ingest_upload(payload)  ── single transaction
   ▼
Supabase Postgres: products, branches, uploads, received_rows, row_reasons,
                   registered_promotions, v_active_promotions, dashboard functions
   ▲
   │ 3. FastAPI POST /svc/api/enrich/{upload_id}  (AI explanations; optional, async to the user)
   │ 4. Next.js server routes: approve/reject via RPC, dashboard queries
Browser renders three lists + dashboard
```

- Start from Vercel's official **Next.js + FastAPI starter** (Vercel Services monorepo: `frontend/` + `backend/`). Read its README before scaffolding; follow its current conventions. Fallback if Services fights you on the Hobby plan: the classic pattern with FastAPI in `/api` and a `next.config` rewrite.
- Scaffolded from `vercel/examples` → `services/nextjs-fastapi` (public-backend variant). `vercel.json` rewrites `/svc/api/*` to the FastAPI service and everything else to Next.js; FastAPI routes keep the `/svc/api` prefix. The browser calls `/svc/api/process` directly (same origin, no CORS).
- **All database access is server-side** (FastAPI and Next.js server routes/components) using the Supabase secret key (`SUPABASE_SECRET_KEY`, `sb_secret_…`, which bypasses RLS). Nothing in the browser talks to Supabase. RLS enabled on every table with no anon policies.

### Repository layout

```
frontend/                 Next.js App Router, TypeScript, Tailwind
backend/
  main.py                 FastAPI app (Vercel entrypoint main:app): /svc/api/process, /svc/api/enrich/{upload_id}, /svc/api/health
  app/reader.py           encoding, delimiter, header mapping
  app/normalize.py        cell-level parsing (price, date, codes)
  app/validate.py         PURE function: rows + reference data -> results. No I/O.
  app/reasons.py          reason codes, severities, priorities, pt-BR messages
  app/ai.py               OpenAI calls (Responses API, strict JSON schema), output checks, fallbacks
  app/db.py               Supabase client, ingest RPC
  tests/                  pytest; fixtures incl. messy files for rehearsal
supabase/migrations/      all schema, views, functions (SQL, versioned)
data/                     the 3 provided CSVs (fictitious; allowed in repo)
docs/plano-da-solucao.md  1-page plan in pt-BR + answers 5(a) 5(b)
docs/ai-log.md            AI log (required deliverable)
README.md SPEC.md CLAUDE.md vercel.json .env.example
```

---

## 4. Data model (draft migration)

Schema names in English. UI text in Brazilian Portuguese.

```sql
create extension if not exists btree_gist;

create table products (
  code          text primary key,
  description   text not null,
  category      text not null,
  current_price numeric(10,2) not null check (current_price > 0),
  cost          numeric(10,2) not null check (cost > 0)
);

create table branches (
  code      text primary key,
  name      text not null,
  city      text not null,
  state     char(2) not null,
  is_active boolean not null
);

create table uploads (
  id             bigint generated always as identity primary key,
  file_name      text not null,
  file_hash      text not null unique,            -- D9
  received_on    date not null,                   -- reference date for "expired" etc.
  uploaded_at    timestamptz not null default now(),
  column_mapping jsonb not null,                  -- sent header -> field
  mapping_source text not null check (mapping_source in ('rules','ai_confirmed')),
  total_rows     int not null
);

create table received_rows (
  id                     bigint generated always as identity primary key,
  upload_id              bigint not null references uploads(id),
  line_number            int not null,
  source_row_id          text,                    -- id_linha as sent
  raw                    jsonb not null,          -- original cells, untouched
  product_code           text,                    -- normalized values (nullable)
  description            text,
  branch_code            text,
  promo_price            numeric(10,2),
  start_date             date,
  end_date               date,
  requester              text,
  suggested_product_code text,
  status                 text not null check (status in ('registered','review','rejected')),
  primary_reason         text,                    -- null when registered by rules
  normalization_notes    text[] not null default '{}',
  decided_by             text not null default 'rules' check (decided_by in ('rules','human')),
  decision_note          text,
  decided_at             timestamptz,
  unique (upload_id, line_number)
);

create table row_reasons (
  id             bigint generated always as identity primary key,
  row_id         bigint not null references received_rows(id) on delete cascade,
  code           text not null,
  severity       text not null check (severity in ('reject','review')),
  priority       int  not null,
  message        text not null,                   -- fixed pt-BR text from rules
  facts          jsonb not null default '{}',     -- every number the AI may cite
  ai_explanation text
);

-- The "ERP"
create table registered_promotions (
  id            bigint generated always as identity primary key,
  row_id        bigint not null unique references received_rows(id),
  product_code  text not null references products(code),
  branch_code   text not null references branches(code),
  promo_price   numeric(10,2) not null check (promo_price > 0),
  start_date    date not null,
  end_date      date not null,
  registered_by text not null check (registered_by in ('auto','approved')),
  registered_at timestamptz not null default now(),
  check (end_date >= start_date),
  exclude using gist (                          -- D8: no overlaps per product+branch
    product_code with =,
    branch_code  with =,
    daterange(start_date, end_date, '[]') with &&
  )
);
-- Also: trigger refusing inserts whose branch is inactive.

create view v_active_promotions as
select rp.*, p.description, b.name as branch_name
from registered_promotions rp
join products p on p.code = rp.product_code
join branches b on b.code = rp.branch_code
where (now() at time zone 'America/Recife')::date between rp.start_date and rp.end_date;
```

Stage of a registered promotion (calculated, D6): `scheduled` (start > today), `active`, `ended` (end < today). Use `America/Recife` for "today", never UTC.

Postgres functions (in migrations):

- `ingest_upload(p jsonb)`: inserts upload, all rows, all reasons and the auto-registered promotions **in one transaction**. Raises a clear error on duplicate `file_hash`.
- `approve_row(p_row_id bigint, p_note text)`: only from `review`; inserts into `registered_promotions` (using `suggested_product_code` when present); sets `status='registered', decided_by='human'`. An exclusion violation becomes the message "Conflita com promoção já cadastrada (linha X)". The row stays in review.
- `reject_row(p_row_id bigint, p_note text)`: only from `review`; note required.
- `dashboard_*` functions/views: see §9. The exact SQL lives in migrations, so any dashboard number can be shown back to its query.

---

## 5. Pipeline

### 5.1 Read (`reader.py`)

- Encoding: try `utf-8-sig` (the provided files start with a BOM; plain `utf-8` breaks the first header), then `cp1252` (Excel exports in Brazil).
- Delimiter: sniff among `;` `,` `\t`.
- Read **every cell as text**. Never let a library infer types (leading zeros, commas, dates).
- Skip fully empty lines. Keep the original line number.
- SHA-256 of the raw bytes → `file_hash`.

### 5.2 Column mapping

Required fields: `cod_produto`, `filial`, `preco_promocional`, `data_inicio`, `data_fim`. Optional: `id_linha`, `descricao_produto`, `solicitante`. If `id_linha` is missing, generate `L-001…`.

1. Normalize each header (lowercase, no accents, spaces/hyphens → `_`) and match against an alias list, e.g. `filial ← filial, loja, unidade, cod_filial, cd_filial`; `preco_promocional ← preco_promocional, preco_promo, preco, valor_promocional`.
2. If every required field is matched → `mapping_source='rules'`, continue.
3. Otherwise → **AI mapping** (§7.2), then **show the proposed mapping and ask the user to confirm** (one click). Nothing is saved until confirmed. Confirmed → `mapping_source='ai_confirmed'`.
4. If required fields are still missing → refuse the file with a clear message. No guessing.

### 5.3 Normalize (`normalize.py`) — format only, never business

| Field | Accepted | Output | Note recorded |
|-------|----------|--------|---------------|
| `cod_produto` | trim spaces | text | "Espaços removidos do código" |
| `filial` | trim, uppercase | text | "Filial 'f04' padronizada para 'F04'" |
| `preco_promocional` | `12.90`, `12,90`, `R$ 12,90`, `1.234,56` | numeric(10,2) | "Preço 'R$ 12,84' lido como 12.84" |
| dates | `YYYY-MM-DD`, `DD/MM/YYYY`, `D/M/YYYY` | date | "Data '13/12/2026' lida como 2026-12-13" |

- Never interpret `MM/DD`. This is a Brazilian file.
- A value no rule can read → **AI value reader** (§7.2). Success → reason `ai_read_value` (review). Failure → `price_invalid` / `date_invalid` (reject).
- Notes are information, not reasons. They don't change the status.

### 5.4 Validate (`validate.py`) — pure function

Input: normalized rows, `products`, `branches`, existing registered promotions and pending review rows for the same product+branch pairs, `received_on`. Output per row: status, ordered reasons with facts, suggested code.

Thresholds are constants in one place: `DEEP_DISCOUNT = 0.50`, `MAX_DURATION_DAYS = 60`.

#### Reason catalogue (priority 1 = most serious; primary reason = lowest number)

**Reject**

| P | code | Condition | Message (pt-BR) |
|---|------|-----------|-----------------|
| 1 | `product_missing` | code blank **and** description has no exact catalog match | Código do produto em branco. |
| 2 | `product_not_found` | code not in `products` | Produto {code} não existe no cadastro. |
| 3 | `branch_missing` | branch blank | Filial em branco. |
| 4 | `branch_not_found` | branch not in `branches` | Filial {branch} não existe. |
| 5 | `branch_inactive` | branch `is_active = false` | Filial {branch} está encerrada. |
| 6 | `price_missing` | price blank | Preço promocional em branco. |
| 7 | `price_invalid` | unreadable or ≤ 0 | Preço promocional inválido. |
| 8 | `date_missing` | start or end blank | Data de início ou fim em branco. |
| 9 | `date_invalid` | unreadable date | Data ilegível. |
| 10 | `dates_inverted` | end < start | Fim ({end}) antes do início ({start}); as datas parecem invertidas. Reenvie corrigido. |
| 11 | `already_expired` | end < `received_on` | Promoção terminou em {end}, antes do recebimento ({received_on}). |
| 12 | `duplicate_in_file` | identical normalized (code, branch, price, start, end) to an earlier row in the same file | Linha idêntica a {other}. |
| 13 | `already_registered` | identical to a promotion already registered | Promoção idêntica já cadastrada (lote {upload}, linha {row}). |

**Review**

| P | code | Condition | Message (pt-BR) |
|---|------|-----------|-----------------|
| 20 | `ai_read_value` | a value was read by AI | A IA leu '{raw}' como {value} no campo {field}. |
| 21 | `code_from_description` | code blank, description exactly matches a catalog item | Código em branco; pela descrição, sugerido {code}. |
| 22 | `description_mismatch` | description ≠ catalog description for that code | Descrição '{sent}' não corresponde ao produto {code} ('{catalog}'). |
| 23 | `conflict_in_file` | same product+branch, overlapping dates, different terms, same file → **both rows**. Only rows with no reject reason take part (a rejected row can't conflict). | Conflita com {other}: mesmo produto e filial, datas sobrepostas. |
| 24 | `conflict_existing` | overlaps a registered or pending-review promotion from an earlier upload | Conflita com promoção já existente (lote {upload}, linha {row}). |
| 25 | `price_below_cost` | price < cost | Preço R$ {price} abaixo do custo R$ {cost}. |
| 26 | `deep_discount` | (current − price) / current > 50% | Desconto de {pct}% sobre o preço atual R$ {current}. |
| 27 | `price_not_below_current` | price ≥ current price | Preço R$ {price} não é menor que o preço atual R$ {current}. |
| 28 | `start_in_past` | start < `received_on` ≤ end | Início ({start}) antes do recebimento; a promoção já estaria valendo. |
| 29 | `long_duration` | end − start > 60 days | Promoção dura {days} dias. |

Status = `rejected` if any reject reason, else `review` if any review reason, else `registered`.

Facts stored per reason (used by AI and by the UI): `price`, `cost`, `current_price`, `discount_pct`, `start`, `end`, `days`, `other_row`, etc.

### 5.5 Persist

One RPC `ingest_upload(payload)`. Registered rows go into `registered_promotions` with `registered_by='auto'`. If the DB rejects anything (exclusion, FK), the whole upload fails with a readable error. That would mean a bug in `validate.py`; fix it, never bypass it.

### 5.6 Enrich (AI, after saving)

The front end shows the three lists immediately, then calls `POST /svc/api/enrich/{upload_id}`. Explanations fill in as they arrive. Failure leaves `ai_explanation` null and the UI shows the fixed message.

---

## 6. Expected results for the provided file (test fixture)

`received_on = 2026-11-30`. Totals: **150 = 76 registered + 35 review + 39 rejected.**

- **registered (76):** P-001, P-002, P-003, P-008, P-009, P-010, P-014, P-016, P-017, P-022, P-024, P-025, P-026, P-027, P-028, P-029, P-030, P-034, P-035, P-036, P-037, P-039, P-040, P-042, P-046, P-047, P-048, P-050, P-051, P-052, P-054, P-056, P-059, P-061, P-062, P-063, P-065, P-070, P-075, P-076, P-079, P-080, P-082, P-086, P-090, P-093, P-097, P-098, P-100, P-101, P-104, P-105, P-106, P-110, P-111, P-115, P-117, P-119, P-120, P-122, P-128, P-130, P-131, P-132, P-133, P-134, P-135, P-136, P-137, P-138, P-140, P-142, P-143, P-148, P-149, P-150
- **review (35):** P-004, P-005, P-007, P-012, P-015, P-018, P-031, P-032, P-041, P-043, P-044, P-045, P-049, P-053, P-058, P-066, P-072, P-073, P-078, P-081, P-084, P-085, P-089, P-091, P-092, P-094, P-095, P-096, P-099, P-103, P-109, P-112, P-123, P-126, P-145
- **rejected (39):** P-006, P-011, P-013, P-019, P-020, P-021, P-023, P-033, P-038, P-055, P-057, P-060, P-064, P-067, P-068, P-069, P-071, P-074, P-077, P-083, P-087, P-088, P-102, P-107, P-108, P-113, P-114, P-116, P-118, P-121, P-124, P-125, P-127, P-129, P-139, P-141, P-144, P-146, P-147

Rejected by primary reason: product_not_found 8 · branch_not_found 5 · branch_missing 1 · branch_inactive 3 · price_missing 3 · date_missing 3 · dates_inverted 6 · already_expired 5 · duplicate_in_file 5 (total 39).

Rows with 2 problems (rejection wins): P-011, P-013, P-023, P-074, P-146 (each also below cost).

Known data issues found (for README and the call):
- Format only, auto-fixed: lowercase branch (9), spaces in code (8), comma decimal (8), `R$` prefix (5), `DD/MM/YYYY` dates (15 rows). UTF-8 BOM in all 3 files.
- Business: 8 codes not in catalog ("Combo Verao", "Cesta Basica Premium", "Produto Teste"), 6 invalid/blank branches, 3 closed branches (F07, F08), 6 inverted date ranges, 5 already expired, 3 blank prices, 3 blank dates, 5 exact duplicates, 6 conflicting pairs, 13 below cost (6 with 78–90% discounts, likely typos), 7 "promotions" above current price, 4 description/code mismatches, 1 blank code recoverable by description, 3 promotions of ~5 months.

If a rule change alters these lists, stop and get Ian's explicit OK before updating the fixture.

---

## 7. AI usage

Provider: **OpenAI** (changed from Anthropic on 01/12: Ian already has credit there). Model: small/cheap model via `OPENAI_MODEL` env var (default `gpt-6-luna`, "most efficient model for focused, high-volume tasks" on the OpenAI models page). Key in `OPENAI_API_KEY`. **Spending limit set in the OpenAI dashboard (US$ 3/month on the key's project, set 01/12).** Responses API with a strict JSON schema. Timeout 20 s, 1 retry, then fallback. Nothing else in this section changes: the provider is behind `backend/app/ai.py` only.

Every AI output is **checked by code** before use.

### 7.1 Exception explanations (priority 1)

- One call per upload with all review/rejected rows: `[{row_id, reasons: [{code, message, facts}]}]`.
- Ask for JSON `{row_id: "explicação em pt-BR, até 240 caracteres, com ação sugerida"}`.
- Guardrail: extract every number from the AI text; each must appear in that row's `facts` (allowing BR formatting). Any unknown number → discard and keep the fixed message. Log the discard.
- Example target: "Mussarela a R$ 4,65 está 90% abaixo do preço atual (R$ 46,11) e abaixo do custo. Parece erro de digitação: confirme com Renata Alves antes de aprovar."

### 7.2 Reading unknown files (priority 2 — protects the live test)

- **Column mapping:** send only the header + 3 sample rows. Ask for JSON `{sent_header: field | "ignore"}`. Code checks: each field used once; all required present; content plausible (branch column mostly matches `^F\w\w$`, price column mostly parses as a number, date columns mostly parse). Then the user confirms on screen.
- **Value reader:** batch all unreadable cells in one call: `[{field, raw, received_on}]` → `{value | null}`. Code checks the type. The row gets `ai_read_value` (review).
- **The AI reads, it never corrects.** It only receives values rules could not read. A readable but wrong value (`F0A`, `F99`) is never sent to the AI; a rule rejects it.

### 7.3 Suggestions for ambiguous rows (priority 3)

- For `description_mismatch` and `product_missing`: send the sent description, the price and the 60-item catalog (code, description, current price). Ask for the most likely product + one-sentence reasoning.
- Code checks the suggested code exists. The row **stays in review**; the suggestion is shown, never applied automatically.

### Where fixed rules are used instead (and why)

All format normalization of known patterns, every validation rule, the status decision, every number on the dashboard, and the insight sentences (templates filled from SQL). These are cheaper, instant, deterministic and testable.

---

## 8. Screens (UI in pt-BR)

1. **Enviar planilha:** file input + "Data de recebimento" (defaults to today, editable; use 30/11/2026 for the provided file). On AI mapping: confirmation panel. On duplicate file: "Este arquivo já foi processado em {data}."
2. **Resultado do lote:** totals banner, then three tabs: Cadastradas / Em revisão / Rejeitadas. Each row: id, product, branch, price, dates, requester, primary reason, all reasons (expandable), normalization notes, AI explanation/suggestion when present. Review rows: **Aprovar** and **Rejeitar** (Rejeitar requires a note). Errors from `approve_row` are shown inline. (02/12, after a UX review) Each review card shows promo price · current price · cost · discount side by side; approving a row flagged below cost or >50% discount asks for confirmation first; every decision shows a short confirmation with where the row went. AI text (explanations, "Valor lido pela IA") has a "ver origem" with the row data the AI received and the code check applied; rule and SQL results don't.
3. **Resultados** (added 02/12, Ian's request: the three lists were only reachable from a batch link): every row from every batch in the same three tabs, optional batch filter, approve/reject inline. Totals from `dashboard_kpis`, same as the dashboard. Tabs are deep-linkable (`?tab=review`); KPI cards on the dashboard, results and batch pages link to their list.
4. **Dashboard** (§9).
5. **Promoções vigentes:** the view, with stage badges.

---

## 9. Dashboard (every number from SQL in migrations)

Filters: upload (all / one), branch, product, period. Period = rows whose promotion range overlaps the selected range. Rows without valid dates are excluded while a period filter is active; say so on screen.

- **KPIs:** received, registered, review, rejected. Show a check: received = registered + review + rejected.
- **Rejections by primary reason:** bar chart; bars sum to the rejected KPI.
- **Insights (templates, not AI):**
  - Average discount by category (registered promotions): `avg((current_price - promo_price) / current_price)`.
  - Branch with the highest exception rate: (review + rejected) / received, valid **and active** branches only (a closed branch is 100% by definition; migration 006).
  - Requester with the most exceptions.
- **Traceability:** not on screen (02/12, Ian's decision: the audience is commercial/directors, and in a real setup these numbers would come from the ERP). In the call: pick a number → run the same `dashboard_*` function in the Supabase SQL editor (calls listed in the README). `dashboard_sources()` was dropped in migration 007. Insights keep a collapsed "ver todas …" table with the full ranking (data, not code).

---

## 10. Endpoints

| Method | Path | Who | Does |
|--------|------|-----|------|
| POST | `/svc/api/process` | FastAPI | multipart file + `received_on` (+ optional confirmed mapping). Returns `{needs_confirmation, mapping, preview}` or `{upload_id, counts}` |
| POST | `/svc/api/enrich/{upload_id}` | FastAPI | AI explanations + suggestions; idempotent |
| GET | `/svc/api/health` | FastAPI | liveness |
| POST | `/api/rows/{id}/approve` | Next.js | RPC `approve_row` |
| POST | `/api/rows/{id}/reject` | Next.js | RPC `reject_row` |

Max upload 2 MB, `.csv` only.

---

## 11. Security and configuration

- `.env.example` with names only: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `OPENAI_API_KEY`, `OPENAI_MODEL`.
- No `NEXT_PUBLIC_` secrets. `.env*` in `.gitignore` from the first commit.
- RLS on, no anon policies. Secret key (`SUPABASE_SECRET_KEY`) only on the server; never the publishable key for data access.
- Before submitting: scan git history for keys (`git log -p | grep -iE "sk-|eyJ"`).

---

## 12. Tests and checks (answer to 5(b))

- `tests/test_validate.py`: the provided file must produce exactly the lists in §6. One unit test per reason code.
- `tests/test_normalize.py`: every accepted format, plus things that must **not** be read (`MM/DD`, `F0A` stays `F0A`).
- Rehearsal fixtures for the live test: renamed columns, comma delimiter, `cp1252` encoding, extra column, `"1º de dezembro"`, blank lines, a file re-sent with one corrected row.
- SQL invariants (a query in the README):
  - received = registered + review + rejected, per upload;
  - count(status = 'registered') = count(registered_promotions);
  - every `registered_promotions.row_id` points to a row with status `registered`.

---

## 13. Out of scope for v1 (and why)

- Editing or cancelling promotions: needs permissions and change history (v2: a `cancelled_at` column, never delete).
- Login and roles: not required at this level; the link is public.
- Real ERP integration: the `registered_promotions` table stands in for it.
- Auto-fixing inverted dates or suspicious prices: a guess about margin is a human decision.

---

## 14. Deliverables checklist

- [ ] Public app link (no login), up until 7 days after the call
- [ ] Repo with steady commit history (small commits from day one)
- [ ] README: what it is, how it works, how to run, where AI vs fixed rules and why, why Supabase, known limitations
- [ ] `docs/plano-da-solucao.md`: 1 page, **Brazilian Portuguese, no technical terms**, the 6 questions + answers 5(a) and 5(b)
- [ ] `docs/ai-log.md`: tools/models, main prompts, ≥ 2 AI mistakes (how noticed, what was done), what was validated by hand
- [ ] Submit by e-mail before 05/12

Plan metrics (Q4 of the plan): % of rows registered with no human action; hours of manual entry saved per week.

5(a) draft: the solution never registers a doubtful row, never fixes a value it could read, and never chooses between two conflicting prices by itself. A person approves.
5(b) draft: automated tests with the known answer for this file; database rules that refuse bad data; every ERP row linked to its original line; the totals check.

---

## 15. Plan by day

| Day | Goal |
|-----|------|
| Mon 30/11 | Accounts (GitHub, Supabase, Vercel, Anthropic + limit). Scaffold from template. First deploy of "hello". |
| Tue 01/12 | `reader` + `normalize` + `validate` + tests passing the §6 fixture. |
| Wed 02/12 | Migrations, `ingest_upload`, `/process`, upload screen + three lists, deploy. |
| Thu 03/12 | Approve/reject, dashboard + insights + "ver origem", AI 7.1 → 7.2 → 7.3. |
| Fri 04/12 | Rehearsal with messy files, README, plan (pt-BR), AI log, key scan, final deploy. |
| Sat 05/12 | Buffer + submit. |

---

## 16. Assumptions log (add as you go)

- Year in dates is always explicit; no year inference except when AI reads free-text dates (uses `received_on`).
- Discount is measured against `products.current_price`.
- A branch with `situacao = inativa` cannot receive promotions.
- `id_linha` is not trusted as unique; identity is (upload, line number).
- Description match (code recovery and `description_mismatch`) is exact after trimming, collapsing spaces and ignoring case. No fuzzy matching in rules; fuzzy suggestions are the AI's job (§7.3).
- Every applicable reason is recorded on every row, rejected ones included (that is how P-011 etc. also carry `price_below_cost`). Only `conflict_in_file` / `conflict_existing` skip rows that already have a reject reason.
- `duplicate_in_file` marks the later row(s); the first occurrence is judged on its own (P-048 registered, P-071 rejected).
- Date ranges are inclusive on both ends, matching `daterange(start, end, '[]')` in the DB.
- When the code is recovered from the description, price checks use the suggested product.
- `start_in_past` is only checked when the promotion is not already expired (the two are exclusive by definition).
- Ambiguous prices such as `1.234` (thousands or decimals?) are not read by rules.
- Header aliases deliberately exclude `produto` and `cod` (they often hold the product name); such files go to the confirmed mapping step.
