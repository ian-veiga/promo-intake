-- 001_schema.sql: tables, constraints, inactive-branch trigger, active-promotions view, RLS.
-- Source of truth: SPEC.md §4. Write functions (ingest_upload, approve_row, reject_row) come in a later migration.
-- Apply with `supabase db push`, or paste into the Supabase SQL editor.

-- btree_gist lets the exclusion constraint mix "=" on text with "&&" on dateranges (D8).
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Uploads and received rows
-- ---------------------------------------------------------------------------

create table uploads (
  id             bigint generated always as identity primary key,
  file_name      text not null,
  file_hash      text not null unique,            -- D9: same file is refused
  received_on    date not null,                   -- reference date for "expired" etc.
  uploaded_at    timestamptz not null default now(),
  column_mapping jsonb not null,                  -- sent header -> field
  mapping_source text not null check (mapping_source in ('rules','ai_confirmed')),
  total_rows     int not null check (total_rows >= 0)
);

create table received_rows (
  id                     bigint generated always as identity primary key,
  upload_id              bigint not null references uploads(id),
  line_number            int not null,
  source_row_id          text,                    -- id_linha as sent
  raw                    jsonb not null,          -- original cells, untouched
  product_code           text,                    -- normalized values (nullable; may be invalid)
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

create index row_reasons_row_id_idx on row_reasons (row_id);
-- received_rows(upload_id) is already covered by the unique (upload_id, line_number) index.

-- ---------------------------------------------------------------------------
-- The "ERP"
-- ---------------------------------------------------------------------------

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
  -- D8: no overlapping promotions for the same product + branch.
  constraint registered_promotions_no_overlap exclude using gist (
    product_code with =,
    branch_code  with =,
    daterange(start_date, end_date, '[]') with &&
  )
);

-- D8: a closed branch cannot receive promotions, even if the Python rules miss it.
create function refuse_inactive_branch() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from branches b where b.code = new.branch_code and not b.is_active) then
    raise exception 'Filial % está encerrada.', new.branch_code
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger registered_promotions_refuse_inactive_branch
  before insert or update of branch_code on registered_promotions
  for each row execute function refuse_inactive_branch();

-- ---------------------------------------------------------------------------
-- Calculated state (D6): never stored. "Today" is America/Recife, not UTC.
-- security_invoker: the view runs with the caller's rights, so RLS still applies.
-- ---------------------------------------------------------------------------

create view v_active_promotions
with (security_invoker = true) as
select rp.*, p.description, b.name as branch_name
from registered_promotions rp
join products p on p.code = rp.product_code
join branches b on b.code = rp.branch_code
where (now() at time zone 'America/Recife')::date between rp.start_date and rp.end_date;

-- ---------------------------------------------------------------------------
-- Security: RLS on, no policies. Only the secret key (service role, server side) gets through.
-- ---------------------------------------------------------------------------

alter table products              enable row level security;
alter table branches              enable row level security;
alter table uploads               enable row level security;
alter table received_rows         enable row level security;
alter table row_reasons           enable row level security;
alter table registered_promotions enable row level security;

revoke all on products, branches, uploads, received_rows, row_reasons,
              registered_promotions, v_active_promotions
  from anon, authenticated;
revoke execute on function refuse_inactive_branch() from public, anon, authenticated;
