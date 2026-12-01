-- 003_decisions.sql: a person approves or rejects a review row (SPEC §4, D4). One transaction each.

create function approve_row(p_row_id bigint, p_note text default null) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  rr       received_rows%rowtype;
  v_code   text;
  v_other  text;
begin
  select * into rr from received_rows where id = p_row_id for update;
  if not found then
    raise exception 'Linha % não encontrada.', p_row_id using errcode = 'no_data_found';
  end if;
  if rr.status <> 'review' then
    raise exception 'Só linhas em revisão podem ser aprovadas (status atual: %).', rr.status
      using errcode = 'invalid_parameter_value';
  end if;

  v_code := coalesce(rr.product_code, rr.suggested_product_code);
  if v_code is null or rr.branch_code is null or rr.promo_price is null
     or rr.start_date is null or rr.end_date is null then
    raise exception 'Linha sem dados suficientes para cadastrar.' using errcode = 'invalid_parameter_value';
  end if;

  begin
    insert into registered_promotions (row_id, product_code, branch_code, promo_price, start_date, end_date, registered_by)
    values (rr.id, v_code, rr.branch_code, rr.promo_price, rr.start_date, rr.end_date, 'approved');
  exception when exclusion_violation then
    select coalesce(o.source_row_id, o.line_number::text) || ', lote ' || o.upload_id
      into v_other
    from registered_promotions rp
    join received_rows o on o.id = rp.row_id
    where rp.product_code = v_code and rp.branch_code = rr.branch_code
      and daterange(rp.start_date, rp.end_date, '[]') && daterange(rr.start_date, rr.end_date, '[]')
    limit 1;
    raise exception 'Conflita com promoção já cadastrada (linha %).', coalesce(v_other, '?')
      using errcode = 'exclusion_violation', hint = 'conflict';
  end;

  update received_rows
     set status = 'registered', decided_by = 'human', decision_note = nullif(trim(p_note), ''),
         decided_at = now()
   where id = rr.id;

  return jsonb_build_object('row_id', rr.id, 'status', 'registered');
end;
$$;

create function reject_row(p_row_id bigint, p_note text) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_status text;
begin
  if p_note is null or trim(p_note) = '' then
    raise exception 'Informe o motivo da rejeição.' using errcode = 'invalid_parameter_value';
  end if;
  select status into v_status from received_rows where id = p_row_id for update;
  if not found then
    raise exception 'Linha % não encontrada.', p_row_id using errcode = 'no_data_found';
  end if;
  if v_status <> 'review' then
    raise exception 'Só linhas em revisão podem ser rejeitadas (status atual: %).', v_status
      using errcode = 'invalid_parameter_value';
  end if;

  update received_rows
     set status = 'rejected', decided_by = 'human', decision_note = trim(p_note), decided_at = now()
   where id = p_row_id;

  return jsonb_build_object('row_id', p_row_id, 'status', 'rejected');
end;
$$;

revoke all on function approve_row(bigint, text), reject_row(bigint, text) from public, anon, authenticated;
grant execute on function approve_row(bigint, text), reject_row(bigint, text) to service_role;
