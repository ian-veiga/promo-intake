-- 006_branch_insight_active_only.sql: the "branch with the highest exception rate" insight
-- counts only active branches. A closed branch (F07, F08) has 100% exceptions by definition
-- (every row is rejected as branch_inactive), so it always topped the ranking and said nothing.
-- Same signature and columns as in 004; only the filter changes.

create or replace function dashboard_branch_exception_rate(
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
  where b.is_active
  group by d.branch_code, b.name
  order by 5 desc, 4 desc, d.branch_code
$$;

-- create or replace keeps existing grants; restated so this file is safe on its own.
revoke all on function dashboard_branch_exception_rate(bigint, text, text, date, date) from public, anon, authenticated;
grant execute on function dashboard_branch_exception_rate(bigint, text, text, date, date) to service_role;

notify pgrst, 'reload schema';
