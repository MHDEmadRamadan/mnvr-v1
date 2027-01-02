-- Visit-centric maintenance database, stage VC-6: fixes from the 2 January 2027 code review (additive).
-- No table, column or stored value changes. Functions keep their names, arguments and rights.
--
--   * Visits in the recycle bin, and everything recorded with them, are readable by an active Admin only.
--   * update_visit: refuses a save based on an outdated copy (optional key loaded_updated_at); a clear message when
--     a removed issue is referred to by a later visit; the technician's Monitoring edit ends when the 30 days end (BR-226, BR-228).
--   * create_visit: optional key visit_id, so a repeated attempt returns the visit already saved instead of a second one.
--   * Device Profile: rebuilt after an edit or a delete, so cleared and deleted values do not stay; a replaced
--     motherboard or PMM no longer shows the old part's details; no V3 storage configuration on other platforms.
--
-- Rollback: supabase/rollbacks/20270102100000_vc6_visit_safeguards.rollback.sql

begin;

-- A row of a visit is readable exactly when its visit is.
alter policy visits_select_active on public.visits using (public.is_active_user() and (deleted_at is null or public.is_admin()));
alter policy visit_snapshots_select_active on public.visit_snapshots using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy visit_storage_readings_select_active on public.visit_storage_readings using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy visit_component_issues_select_active on public.visit_component_issues using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy visit_actions_select_active on public.visit_actions using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy visit_repaired_components_select_active on public.visit_repaired_components using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy visit_replacements_select_active on public.visit_replacements using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy jordan_reports_select_active on public.jordan_reports using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy jordan_report_updates_select_active on public.jordan_report_updates using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));
alter policy visit_status_events_select_active on public.visit_status_events using (public.is_active_user() and exists (select 1 from public.visits v where v.id = visit_id));

