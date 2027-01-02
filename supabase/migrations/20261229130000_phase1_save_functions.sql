-- Phase 1, steps 4 and 5: each record keeps its own readings and vehicle.
-- One pair of save functions carries PR 4's ownership checks and the Phase 1 rules.
-- They ask for a confirmation (CONFIRM: error with JSON detail) before a new vehicle is created,
-- a device is moved, or only this record's vehicle is changed.
begin;

-- ---------------------------------------------------------------------------
-- Helpers (internal; not callable through the API)
-- ---------------------------------------------------------------------------

create or replace function public.phase1_bool(p jsonb, k text)
returns boolean language sql immutable set search_path to 'public' as $$
  select nullif(btrim(coalesce(p->>k, '')), '')::boolean
$$;

create or replace function public.phase1_int(p jsonb, k text)
returns integer language sql immutable set search_path to 'public' as $$
  select nullif(btrim(coalesce(p->>k, '')), '')::integer
$$;

-- Exact number first; then the same number in other capitals, as the form's "Existing vehicle found" hint does.
create or replace function public.phase1_find_vehicle(p_number text)
returns uuid language sql stable set search_path to 'public' as $$
  select v.id from public.vehicles v
  where lower(btrim(v.vehicle_number)) = lower(btrim(p_number))
  order by (v.vehicle_number = btrim(p_number)) desc, (btrim(v.vehicle_number) = btrim(p_number)) desc, v.created_at, v.id
  limit 1
$$;

create or replace function public.phase1_create_vehicle(p_number text)
returns uuid language plpgsql set search_path to 'public' as $$
declare
  v_id uuid;
begin
  insert into public.vehicles (vehicle_number, description) values (btrim(p_number), '')
  on conflict (vehicle_number) do nothing
  returning id into v_id;
  return coalesce(v_id, public.phase1_find_vehicle(p_number));
end;
$$;

-- Saves the readings of one record, and only of that record.
-- p_partial: skip a section that has no own row yet and holds nothing the user entered.
-- p_old_app: the previous app version sends No/0 for "nothing entered"; never let that fill an empty reading.
create or replace function public.phase1_save_readings(p jsonb, p_issue_id uuid, p_device_id uuid, p_partial boolean, p_old_app boolean)
returns void language plpgsql set search_path to 'public' as $$
declare
  v_ssd   public."SSD"         := coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD";
  v_mb    public."MOTHERBOARD" := coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD";
  v_sata  public.sata_cable    := coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable;
  v_imei  text := coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false');
  v_sim   text := coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false');
  v_dev   boolean := coalesce(public.phase1_bool(p, 'device_changed'), false);
  v_pmm   boolean := coalesce(public.phase1_bool(p, 'pmm_replaced'), false);
  v_entered boolean;
