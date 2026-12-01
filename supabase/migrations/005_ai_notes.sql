-- 005_ai_notes.sql: store AI explanations (SPEC §5.6, §7.1). Text only: never touches status.
-- p = [{"reason_id": n, "text": "..."}]. Idempotent: only fills explanations that are still empty.

create function save_ai_notes(p jsonb) returns int
language sql
security invoker
set search_path = public
as $$
  with notes as (
    select (x ->> 'reason_id')::bigint as reason_id, left(x ->> 'text', 400) as text
    from jsonb_array_elements(coalesce(p, '[]'::jsonb)) x
    where nullif(trim(x ->> 'text'), '') is not null
  ), updated as (
    update row_reasons rr
       set ai_explanation = n.text
      from notes n
     where rr.id = n.reason_id and rr.ai_explanation is null
    returning 1
  )
  select count(*)::int from updated
$$;

revoke all on function save_ai_notes(jsonb) from public, anon, authenticated;
grant execute on function save_ai_notes(jsonb) to service_role;
