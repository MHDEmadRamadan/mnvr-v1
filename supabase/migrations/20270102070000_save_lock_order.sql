-- An edit and a new record for the same device at the same moment could deadlock, so one of the two saves failed.
-- The edit now takes its locks in the same order as a new record. Nothing else in the function changes, and no data changes.
-- Rollback: supabase/rollbacks/20270102070000_save_lock_order.rollback.sql
create or replace function public.update_maintenance_record(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
-- phase1:independent-readings
declare
  v_user_id uuid := auth.uid();
  v_issue_id uuid := nullif(p->>'issue_id', '')::uuid;
  v_number text := nullif(btrim(coalesce(p->>'vehicle_number', '')), '');
  v_imei text := nullif(btrim(coalesce(p->>'imei', '')), '');
  v_jordan boolean := coalesce(public.phase1_bool(p, 'jordan_reported'), false);
  v_old_app boolean := not coalesce(public.phase1_bool(p, 'records_missing_readings'), false);
  r public.issues%rowtype;
  v_dev public.device%rowtype;      -- device this record is on now
  v_target public.device%rowtype;   -- device with the IMEI in the form
  v_record_vehicle_id uuid;
  v_vehicle_id uuid;
  v_vehicle_changed boolean;
  v_is_newest boolean;
  v_move boolean := false;
  v_new_status public.issue_status;
  v_need jsonb := '[]'::jsonb;
  v_text text := '';
  v_from text;
begin
  if v_user_id is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;

  -- Same order as create_maintenance_record: IMEI, device, then record. The other way round, a new record and an
  -- edit for the same device at the same moment could block each other, and one of them failed.
  perform pg_advisory_xact_lock(hashtextextended('device-imei:' || v_imei, 0));
  perform 1 from public.device d
    where d.id = (select i.device_id from public.issues i where i.id = v_issue_id) or btrim(d.imei) = v_imei
    order by d.id for update;
  select * into r from public.issues i where i.id = v_issue_id for update;
  if not found then
    raise exception 'NOT_FOUND:Maintenance record not found' using errcode = 'P0001';
  end if;
  if r.deleted_at is not null then
    raise exception 'FORBIDDEN:Records in the recycle bin cannot be edited' using errcode = 'P0001';
  end if;
  if not public.is_admin() then
    if r.created_by is null then
      raise exception 'FORBIDDEN:Only an Admin can edit this record, because its creator was not recorded.' using errcode = 'P0001';
    elsif r.created_by is distinct from v_user_id then
      raise exception 'FORBIDDEN:You can only edit maintenance records you created' using errcode = 'P0001';
    end if;
  end if;

  if v_number is null then
    raise exception 'VALIDATION:Vehicle number is required' using errcode = 'P0001';
  end if;
  if v_imei is null then
    raise exception 'VALIDATION:Device IMEI is required' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('device-imei:' || v_imei, 0));
  perform 1 from public.device d where d.id = r.device_id or btrim(d.imei) = v_imei order by d.id for update;
  select * into v_dev from public.device d where d.id = r.device_id;
  select * into v_target from public.device d where btrim(d.imei) = v_imei;
  v_record_vehicle_id := coalesce(r.vehicle_id, v_dev.vehicle_id);

  -- Everything the form refers to must belong to this record.
  if nullif(p->>'device_id', '')::uuid is distinct from r.device_id then
    raise exception 'VALIDATION:device_id does not belong to this record' using errcode = 'P0001';
  end if;
  if nullif(p->>'vehicle_id', '') is not null
     and (p->>'vehicle_id')::uuid is distinct from v_record_vehicle_id
     and (p->>'vehicle_id')::uuid is distinct from v_dev.vehicle_id
     and not exists (select 1 from public.device_vehicle_history h where h.device_id = r.device_id and h.vehicle_id = (p->>'vehicle_id')::uuid) then
    raise exception 'VALIDATION:vehicle_id does not belong to this record' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from (values
      (nullif(p->>'device_status_id', '')::uuid, (select t.id from public.device_status t where t.issue_id = r.id)),
      (nullif(p->>'hardware_id', '')::uuid,      (select t.id from public.hardware t where t.issue_id = r.id)),
      (nullif(p->>'storage_id', '')::uuid,       (select t.id from public.storage t where t.issue_id = r.id)),
      (nullif(p->>'replacements_id', '')::uuid,  (select t.id from public.replacements t where t.issue_id = r.id))
    ) x(sent, own)
    where x.sent is not null and x.sent is distinct from x.own
  ) then
    raise exception 'VALIDATION:The readings shown do not belong to this record, so nothing was saved. Reload the page and try again.' using errcode = 'P0001';
  end if;

  -- Vehicle rules -----------------------------------------------------------
  v_vehicle_id := public.phase1_find_vehicle(v_number);
  v_vehicle_changed := v_vehicle_id is null or v_vehicle_id is distinct from v_record_vehicle_id;

  if v_vehicle_id is null and not coalesce(public.phase1_bool(p, 'confirm_new_vehicle'), false) then
    v_need := v_need || jsonb_build_object('kind', 'new_vehicle', 'vehicle', v_number);
    v_text := v_text || format(' Vehicle %s is not in the system yet.', v_number);
  end if;

  if v_target.id is not distinct from r.device_id then
    if v_vehicle_changed then
      v_is_newest := not exists (
        select 1 from public.issues o
        where o.device_id = r.device_id and o.id <> r.id and o.deleted_at is null
          and (o.created_at, o.id) > (r.created_at, r.id)
      );
      v_move := v_is_newest and v_dev.vehicle_id is distinct from v_vehicle_id;
    end if;
  end if;

  if v_move and v_dev.vehicle_id is not null then
    if nullif(p->>'confirm_move_from', '') is distinct from v_dev.vehicle_id::text then
      select vehicle_number into v_from from public.vehicles where id = v_dev.vehicle_id;
      v_need := v_need || jsonb_build_object('kind', 'move_device', 'from_vehicle_id', v_dev.vehicle_id, 'from_vehicle', v_from, 'vehicle', v_number);
      v_text := v_text || format(' This device is on vehicle %s now. Saving would move it to %s.', v_from, v_number);
    end if;
  elsif not v_move and (
      v_vehicle_changed
      or (v_target.id is not null and v_target.id is distinct from r.device_id and v_target.vehicle_id is distinct from v_vehicle_id)
    ) and not coalesce(public.phase1_bool(p, 'confirm_record_only'), false) then
    v_need := v_need || jsonb_build_object('kind', 'record_only', 'vehicle', v_number,
      'from_vehicle', (select vehicle_number from public.vehicles where id = v_record_vehicle_id));
    v_text := v_text || ' Only this record will change. No device will move to another vehicle.';
  end if;

  if jsonb_array_length(v_need) > 0 then
    raise exception 'CONFIRM:Please confirm before saving.%', v_text using errcode = 'P0001', detail = v_need::text;
  end if;

  -- Save --------------------------------------------------------------------
  if v_vehicle_id is null then
    v_vehicle_id := public.phase1_create_vehicle(v_number);
  end if;
  update public.vehicles set description = coalesce(p->>'vehicle_description', '') where id = v_vehicle_id;

  if v_target.id is null then
    insert into public.device (vehicle_id, imei, description, tickets)
    values (v_vehicle_id, v_imei, coalesce(p->>'device_description', ''), nullif(btrim(coalesce(p->>'device_tickets', '')), ''))
    returning * into v_target;
    perform public.record_device_vehicle_assignment(v_target.id, v_vehicle_id);
  else
    if v_move then
      perform public.record_device_vehicle_assignment(v_target.id, v_vehicle_id);
    end if;
    update public.device
    set vehicle_id = case when v_move then v_vehicle_id else vehicle_id end,
        description = coalesce(p->>'device_description', ''),
        tickets = nullif(btrim(coalesce(p->>'device_tickets', '')), '')
    where id = v_target.id;
    if v_move then
      perform public.record_device_vehicle_assignment(v_target.id, v_vehicle_id);
    end if;
  end if;

  v_new_status := coalesce(nullif(btrim(coalesce(p->>'status', '')), ''), r.status::text, 'open')::public.issue_status;

  perform set_config('app.saving_issue', r.id::text, true);
  update public.issues
  set
    device_id = v_target.id,
    vehicle_id = v_vehicle_id,
    issue_type = coalesce(p->>'issue_type', ''),
    motherboard_issue = coalesce(p->>'motherboard_issue', ''),
    pmm_issue = coalesce(p->>'pmm_issue', ''),
    ssd_issue = coalesce(p->>'ssd_issue', ''),
    other_issue = coalesce(p->>'other_issue', ''),
    description = coalesce(p->>'issue_description', ''),
    status = v_new_status,
    resolved_by = case when v_new_status = 'resolved' and r.status is distinct from 'resolved' then v_user_id else resolved_by end,
    resolved_at = case when v_new_status = 'resolved' and r.status is distinct from 'resolved' then now() else resolved_at end,
    jordan_reported = v_jordan,
    jordan_reviewed_by = case when v_jordan then nullif(btrim(coalesce(p->>'jordan_reviewed_by', '')), '') end,
    jordan_reported_at = case when v_jordan then coalesce(jordan_reported_at, now()) end,
    jordan_report_note = case when v_jordan then nullif(btrim(coalesce(p->>'jordan_report_note', '')), '') end,
    jordan_report_url = case when v_jordan then nullif(btrim(coalesce(p->>'jordan_report_url', '')), '') end
  where id = r.id;

  -- The previous app version shows shared readings as if they were this visit's; the check above already refused those.
  perform public.phase1_save_readings(p, r.id, v_target.id, true, v_old_app);
  perform set_config('app.saving_issue', '', true);

  return jsonb_build_object(
    'device_id', v_target.id,
    'issues', (
      select coalesce(jsonb_agg(row_to_json(i)::jsonb order by i.created_at desc), '[]'::jsonb)
      from public.issues i where i.device_id = v_target.id
    )
  );
end;
$function$;