begin
  update public.device_status t set
    device_id = p_device_id,
    software_version = coalesce(p->>'software_version', ''),
    flespi_status = coalesce(p->>'flespi_status', ''),
    screen_status = coalesce(p->>'screen_status', ''),
    dotmatrix_status = coalesce(p->>'dotmatrix_status', ''),
    ssh_status = case when p_old_app and t.ssh_status is null and not coalesce(public.phase1_bool(p, 'ssh_status'), false) then null else public.phase1_bool(p, 'ssh_status') end,
    pmm_software = nullif(btrim(coalesce(p->>'pmm_software', '')), ''),
    description = coalesce(p->>'device_status_description', '')
  where t.issue_id = p_issue_id;
  if not found then
    v_entered := concat(p->>'software_version', p->>'flespi_status', p->>'screen_status', p->>'dotmatrix_status', p->>'ssh_status', p->>'pmm_software', p->>'device_status_description') ~ '\S';
    if v_entered or not p_partial then
      insert into public.device_status (issue_id, device_id, software_version, flespi_status, screen_status, dotmatrix_status, ssh_status, pmm_software, description)
      values (p_issue_id, p_device_id, coalesce(p->>'software_version', ''), coalesce(p->>'flespi_status', ''), coalesce(p->>'screen_status', ''), coalesce(p->>'dotmatrix_status', ''), public.phase1_bool(p, 'ssh_status'), nullif(btrim(coalesce(p->>'pmm_software', '')), ''), coalesce(p->>'device_status_description', ''));
    end if;
  end if;

  update public.hardware t set
    device_id = p_device_id,
    motherboard_type = coalesce(p->>'motherboard_type', ''),
    pmm_type = coalesce(p->>'pmm_type', ''),
    description = coalesce(p->>'hardware_description', '')
  where t.issue_id = p_issue_id;
  if not found then
    v_entered := concat(p->>'motherboard_type', p->>'pmm_type', p->>'hardware_description') ~ '\S';
    if v_entered or not p_partial then
      insert into public.hardware (issue_id, device_id, motherboard_type, pmm_type, description)
      values (p_issue_id, p_device_id, coalesce(p->>'motherboard_type', ''), coalesce(p->>'pmm_type', ''), coalesce(p->>'hardware_description', ''));
    end if;
  end if;

  update public.storage t set
    device_id = p_device_id,
    ssd_type = coalesce(p->>'ssd_type', ''),
    disk_health = case when p_old_app and t.disk_health is null and not coalesce(public.phase1_bool(p, 'disk_health'), false) then null else public.phase1_bool(p, 'disk_health') end,
    power_on_hours = case when p_old_app and t.power_on_hours is null then nullif(public.phase1_int(p, 'power_on_hours'), 0) else public.phase1_int(p, 'power_on_hours') end,
    power_cycles = case when p_old_app and t.power_cycles is null then nullif(public.phase1_int(p, 'power_cycles'), 0) else public.phase1_int(p, 'power_cycles') end,
    power_off = case when p_old_app and t.power_off is null then nullif(public.phase1_int(p, 'power_off'), 0) else public.phase1_int(p, 'power_off') end,
    lifetime = case when p_old_app and t.lifetime is null then nullif(public.phase1_int(p, 'lifetime'), 0) else public.phase1_int(p, 'lifetime') end,
    summary_ssd = coalesce(p->>'summary_ssd', ''),
    description = coalesce(p->>'storage_description', '')
  where t.issue_id = p_issue_id;
  if not found then
    v_entered := concat(p->>'ssd_type', p->>'disk_health', p->>'power_on_hours', p->>'power_cycles', p->>'power_off', p->>'lifetime', p->>'summary_ssd', p->>'storage_description') ~ '\S';
    if v_entered or not p_partial then
      insert into public.storage (issue_id, device_id, ssd_type, disk_health, power_on_hours, power_cycles, power_off, lifetime, summary_ssd, description)
      values (p_issue_id, p_device_id, coalesce(p->>'ssd_type', ''), public.phase1_bool(p, 'disk_health'), public.phase1_int(p, 'power_on_hours'), public.phase1_int(p, 'power_cycles'), public.phase1_int(p, 'power_off'), public.phase1_int(p, 'lifetime'), coalesce(p->>'summary_ssd', ''), coalesce(p->>'storage_description', ''));
    end if;
  end if;

  update public.replacements t set
    device_id = p_device_id, ssd = v_ssd, motherboard = v_mb, sata_cable = v_sata, imei_changed = v_imei, sim_changed = v_sim,
    device_changed = v_dev, pmm_replaced = v_pmm, description = coalesce(p->>'replacements_description', '')
  where t.issue_id = p_issue_id;
  if not found then
    -- "No" is this section's untouched default, so it does not count as something the user entered
    v_entered := v_ssd::text <> 'No' or v_mb::text <> 'No' or v_sata::text <> 'No' or v_imei <> 'false' or v_sim <> 'false' or v_dev or v_pmm
      or coalesce(p->>'replacements_description', '') ~ '\S';
    if v_entered or not p_partial then
      insert into public.replacements (issue_id, device_id, ssd, motherboard, sata_cable, imei_changed, sim_changed, device_changed, pmm_replaced, description)
      values (p_issue_id, p_device_id, v_ssd, v_mb, v_sata, v_imei, v_sim, v_dev, v_pmm, coalesce(p->>'replacements_description', ''));
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Add a maintenance record
-- ---------------------------------------------------------------------------
create or replace function public.create_maintenance_record(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
-- phase1:independent-readings
declare
  v_user_id uuid := auth.uid();
  v_number text := nullif(btrim(coalesce(p->>'vehicle_number', '')), '');
  v_imei text := nullif(btrim(coalesce(p->>'imei', '')), '');
  v_jordan boolean := coalesce(public.phase1_bool(p, 'jordan_reported'), false);
  v_vehicle_id uuid;
  v_device_id uuid;
  v_device_vehicle_id uuid;
  v_issue_id uuid;
  v_need jsonb := '[]'::jsonb;
  v_text text := '';
begin
  if v_user_id is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;
  if v_number is null then
    raise exception 'VALIDATION:Vehicle number is required' using errcode = 'P0001';
  end if;
  if v_imei is null then
    raise exception 'VALIDATION:Device IMEI is required' using errcode = 'P0001';
  end if;

  -- two people adding the same IMEI at once wait for each other
  perform pg_advisory_xact_lock(hashtextextended('device-imei:' || v_imei, 0));

  v_vehicle_id := public.phase1_find_vehicle(v_number);
  select d.id, d.vehicle_id into v_device_id, v_device_vehicle_id
  from public.device d where btrim(d.imei) = v_imei
  for update;

  if v_vehicle_id is null and not coalesce(public.phase1_bool(p, 'confirm_new_vehicle'), false) then
    v_need := v_need || jsonb_build_object('kind', 'new_vehicle', 'vehicle', v_number);
    v_text := v_text || format(' Vehicle %s is not in the system yet.', v_number);
  end if;
  if v_device_id is not null and v_device_vehicle_id is not null and v_device_vehicle_id is distinct from v_vehicle_id
     and nullif(p->>'confirm_move_from', '') is distinct from v_device_vehicle_id::text then
    v_need := v_need || jsonb_build_object('kind', 'move_device', 'from_vehicle_id', v_device_vehicle_id,
      'from_vehicle', (select vehicle_number from public.vehicles where id = v_device_vehicle_id), 'vehicle', v_number);
    v_text := v_text || format(' This device is on vehicle %s now. Saving would move it to %s.',
      (select vehicle_number from public.vehicles where id = v_device_vehicle_id), v_number);
  end if;
  if jsonb_array_length(v_need) > 0 then
    raise exception 'CONFIRM:Please confirm before saving.%', v_text using errcode = 'P0001', detail = v_need::text;
  end if;

  if v_vehicle_id is null then
    v_vehicle_id := public.phase1_create_vehicle(v_number);
  end if;
  update public.vehicles set description = coalesce(p->>'vehicle_description', '') where id = v_vehicle_id;

  if v_device_id is not null then
    perform public.record_device_vehicle_assignment(v_device_id, v_vehicle_id);
    update public.device
    set vehicle_id = v_vehicle_id,
        description = coalesce(p->>'device_description', ''),
        tickets = nullif(btrim(coalesce(p->>'device_tickets', '')), '')
    where id = v_device_id;
  else
    insert into public.device (vehicle_id, imei, description, tickets)
    values (v_vehicle_id, v_imei, coalesce(p->>'device_description', ''), nullif(btrim(coalesce(p->>'device_tickets', '')), ''))
    returning id into v_device_id;
  end if;
  perform public.record_device_vehicle_assignment(v_device_id, v_vehicle_id);

  insert into public.issues (
    device_id, vehicle_id, issue_type, motherboard_issue, pmm_issue, ssd_issue, other_issue, description,
    created_by, status,
    jordan_reported, jordan_reviewed_by, jordan_reported_at, jordan_report_note, jordan_report_url
  )
  values (
    v_device_id, v_vehicle_id,
    coalesce(p->>'issue_type', ''), coalesce(p->>'motherboard_issue', ''), coalesce(p->>'pmm_issue', ''),
    coalesce(p->>'ssd_issue', ''), coalesce(p->>'other_issue', ''), coalesce(p->>'issue_description', ''),
    v_user_id,
    coalesce(nullif(btrim(p->>'status'), ''), 'open')::public.issue_status,
    v_jordan,
    case when v_jordan then nullif(btrim(coalesce(p->>'jordan_reviewed_by', '')), '') end,
    case when v_jordan then now() end,
    case when v_jordan then nullif(btrim(coalesce(p->>'jordan_report_note', '')), '') end,
    case when v_jordan then nullif(btrim(coalesce(p->>'jordan_report_url', '')), '') end
  )
  returning id into v_issue_id;

  perform set_config('app.saving_issue', v_issue_id::text, true);
  perform public.phase1_save_readings(p, v_issue_id, v_device_id, false, false);
  perform set_config('app.saving_issue', '', true);

  return jsonb_build_object(
    'device_id', v_device_id,
    'issues', (
      select coalesce(jsonb_agg(row_to_json(i)::jsonb order by i.created_at desc), '[]'::jsonb)
      from public.issues i where i.device_id = v_device_id
    )
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- Edit a maintenance record
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Guard 1: readings and a record's vehicle change only while that record is being saved
-- ---------------------------------------------------------------------------
create or replace function public.phase1_guard_reading()
returns trigger language plpgsql set search_path to 'public' as $$
declare
  v_saving uuid := nullif(current_setting('app.saving_issue', true), '')::uuid;
begin
  if new.issue_id is null or v_saving is distinct from new.issue_id
     or (tg_op = 'UPDATE' and old.issue_id is distinct from new.issue_id)
     or not exists (select 1 from public.issues i where i.id = new.issue_id and i.device_id = new.device_id) then
    raise exception 'PROTECTED:Readings belong to one maintenance record and can only be saved with it' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.phase1_guard_issue_vehicle()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if (new.vehicle_id is distinct from old.vehicle_id or new.device_id is distinct from old.device_id)
     and nullif(current_setting('app.saving_issue', true), '')::uuid is distinct from old.id then
    raise exception 'PROTECTED:The vehicle and device of a record can only be changed by editing that record' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['device_status', 'hardware', 'storage', 'replacements'] loop
    execute format('drop trigger if exists phase1_guard on public.%I', t);
    execute format('create trigger phase1_guard before insert or update on public.%I for each row execute function public.phase1_guard_reading()', t);
  end loop;
end
$$;
drop trigger if exists phase1_guard on public.issues;
create trigger phase1_guard before update of vehicle_id, device_id on public.issues
  for each row execute function public.phase1_guard_issue_vehicle();

revoke all on function public.phase1_bool(jsonb, text), public.phase1_int(jsonb, text), public.phase1_find_vehicle(text),
  public.phase1_create_vehicle(text), public.phase1_save_readings(jsonb, uuid, uuid, boolean, boolean),
  public.phase1_guard_reading(), public.phase1_guard_issue_vehicle() from public, anon, authenticated;
revoke all on function public.create_maintenance_record(jsonb), public.update_maintenance_record(jsonb) from public, anon;
grant execute on function public.create_maintenance_record(jsonb), public.update_maintenance_record(jsonb) to authenticated;

commit;
notify pgrst, 'reload schema';
