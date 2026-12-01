-- 002_ingest_upload.sql: write one whole upload in a single transaction (SPEC §4, §5.5).
--
-- Payload (built by backend/app/db.py from validate.py results):
-- {
--   "upload": {file_name, file_hash, received_on, column_mapping, mapping_source},
--   "rows": [{line_number, source_row_id, raw, product_code, description, branch_code,
--             promo_price, start_date, end_date, requester, suggested_product_code,
--             status, primary_reason, normalization_notes: [..],
--             reasons: [{code, severity, priority, message, facts}]}]
-- }
-- Returns {"upload_id": n, "received": n, "registered": n, "review": n, "rejected": n}.
-- Any constraint error (overlap, FK, inactive branch) aborts the whole upload: that means a
-- bug in validate.py, never something to bypass (CLAUDE.md rule 10).

create function ingest_upload(p jsonb) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  u          jsonb := p -> 'upload';
  v_upload   bigint;
  v_row_id   bigint;
  v_previous timestamptz;
  r          jsonb;
  v_counts   jsonb;
begin
  if u is null or jsonb_typeof(p -> 'rows') is distinct from 'array' then
    raise exception 'Payload inválido: esperado {upload, rows[]}.' using errcode = 'invalid_parameter_value';
  end if;

  -- D9: the same file is refused before anything is written.
  select uploaded_at into v_previous from uploads where file_hash = u ->> 'file_hash';
  if found then
    raise exception 'Este arquivo já foi processado em %.',
      to_char(v_previous at time zone 'America/Recife', 'DD/MM/YYYY "às" HH24:MI')
      using errcode = 'unique_violation', hint = 'duplicate_file';
  end if;

  insert into uploads (file_name, file_hash, received_on, column_mapping, mapping_source, total_rows)
  values (
    u ->> 'file_name',
    u ->> 'file_hash',
    (u ->> 'received_on')::date,
    coalesce(u -> 'column_mapping', '{}'::jsonb),
    u ->> 'mapping_source',
    jsonb_array_length(p -> 'rows')
  )
  returning id into v_upload;

  for r in select value from jsonb_array_elements(p -> 'rows') loop
    insert into received_rows (
      upload_id, line_number, source_row_id, raw, product_code, description, branch_code,
      promo_price, start_date, end_date, requester, suggested_product_code,
      status, primary_reason, normalization_notes
    ) values (
      v_upload,
      (r ->> 'line_number')::int,
      r ->> 'source_row_id',
      coalesce(r -> 'raw', '{}'::jsonb),
      r ->> 'product_code',
      r ->> 'description',
      r ->> 'branch_code',
      (r ->> 'promo_price')::numeric(10,2),
      (r ->> 'start_date')::date,
      (r ->> 'end_date')::date,
      r ->> 'requester',
      r ->> 'suggested_product_code',
      r ->> 'status',
      r ->> 'primary_reason',
      coalesce(array(select jsonb_array_elements_text(r -> 'normalization_notes')), '{}')
    )
    returning id into v_row_id;

    insert into row_reasons (row_id, code, severity, priority, message, facts)
    select v_row_id, x.code, x.severity, x.priority, x.message, coalesce(x.facts, '{}'::jsonb)
    from jsonb_to_recordset(coalesce(r -> 'reasons', '[]'::jsonb))
      as x(code text, severity text, priority int, message text, facts jsonb);

    if r ->> 'status' = 'registered' then
      insert into registered_promotions (row_id, product_code, branch_code, promo_price, start_date, end_date, registered_by)
      values (
        v_row_id,
        r ->> 'product_code',
        r ->> 'branch_code',
        (r ->> 'promo_price')::numeric(10,2),
        (r ->> 'start_date')::date,
        (r ->> 'end_date')::date,
        'auto'
      );
    end if;
  end loop;

  select jsonb_build_object(
    'upload_id', v_upload,
    'received', count(*),
    'registered', count(*) filter (where status = 'registered'),
    'review', count(*) filter (where status = 'review'),
    'rejected', count(*) filter (where status = 'rejected')
  ) into v_counts
  from received_rows where upload_id = v_upload;

  -- Invariant: received = registered + review + rejected, and every registered row is in the ERP.
  if (v_counts ->> 'received')::int <> jsonb_array_length(p -> 'rows')
     or (v_counts ->> 'registered')::int <> (select count(*) from registered_promotions rp
                                             join received_rows rr on rr.id = rp.row_id
                                             where rr.upload_id = v_upload) then
    raise exception 'Totais inconsistentes no lote %; nada foi gravado.', v_upload;
  end if;

  return v_counts;
end;
$$;

revoke all on function ingest_upload(jsonb) from public, anon, authenticated;
grant execute on function ingest_upload(jsonb) to service_role;

-- Promotions already in the system (registered or pending review), used by validate.py
-- for already_registered / conflict_existing. Read-only, server side only.
create view v_existing_promotions
with (security_invoker = true) as
select rr.upload_id,
       coalesce(rr.source_row_id, rr.line_number::text) as row_label,
       rp.product_code, rp.branch_code, rp.promo_price, rp.start_date, rp.end_date,
       'registered'::text as state
from registered_promotions rp
join received_rows rr on rr.id = rp.row_id
union all
select rr.upload_id,
       coalesce(rr.source_row_id, rr.line_number::text),
       coalesce(rr.product_code, rr.suggested_product_code), rr.branch_code, rr.promo_price,
       rr.start_date, rr.end_date,
       'review'
from received_rows rr
where rr.status = 'review'
  and coalesce(rr.product_code, rr.suggested_product_code) is not null
  and rr.branch_code is not null and rr.promo_price is not null
  and rr.start_date is not null and rr.end_date is not null;

revoke all on v_existing_promotions from anon, authenticated;