create or replace function public.vc_apply_device_profile(p_visit_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_device uuid;
  s   public.visit_snapshots;
  os  public.visit_storage_readings;
  rec public.visit_storage_readings;
  v_has_mb boolean; v_has_pmm boolean;
  v_fw text; v_platform text; v_mb_model text; v_mb_serial text; v_pmm_serial text; v_sim text;
begin
  select v.device_id into v_device from public.visits v where v.id = p_visit_id;
  select * into s from public.visit_snapshots where visit_id = p_visit_id;
  select * into os from public.visit_storage_readings where visit_id = p_visit_id and drive_role = 'os';
  select * into rec from public.visit_storage_readings where visit_id = p_visit_id and drive_role = 'recording';
  select a.firmware_after into v_fw from public.visit_actions a join public.action_types t on t.id = a.action_type_id
    where a.visit_id = p_visit_id and t.code = 'pmm_firmware_updated';
  select a.conversion_to into v_platform from public.visit_actions a join public.action_types t on t.id = a.action_type_id
    where a.visit_id = p_visit_id and t.code = 'platform_conversion';
  -- A replaced part: only the new part's details count. What was not recorded about it stays unknown.
  select x.new_part_model, x.new_serial into v_mb_model, v_mb_serial
    from public.visit_replacements x join public.components c on c.id = x.component_id
    where x.visit_id = p_visit_id and c.code = 'motherboard';
  v_has_mb := found;
  select x.new_serial into v_pmm_serial
    from public.visit_replacements x join public.components c on c.id = x.component_id
    where x.visit_id = p_visit_id and c.code = 'pmm';
  v_has_pmm := found;
  select x.new_sim_number into v_sim
    from public.visit_replacements x join public.components c on c.id = x.component_id
    where x.visit_id = p_visit_id and c.code = 'sim_modem';

  insert into public.device_profiles as dp (device_id, source_visit_id, platform, v3_storage_config,
    software_version, motherboard_model, motherboard_serial, pmm_hw_revision, pmm_serial, pmm_firmware,
    sim_number, os_drive_type, os_drive_model, os_drive_serial, recording_drive_type, recording_drive_model,
    recording_drive_serial, updated_at)
  values (v_device, p_visit_id, coalesce(v_platform, s.platform),
    case when coalesce(v_platform, s.platform) = 'V3' then s.v3_storage_config end, s.software_version,
    case when v_has_mb then v_mb_model else s.motherboard_model end,
    case when v_has_mb then v_mb_serial else s.motherboard_serial end,
    case when v_has_pmm then null else s.pmm_hw_revision end,
    case when v_has_pmm then v_pmm_serial else s.pmm_serial end, v_fw, coalesce(v_sim, s.sim_number),
    os.drive_type, os.model, os.serial_number, rec.drive_type, rec.model, rec.serial_number, now())
  on conflict (device_id) do update set
    source_visit_id        = excluded.source_visit_id,
    platform               = coalesce(excluded.platform, dp.platform),
    v3_storage_config      = case when coalesce(excluded.platform, dp.platform) = 'V3'
                                  then coalesce(excluded.v3_storage_config, s.v3_storage_config, dp.v3_storage_config) end,
    software_version       = coalesce(excluded.software_version, dp.software_version),
    motherboard_model      = case when v_has_mb then excluded.motherboard_model else coalesce(excluded.motherboard_model, dp.motherboard_model) end,
    motherboard_serial     = case when v_has_mb then excluded.motherboard_serial else coalesce(excluded.motherboard_serial, dp.motherboard_serial) end,
    pmm_hw_revision        = case when v_has_pmm then excluded.pmm_hw_revision else coalesce(excluded.pmm_hw_revision, dp.pmm_hw_revision) end,
    pmm_serial             = case when v_has_pmm then excluded.pmm_serial else coalesce(excluded.pmm_serial, dp.pmm_serial) end,
    pmm_firmware           = case when v_has_pmm then excluded.pmm_firmware else coalesce(excluded.pmm_firmware, dp.pmm_firmware) end,
    sim_number             = coalesce(excluded.sim_number, dp.sim_number),
    os_drive_type          = coalesce(excluded.os_drive_type, dp.os_drive_type),
    os_drive_model         = coalesce(excluded.os_drive_model, dp.os_drive_model),
    os_drive_serial        = coalesce(excluded.os_drive_serial, dp.os_drive_serial),
    recording_drive_type   = coalesce(excluded.recording_drive_type, dp.recording_drive_type),
    recording_drive_model  = coalesce(excluded.recording_drive_model, dp.recording_drive_model),
    recording_drive_serial = coalesce(excluded.recording_drive_serial, dp.recording_drive_serial),
    updated_at             = now();
end $$;

create or replace function public.vc_sync_device_profile(p_visit_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare v_device uuid; v_latest uuid;
begin
  select v.device_id into v_device from public.visits v where v.id = p_visit_id;
  -- Saves for one device wait for each other, so the newest visit is never missed.
  perform 1 from public.mnvr_devices where id = v_device for no key update;
  select v.id into v_latest from public.visits v
  where v.device_id = v_device and v.deleted_at is null
  order by v.first_saved_at desc, v.id desc limit 1;
  if v_latest is distinct from p_visit_id then
    return false;
  end if;
  perform public.vc_apply_device_profile(p_visit_id);
  return true;
end $$;

create or replace function public.vc_rebuild_device_profile(p_device_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare r record;
begin
  -- Saves for one device wait for each other, so the newest visit is never missed.
  perform 1 from public.mnvr_devices where id = p_device_id for no key update;
  delete from public.device_profiles where device_id = p_device_id;
  for r in select v.id from public.visits v where v.device_id = p_device_id and v.deleted_at is null
           order by v.first_saved_at, v.id loop
    perform public.vc_apply_device_profile(r.id);
  end loop;
end $$;

create or replace function public.soft_delete_visits(p_visit_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid; v_is_admin boolean; v_now timestamptz := now();
  r record; n integer := 0; v_devices uuid[] := array[]::uuid[];
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();
  if not v_is_admin then
    raise exception 'FORBIDDEN:Only an Admin can delete visits' using errcode = '42501';            -- BR-94 item 4
  end if;
  if p_visit_ids is null or cardinality(p_visit_ids) = 0 then
    raise exception 'VALIDATION:No visits selected' using errcode = 'P0001';
  end if;
  for r in select v.id, v.device_id from public.visits v
           where v.id = any (p_visit_ids) and v.deleted_at is null order by v.id for update loop
    update public.visits set deleted_at = v_now, deleted_by = v_uid where id = r.id;
    v_devices := v_devices || r.device_id;
    n := n + 1;
  end loop;
  if n <> (select count(distinct x) from unnest(p_visit_ids) x) then
    raise exception 'VALIDATION:Some visits were not found or are already in the recycle bin' using errcode = 'P0001';
  end if;
  -- The profile follows the visits that are not deleted (decision B), including what older visits supplied.
  for r in select distinct d from unnest(v_devices) d order by d loop
    perform public.vc_rebuild_device_profile(r.d);
  end loop;
  return n;
end $$;

create or replace function public.restore_visits(p_visit_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid; v_is_admin boolean; v_now timestamptz := now();
  r public.visits; n integer := 0; n_closed integer := 0; v_devices uuid[] := array[]::uuid[];
  d uuid;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();
  if not v_is_admin then
    raise exception 'FORBIDDEN:Only an Admin can restore visits' using errcode = '42501';            -- BR-246
  end if;
  if p_visit_ids is null or cardinality(p_visit_ids) = 0 then
    raise exception 'VALIDATION:No visits selected' using errcode = 'P0001';
  end if;
  for r in select * from public.visits v where v.id = any (p_visit_ids) and v.deleted_at is not null
           order by v.id for update loop
    if r.deleted_at <= v_now - interval '30 days' then
      raise exception 'VALIDATION:Visit % has passed its 30 days in the recycle bin', r.id using errcode = 'P0001';
    end if;
    update public.visits set deleted_at = null, deleted_by = null where id = r.id;
    if not r.is_jordan and r.status = 'resolved' and r.edit_window_ends_at <= v_now then
      update public.visits set status = 'closed', closed_at = r.edit_window_ends_at, closure_type = 'auto_edit_window' where id = r.id;
      insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, actor_id, occurred_at)
      values (r.id, 'resolved', 'closed', 'restore_expired', v_uid, v_now);
      n_closed := n_closed + 1;
    elsif r.is_jordan and r.status = 'monitoring' and r.monitoring_ends_at <= v_now then
      update public.visits set status = 'closed', closed_at = r.monitoring_ends_at, closure_type = 'auto_monitoring' where id = r.id;
      insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, actor_id, occurred_at)
      values (r.id, 'monitoring', 'closed', 'restore_expired', v_uid, v_now);
      n_closed := n_closed + 1;
    end if;
    v_devices := v_devices || r.device_id;
    n := n + 1;
  end loop;
  if n <> (select count(distinct x) from unnest(p_visit_ids) x) then
    raise exception 'VALIDATION:Some visits were not found or are not in the recycle bin' using errcode = 'P0001';
  end if;
  foreach d in array (select array_agg(distinct x order by x) from unnest(v_devices) x) loop
    perform public.vc_rebuild_device_profile(d);
  end loop;
  return jsonb_build_object('restored', n, 'closed_on_restore', n_closed);
end $$;

create or replace function public.create_visit(p_payload jsonb, p_confirm_new_device boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid;
  v_is_admin  boolean;
  v_imei      text;
  v_device    uuid;
  v_created   boolean := false;
  v_is_jordan boolean;
  v_is_test   boolean;
  v_now       timestamptz := clock_timestamp();   -- exact Save time; also orders two Saves in one transaction
  v_visit     public.visits;
  v_id        uuid;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();

  if p_payload is null then
    raise exception 'VALIDATION:Visit details are required' using errcode = 'P0001';
  end if;
  perform public.vc_assert_keys(p_payload, array['imei', 'is_jordan', 'vehicle_number', 'customer_id',
    'visit_kind', 'location_id', 'location_other', 'rma_removed_from_vehicle', 'imr_number',
    'device_condition_id', 'general_note', 'pending_actions', 'is_test_data', 'visit_id',
    'snapshot', 'storage', 'issues', 'actions', 'repaired_components', 'replacements', 'jordan'], 'visit');

  v_imei := btrim(coalesce(p_payload ->> 'imei', ''));
  if v_imei = '' then
    raise exception 'VALIDATION:Device IMEI is required' using errcode = 'P0001';     -- BR-117, BR-244
  end if;
  if jsonb_typeof(p_payload -> 'is_jordan') is distinct from 'boolean' then
    raise exception 'VALIDATION:Jordan Team informed must be answered (true or false)' using errcode = 'P0001';
  end if;
  -- The form sends one id for all its attempts. A repeat after a lost answer returns the visit already saved.
  v_id := coalesce(nullif(p_payload ->> 'visit_id', '')::uuid, gen_random_uuid());
  perform pg_advisory_xact_lock(hashtextextended('visit:' || v_id, 0));
  select * into v_visit from public.visits where id = v_id;
  if found then
    if v_visit.technician_id <> v_uid or v_visit.deleted_at is not null then
      raise exception 'FORBIDDEN:This visit already exists' using errcode = '42501';
    end if;
    return jsonb_build_object(
      'visit_id', v_visit.id, 'device_id', v_visit.device_id, 'device_created', false, 'already_saved', true,
      'status', v_visit.status, 'first_saved_at', v_visit.first_saved_at,
      'edit_window_ends_at', v_visit.edit_window_ends_at, 'monitoring_ends_at', v_visit.monitoring_ends_at);
  end if;
  v_is_jordan := (p_payload ->> 'is_jordan')::boolean;

  v_is_test := coalesce((p_payload ->> 'is_test_data')::boolean, false);
  if v_is_test and not v_is_admin then
    raise exception 'FORBIDDEN:Only an Admin can create test data' using errcode = '42501';
  end if;

  -- Decision F: an unknown IMEI needs an explicit "Create New Device".
  select d.id into v_device from public.mnvr_devices d where lower(btrim(d.imei)) = lower(v_imei);
  if v_device is null then
    if not coalesce(p_confirm_new_device, false) then
      raise exception 'UNKNOWN_IMEI:No device with IMEI %. Confirm "Create New Device" to add it.', v_imei
        using errcode = 'P0001';
    end if;
    insert into public.mnvr_devices (imei, is_test_data, created_by)
    values (v_imei, v_is_test, v_uid)
    on conflict ((lower(btrim(imei)))) do nothing
    returning id into v_device;
    v_created := v_device is not null;
    if v_device is null then   -- created by a concurrent Save: use it, never a duplicate
      select d.id into v_device from public.mnvr_devices d where lower(btrim(d.imei)) = lower(v_imei);
    end if;
  end if;

  insert into public.visits (id, device_id, vehicle_id, customer_id, visit_kind, location_id, location_other,
    rma_removed_from_vehicle, technician_id, imr_number, device_condition_id, general_note, pending_actions,
    is_jordan, status, first_saved_at, edit_window_ends_at, monitoring_started_at, monitoring_ends_at,
    resolved_at, resolved_by, is_test_data)
  select v_id, v_device,
         public.vc_vehicle_id(p_payload ->> 'vehicle_number', v_uid, v_is_test),
         x.customer_id, x.visit_kind, x.location_id, x.location_other, x.rma_removed_from_vehicle,
         v_uid, x.imr_number, x.device_condition_id, x.general_note, x.pending_actions,
         v_is_jordan,
         case when v_is_jordan then 'monitoring' else 'resolved' end,
         v_now,
         case when v_is_jordan then null else v_now + interval '24 hours' end,
         case when v_is_jordan then v_now end,
         case when v_is_jordan then v_now + interval '30 days' end,
         case when v_is_jordan then null else v_now end,
         case when v_is_jordan then null else v_uid end,
         v_is_test
  from jsonb_populate_record(null::public.visits,
         p_payload - 'imei' - 'is_jordan' - 'vehicle_number' - 'is_test_data' - 'visit_id'
                   - 'snapshot' - 'storage' - 'issues' - 'actions' - 'repaired_components' - 'replacements' - 'jordan') x
  returning * into v_visit;

  -- Every visit has its own snapshot row, even when nothing was recorded (decision A).
  perform public.vc_write_visit_sections(v_visit.id, v_device,
    jsonb_build_object('snapshot', coalesce(p_payload -> 'snapshot', '{}'::jsonb)) || (p_payload - 'snapshot'));
  if v_is_jordan and not (p_payload ? 'jordan') then
    insert into public.jordan_reports (visit_id) values (v_visit.id);                 -- BR-225
  end if;

  insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, actor_id, occurred_at)
  values (v_visit.id, null, v_visit.status, 'first_save', v_uid, v_now);

  perform public.vc_sync_device_profile(v_visit.id);

  return jsonb_build_object(
    'visit_id', v_visit.id, 'device_id', v_device, 'device_created', v_created,
    'status', v_visit.status, 'first_saved_at', v_visit.first_saved_at,
    'edit_window_ends_at', v_visit.edit_window_ends_at, 'monitoring_ends_at', v_visit.monitoring_ends_at);
end $$;

create or replace function public.update_visit(p_visit_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid;
  v_is_admin boolean;
  v          public.visits;
  v_ex       public.edit_exceptions;
  v_via      text;
  v_synced   boolean;
  v_what     text;
  x          public.visits;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();

  if p_payload is null then
    raise exception 'VALIDATION:Visit details are required' using errcode = 'P0001';
  end if;
  perform public.vc_assert_keys(p_payload, array['imei', 'is_jordan', 'vehicle_number', 'customer_id',
    'visit_kind', 'location_id', 'location_other', 'rma_removed_from_vehicle', 'imr_number',
    'device_condition_id', 'general_note', 'pending_actions', 'loaded_updated_at',
    'snapshot', 'storage', 'issues', 'actions', 'repaired_components', 'replacements', 'jordan'], 'visit');

  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'NOT_FOUND:Visit not found' using errcode = 'P0001';
  end if;
  if v.deleted_at is not null then
    raise exception 'FORBIDDEN:A visit in the recycle bin cannot be edited' using errcode = '42501';
  end if;

  -- Who may edit (decisions C and D; BR-208, BR-228, BR-235, BR-240, BR-242)
  if v_is_admin then
    v_via := 'admin';
  elsif v.technician_id <> v_uid then
    raise exception 'FORBIDDEN:Only the visit''s own technician or an Admin can edit it' using errcode = '42501';
  elsif not v.is_jordan and v.status = 'resolved' and now() < v.edit_window_ends_at then
    v_via := 'edit_window';
  elsif v.is_jordan and v.status = 'monitoring' and now() < v.monitoring_ends_at then
    v_via := 'monitoring';
  else
    select * into v_ex from public.edit_exceptions e
    where e.visit_id = v.id and e.technician_id = v_uid and e.revoked_at is null and now() < e.expires_at
    order by e.expires_at desc limit 1
    for update;
    if not found then
      raise exception 'FORBIDDEN:The editing period has ended. An Admin can grant a 24-hour exception.' using errcode = '42501';
    end if;
    v_via := 'exception';
    if v_ex.first_used_at is null then
      update public.edit_exceptions set first_used_at = now() where id = v_ex.id;
    end if;
  end if;

  -- The form sends every section in full, so a copy loaded before someone else's save would undo that save.
  if nullif(p_payload ->> 'loaded_updated_at', '')::timestamptz is distinct from v.updated_at
     and nullif(p_payload ->> 'loaded_updated_at', '') is not null then
    raise exception 'VALIDATION:This visit changed after you opened it, so nothing was saved. Reload the page and make your change again.' using errcode = 'P0001';
  end if;

  -- Fixed after the first Save (BR-241, K-8; decision B/F: the device is the visit's identity)
  if p_payload ? 'is_jordan' and (p_payload -> 'is_jordan') is distinct from to_jsonb(v.is_jordan) then
    raise exception 'FORBIDDEN:Jordan Team informed cannot change after the first Save' using errcode = '42501';
  end if;
  if p_payload ? 'imei' and lower(btrim(coalesce(p_payload ->> 'imei', '')))
       is distinct from (select lower(btrim(d.imei)) from public.mnvr_devices d where d.id = v.device_id) then
    raise exception 'FORBIDDEN:The device of a saved visit cannot change' using errcode = '42501';
  end if;

  -- Scalar fields that were sent; everything else stays as it is.
  x := jsonb_populate_record(v, p_payload - 'imei' - 'is_jordan' - 'vehicle_number' - 'loaded_updated_at'
         - 'snapshot' - 'storage' - 'issues' - 'actions' - 'repaired_components' - 'replacements' - 'jordan');
  update public.visits set
    vehicle_id = case when p_payload ? 'vehicle_number'
                      then public.vc_vehicle_id(p_payload ->> 'vehicle_number', v_uid, v.is_test_data)
                      else v.vehicle_id end,                                          -- decision E, K-5
    customer_id = x.customer_id, visit_kind = x.visit_kind, location_id = x.location_id,
    location_other = x.location_other, rma_removed_from_vehicle = x.rma_removed_from_vehicle,
    imr_number = x.imr_number, device_condition_id = x.device_condition_id,
    general_note = x.general_note, pending_actions = x.pending_actions
  where id = v.id;

  begin
    perform public.vc_write_visit_sections(v.id, v.device_id, p_payload);
  exception when foreign_key_violation then
    get stacked diagnostics v_what = constraint_name;
    if v_what <> 'visit_component_issues_previous_issue_id_fkey' then raise; end if;
    raise exception 'VALIDATION:A later visit refers to an issue you removed, so nothing was saved. Keep that issue on this visit.' using errcode = 'P0001';
  end;
  -- Rebuilt, so a value cleared here does not stay behind in the profile.
  perform public.vc_rebuild_device_profile(v.device_id);
  select p.source_visit_id = v.id into v_synced from public.device_profiles p where p.device_id = v.device_id;

  return jsonb_build_object('visit_id', v.id, 'status', v.status, 'edited_via', v_via, 'profile_updated', v_synced);
end $$;

create or replace function public.add_jordan_report_update(p_visit_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid;
  v_is_admin boolean;
  v          public.visits;
  v_ex       public.edit_exceptions;
  v_via      text;
  u          public.jordan_report_updates;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();
  if p_body is null or btrim(p_body) = '' then
    raise exception 'VALIDATION:The update text is required' using errcode = 'P0001';
  end if;

  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'NOT_FOUND:Visit not found' using errcode = 'P0001';
  end if;
  if v.deleted_at is not null then
    raise exception 'FORBIDDEN:A visit in the recycle bin cannot be edited' using errcode = '42501';
  end if;
  if not v.is_jordan then
    raise exception 'VALIDATION:Updates belong to Jordan Reports' using errcode = 'P0001';
  end if;

  if v_is_admin then
    v_via := 'admin';
  elsif v.technician_id <> v_uid then
    raise exception 'FORBIDDEN:Only the visit''s own technician or an Admin can add updates' using errcode = '42501';
  elsif v.status = 'monitoring' and now() < v.monitoring_ends_at then
    v_via := 'monitoring';
  else
    select * into v_ex from public.edit_exceptions e
    where e.visit_id = v.id and e.technician_id = v_uid and e.revoked_at is null and now() < e.expires_at
    order by e.expires_at desc limit 1
    for update;
    if not found then
      raise exception 'FORBIDDEN:The report is no longer in Monitoring. An Admin can grant a 24-hour exception.' using errcode = '42501';
    end if;
    v_via := 'exception';
    if v_ex.first_used_at is null then
      update public.edit_exceptions set first_used_at = now() where id = v_ex.id;
    end if;
  end if;

  insert into public.jordan_report_updates (visit_id, author_id, body)
  values (v.id, v_uid, btrim(p_body))
  returning * into u;
  return jsonb_build_object('update_id', u.id, 'visit_id', u.visit_id, 'created_at', u.created_at, 'added_via', v_via);
end $$;

commit;
