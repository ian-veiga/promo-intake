-- 004_dashboard.sql: every number on screen comes from here (SPEC §9, CLAUDE.md rule 6).
-- Filters (all optional): upload, branch, product, period. Period = promotion range overlaps
-- [p_from, p_to]; rows without valid dates are excluded while a period filter is active.

-- Base set: received rows after filters. Every dashboard function reads from this.
create function dashboard_rows(
  p_upload_id bigint default null,
  p_branch    text   default null,
  p_product   text   default null,
  p_from      date   default null,
  p_to        date   default null
) returns setof received_rows
language sql stable security invoker set search_path = public
as $$
  select rr.*
  from received_rows rr
  where (p_upload_id is null or rr.upload_id = p_upload_id)
    and (p_branch    is null or rr.branch_code = p_branch)
    and (p_product   is null or coalesce(rr.product_code, rr.suggested_product_code) = p_product)
    and (p_from is null or (rr.end_date   is not null and rr.end_date   >= p_from))
    and (p_to   is null or (rr.start_date is not null and rr.start_date <= p_to))
$$;

-- KPIs. check_ok proves received = registered + review + rejected.
create function dashboard_kpis(
  p_upload_id bigint default null, p_branch text default null, p_product text default null,
  p_from date default null, p_to date default null
) returns table (received bigint, registered bigint, review bigint, rejected bigint, check_ok boolean)
language sql stable security invoker set search_path = public
as $$
  select count(*),
         count(*) filter (where status = 'registered'),
         count(*) filter (where status = 'review'),
         count(*) filter (where status = 'rejected'),
         count(*) = count(*) filter (where status in ('registered','review','rejected'))
  from dashboard_rows(p_upload_id, p_branch, p_product, p_from, p_to)
$$;

-- Rejections by primary reason; bars sum to the rejected KPI.
create function dashboard_rejections_by_reason(
  p_upload_id bigint default null, p_branch text default null, p_product text default null,
  p_from date default null, p_to date default null
) returns table (reason text, total bigint)
language sql stable security invoker set search_path = public
as $$
  -- Rows a person rejected in review get their own bar; their primary reason was a review reason.
  select case when decided_by = 'human' then 'human_rejected' else primary_reason end as reason,
         count(*) as total
  from dashboard_rows(p_upload_id, p_branch, p_product, p_from, p_to)
  where status = 'rejected'
  group by 1
  order by total desc, reason
$$;

-- Insight: average discount by category over registered promotions.
create function dashboard_avg_discount_by_category(
  p_upload_id bigint default null, p_branch text default null, p_product text default null,
  p_from date default null, p_to date default null
) returns table (category text, promotions bigint, avg_discount_pct numeric)
language sql stable security invoker set search_path = public
as $$
  select p.category,
         count(*),
         round(avg((p.current_price - rp.promo_price) / p.current_price) * 100, 1)
  from dashboard_rows(p_upload_id, p_branch, p_product, p_from, p_to) d
  join registered_promotions rp on rp.row_id = d.id
  join products p on p.code = rp.product_code
  group by p.category
  order by 3 desc
$$;

-- Insight: exception rate by branch, valid branches only: (review + rejected) / received.
create function dashboard_branch_exception_rate(
  p_upload_id bigint default null, p_branch text default null, p_product text default null,
  p_from date default null, p_to date default null
) returns table (branch_code text, branch_name text, received bigint, exceptions bigint, exception_rate_pct numeric)
language sql stable security invoker set search_path = public
as $$
  select d.branch_code, b.name, count(*),
         count(*) filter (where d.status in ('review','rejected')),
         round(100.0 * count(*) filter (where d.status in ('review','rejected')) / count(*), 1)
  from dashboard_rows(p_upload_id, p_branch, p_product, p_from, p_to) d
  join branches b on b.code = d.branch_code
  group by d.branch_code, b.name
  order by 5 desc, 4 desc, d.branch_code
$$;

-- Insight: requesters with the most exceptions.
create function dashboard_requester_exceptions(
  p_upload_id bigint default null, p_branch text default null, p_product text default null,
  p_from date default null, p_to date default null
) returns table (requester text, received bigint, exceptions bigint)
language sql stable security invoker set search_path = public
as $$
  select coalesce(requester, '(sem solicitante)'), count(*),
         count(*) filter (where status in ('review','rejected'))
  from dashboard_rows(p_upload_id, p_branch, p_product, p_from, p_to)
  group by 1
  order by 3 desc, 2 desc, 1
$$;

-- "Ver origem": the exact SQL of each dashboard function, read from the database itself.
create function dashboard_sources() returns table (name text, definition text)
language sql stable security invoker set search_path = public
as $$
  select p.proname::text, pg_get_functiondef(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'dashboard\_%'
  order by 1
$$;

-- Batch result banner: counts per upload, from SQL.
create view v_upload_summary
with (security_invoker = true) as
select u.id as upload_id, u.file_name, u.received_on, u.uploaded_at, u.mapping_source, u.total_rows,
       count(rr.id) as received,
       count(rr.id) filter (where rr.status = 'registered') as registered,
       count(rr.id) filter (where rr.status = 'review') as review,
       count(rr.id) filter (where rr.status = 'rejected') as rejected
from uploads u
left join received_rows rr on rr.upload_id = u.id
group by u.id;

-- Stage of every registered promotion (D6): calculated, never stored. Today = America/Recife.
create view v_promotion_stages
with (security_invoker = true) as
select rp.id, rp.row_id, rp.product_code, p.description, rp.branch_code, b.name as branch_name,
       rp.promo_price, p.current_price, rp.start_date, rp.end_date, rp.registered_by, rp.registered_at,
       rr.upload_id, rr.source_row_id,
       case
         when rp.start_date > (now() at time zone 'America/Recife')::date then 'scheduled'
         when rp.end_date   < (now() at time zone 'America/Recife')::date then 'ended'
         else 'active'
       end as stage
from registered_promotions rp
join products p on p.code = rp.product_code
join branches b on b.code = rp.branch_code
join received_rows rr on rr.id = rp.row_id;

-- SQL invariants (SPEC §12), one row per upload; all three must be true.
create view v_invariants
with (security_invoker = true) as
select u.id as upload_id,
       s.received = s.registered + s.review + s.rejected as totals_add_up,
       s.registered = (select count(*) from registered_promotions rp join received_rows rr on rr.id = rp.row_id
                        where rr.upload_id = u.id) as registered_matches_erp,
       not exists (select 1 from registered_promotions rp join received_rows rr on rr.id = rp.row_id
                   where rr.upload_id = u.id and rr.status <> 'registered') as erp_rows_are_registered
from uploads u
join v_upload_summary s on s.upload_id = u.id;

revoke all on function
  dashboard_rows(bigint, text, text, date, date),
  dashboard_kpis(bigint, text, text, date, date),
  dashboard_rejections_by_reason(bigint, text, text, date, date),
  dashboard_avg_discount_by_category(bigint, text, text, date, date),
  dashboard_branch_exception_rate(bigint, text, text, date, date),
  dashboard_requester_exceptions(bigint, text, text, date, date),
  dashboard_sources()
from public, anon, authenticated;

grant execute on function
  dashboard_rows(bigint, text, text, date, date),
  dashboard_kpis(bigint, text, text, date, date),
  dashboard_rejections_by_reason(bigint, text, text, date, date),
  dashboard_avg_discount_by_category(bigint, text, text, date, date),
  dashboard_branch_exception_rate(bigint, text, text, date, date),
  dashboard_requester_exceptions(bigint, text, text, date, date),
  dashboard_sources()
to service_role;

revoke all on v_upload_summary, v_promotion_stages, v_invariants from anon, authenticated;
