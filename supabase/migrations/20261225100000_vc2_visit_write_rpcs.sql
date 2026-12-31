-- Visit-centric maintenance database, stage VC-2: write functions (additive).
--
-- Source of truth: BUSINESS_RULES.md (BR-1..BR-246), MAINTENANCE_FIELD_MAPPING.md,
-- IMPLEMENTATION_ASSESSMENT.md section 4.3, decisions A..G (2026-12-18) and
-- K-1..K-8 (2026-12-19).
--
-- New client functions (EXECUTE for authenticated only):
--   * create_visit(p_payload, p_confirm_new_device)  first Save of a visit
--   * update_visit(p_visit_id, p_payload)             data edit of one visit
--   * grant_edit_exception(p_visit_id)                Admin grants a 24 h exception
--
-- Decided rules enforced here (the VC-1 constraints and triggers enforce the rest):
--   * the caller must be an active user; the technician is always the caller,
--     never a value from the payload (BR-40, BR-41);
--   * IMEI is mandatory (BR-117, BR-244). An unknown IMEI is refused with
--     UNKNOWN_IMEI unless the caller confirms "Create New Device"; the check is
--     made here, not in the browser, and is race-safe (decision F);
--   * first Save: Normal -> Resolved with a 24 h window from the first Save
--     (BR-208, BR-240); Jordan -> Monitoring for 30 days (BR-225, BR-226);
--   * edit permission: Admin always (decision D); a technician only on their own
--     visit, and only while Normal+Resolved before the window ends, Jordan in
--     Monitoring, or under an active Admin exception (BR-228, BR-235, BR-242,
--     decision C, K-1, K-6). Nobody edits a visit in the recycle bin (A-1);
--   * a data edit never changes status, timers, technician, device or the Jordan
--     flag (decision D, BR-241, K-8);
--   * a vehicle correction re-points that visit only; the device's current
--     vehicle assignment is never changed here (decision E, K-5);
--   * every visit writes its own snapshot; nothing is copied from another visit;
--     a reading that was not sent stays NULL = Not Recorded (decision A);
--   * the Device Profile is updated only from the device's latest non-deleted
--     visit (decision B);
--   * an exception is granted by an active Admin only, to the visit's own
--     technician, for Resolved or Closed visits, for 24 h from the grant; using it
--     never extends it (BR-235, BR-242, K-1).
--
-- Not done here (needs a decision or belongs to VC-3): Mandatory/Optional for
-- the fields still NOT DECIDED in FM-1..FM-26 (all stay optional for now), the
-- current device-vehicle assignment operation, lifecycle transitions, soft
-- delete/restore/purge and the timer job.
--
-- Rollback: supabase/rollbacks/20261225100000_vc2_visit_write_rpcs.rollback.sql

begin;

-- ---------------------------------------------------------------------------
-- Internal helpers (no client EXECUTE)
-- ---------------------------------------------------------------------------

-- The calling user, who must be active. Returns whether they are an Admin.
create or replace function public.vc_require_active_user(out o_uid uuid, out o_is_admin boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  o_uid := auth.uid();
  if o_uid is null then
    raise exception 'AUTH:Not authenticated' using errcode = '42501';
  end if;
  select p.role = 'admin' into o_is_admin
  from public.profiles p where p.id = o_uid and p.disabled_at is null;
  if not found then
    raise exception 'FORBIDDEN:Active user required' using errcode = '42501';
  end if;
end $$;

-- Refuses keys the function does not know, so a misspelt field is never ignored.
create or replace function public.vc_assert_keys(p_obj jsonb, p_allowed text[], p_context text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare v_bad text;
begin
  if p_obj is null then return; end if;
  if jsonb_typeof(p_obj) <> 'object' then
    raise exception 'VALIDATION:% must be an object', p_context using errcode = 'P0001';
  end if;
  select string_agg(k, ', ' order by k) into v_bad
  from jsonb_object_keys(p_obj) k where not (k = any (p_allowed));
  if v_bad is not null then
    raise exception 'VALIDATION:Unknown field(s) in %: %', p_context, v_bad using errcode = 'P0001';
  end if;
end $$;

create or replace function public.vc_assert_array(p_val jsonb, p_context text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_val is null or jsonb_typeof(p_val) = 'null' then return '[]'::jsonb; end if;
  if jsonb_typeof(p_val) <> 'array' then
    raise exception 'VALIDATION:% must be a list', p_context using errcode = 'P0001';
  end if;
  return p_val;
end $$;

create or replace function public.vc_component_id(p_code text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare v_id uuid;
begin
  select c.id into v_id from public.components c where c.code = p_code;
  if v_id is null then
    raise exception 'VALIDATION:Unknown component "%"', coalesce(p_code, '') using errcode = 'P0001';
  end if;
  return v_id;
end $$;

create or replace function public.vc_action_type_id(p_code text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare v_id uuid;
begin
  select a.id into v_id from public.action_types a where a.code = p_code;
  if v_id is null then
    raise exception 'VALIDATION:Unknown action "%"', coalesce(p_code, '') using errcode = 'P0001';
  end if;
  return v_id;
end $$;

-- Finds the vehicle by number (trimmed, case-insensitive), creating it if new.
-- Blank or missing number -> NULL (FM-1 not decided).
create or replace function public.vc_vehicle_id(p_number text, p_actor uuid, p_is_test boolean)
returns uuid
language plpgsql
set search_path = ''
as $$
declare v_id uuid;
begin
  if p_number is null or btrim(p_number) = '' then return null; end if;
  insert into public.fleet_vehicles (vehicle_number, is_test_data, created_by)
  values (btrim(p_number), coalesce(p_is_test, false), p_actor)
  on conflict ((upper(btrim(vehicle_number)))) do nothing;
  select v.id into v_id from public.fleet_vehicles v where upper(btrim(v.vehicle_number)) = upper(btrim(p_number));
  return v_id;
end $$;

-- Writes the sections present in the payload. Each section that is present
-- replaces that section of this visit only; a section that is absent is left
-- as it is. Inside a section, a field that is not sent is NULL (Not Recorded).
create or replace function public.vc_write_visit_sections(p_visit_id uuid, p_device_id uuid, p_payload jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_obj    jsonb;
  v_elem   jsonb;
  v_comp   uuid;
  v_act    uuid;
  v_slot   text;
  v_keys   text[];
  v_prev   uuid;
  r_snap   public.visit_snapshots;
  r_store  public.visit_storage_readings;
  r_issue  public.visit_component_issues;
  r_action public.visit_actions;
  r_repl   public.visit_replacements;
  r_jordan public.jordan_reports;
begin
  -- Snapshot: one per visit (decision A)
  if p_payload ? 'snapshot' then
    v_obj := coalesce(nullif(p_payload -> 'snapshot', 'null'::jsonb), '{}'::jsonb);
    perform public.vc_assert_keys(v_obj, array['platform', 'v3_storage_config', 'software_version',
      'motherboard_model', 'motherboard_serial', 'pmm_hw_revision', 'pmm_serial', 'sim_number',
      'screen_status', 'dotmatrix_status', 'flespi_status', 'ssh_status'], 'snapshot');
    r_snap := jsonb_populate_record(null::public.visit_snapshots, v_obj);
    insert into public.visit_snapshots (visit_id, platform, v3_storage_config, software_version,
      motherboard_model, motherboard_serial, pmm_hw_revision, pmm_serial, sim_number,
      screen_status, dotmatrix_status, flespi_status, ssh_status)
    values (p_visit_id, r_snap.platform, r_snap.v3_storage_config, r_snap.software_version,
      r_snap.motherboard_model, r_snap.motherboard_serial, r_snap.pmm_hw_revision, r_snap.pmm_serial,
      r_snap.sim_number, r_snap.screen_status, r_snap.dotmatrix_status, r_snap.flespi_status, r_snap.ssh_status)
    on conflict (visit_id) do update set
      platform = excluded.platform, v3_storage_config = excluded.v3_storage_config,
      software_version = excluded.software_version, motherboard_model = excluded.motherboard_model,
      motherboard_serial = excluded.motherboard_serial, pmm_hw_revision = excluded.pmm_hw_revision,
      pmm_serial = excluded.pmm_serial, sim_number = excluded.sim_number,
      screen_status = excluded.screen_status, dotmatrix_status = excluded.dotmatrix_status,
      flespi_status = excluded.flespi_status, ssh_status = excluded.ssh_status;
  end if;

  -- Storage readings: OS and Recording drive (BR-53, BR-143)
  if p_payload ? 'storage' then
    v_keys := '{}';
    for v_elem in select * from jsonb_array_elements(public.vc_assert_array(p_payload -> 'storage', 'storage')) loop
      perform public.vc_assert_keys(v_elem, array['drive_role', 'drive_type', 'model', 'serial_number',
        'firmware', 'bootable', 'partition_size', 'waf', 'disk_health', 'power_on_hours', 'power_cycles',
        'power_loss', 'lifetime_remaining', 'smart_summary'], 'storage reading');
      r_store := jsonb_populate_record(null::public.visit_storage_readings, v_elem);
      if r_store.drive_role is null then
        raise exception 'VALIDATION:Each storage reading needs drive_role (os or recording)' using errcode = 'P0001';
      end if;
      if r_store.drive_role = any (v_keys) then
        raise exception 'VALIDATION:Storage reading "%" sent twice', r_store.drive_role using errcode = 'P0001';
      end if;
      v_keys := v_keys || r_store.drive_role;
      update public.visit_storage_readings s set
        drive_type = r_store.drive_type, model = r_store.model, serial_number = r_store.serial_number,
        firmware = r_store.firmware, bootable = r_store.bootable, partition_size = r_store.partition_size,
        waf = r_store.waf, disk_health = r_store.disk_health, power_on_hours = r_store.power_on_hours,
        power_cycles = r_store.power_cycles, power_loss = r_store.power_loss,
        lifetime_remaining = r_store.lifetime_remaining, smart_summary = r_store.smart_summary
      where s.visit_id = p_visit_id and s.drive_role = r_store.drive_role;
      if not found then
        insert into public.visit_storage_readings (visit_id, drive_role, drive_type, model, serial_number,
          firmware, bootable, partition_size, waf, disk_health, power_on_hours, power_cycles, power_loss,
          lifetime_remaining, smart_summary)
        values (p_visit_id, r_store.drive_role, r_store.drive_type, r_store.model, r_store.serial_number,
          r_store.firmware, r_store.bootable, r_store.partition_size, r_store.waf, r_store.disk_health,
          r_store.power_on_hours, r_store.power_cycles, r_store.power_loss, r_store.lifetime_remaining,
          r_store.smart_summary);
      end if;
    end loop;
    delete from public.visit_storage_readings s where s.visit_id = p_visit_id and not (s.drive_role = any (v_keys));
  end if;

  -- Component issues: one per component, SSD/Storage has SSD and Partition slots (BR-154, BR-175)
  if p_payload ? 'issues' then
    v_keys := '{}';
    for v_elem in select * from jsonb_array_elements(public.vc_assert_array(p_payload -> 'issues', 'issues')) loop
      perform public.vc_assert_keys(v_elem, array['component', 'issue_slot', 'issue', 'other_component_text',
        'ssd_error_detail', 'affected_partition', 'partition_condition', 'previous_issue_id'], 'issue');
      v_comp := public.vc_component_id(v_elem ->> 'component');
      v_slot := coalesce(nullif(v_elem ->> 'issue_slot', ''), 'general');
      if (v_comp::text || '/' || v_slot) = any (v_keys) then
        raise exception 'VALIDATION:Issue for % (%) sent twice', v_elem ->> 'component', v_slot using errcode = 'P0001';
      end if;
      v_keys := v_keys || (v_comp::text || '/' || v_slot);
      r_issue := jsonb_populate_record(null::public.visit_component_issues, v_elem - 'component' - 'issue_slot');
      v_prev := r_issue.previous_issue_id;
      -- BR-164: a reference to an earlier issue of the same device; the earlier issue is never changed.
      if v_prev is not null and not exists (
           select 1 from public.visit_component_issues pi join public.visits pv on pv.id = pi.visit_id
           where pi.id = v_prev and pv.device_id = p_device_id and pv.id <> p_visit_id) then
        raise exception 'VALIDATION:Previous issue must be an issue from another visit of the same device' using errcode = 'P0001';
      end if;
      update public.visit_component_issues i set
        issue = r_issue.issue, other_component_text = r_issue.other_component_text,
        ssd_error_detail = r_issue.ssd_error_detail, affected_partition = r_issue.affected_partition,
        partition_condition = r_issue.partition_condition, previous_issue_id = v_prev
      where i.visit_id = p_visit_id and i.component_id = v_comp and i.issue_slot = v_slot;
      if not found then
        insert into public.visit_component_issues (visit_id, component_id, issue_slot, issue, other_component_text,
          ssd_error_detail, affected_partition, partition_condition, previous_issue_id)
        values (p_visit_id, v_comp, v_slot, r_issue.issue, r_issue.other_component_text, r_issue.ssd_error_detail,
          r_issue.affected_partition, r_issue.partition_condition, v_prev);
      end if;
    end loop;
    delete from public.visit_component_issues i
    where i.visit_id = p_visit_id and not ((i.component_id::text || '/' || i.issue_slot) = any (v_keys));
  end if;

  -- Actions taken: visit-level (K-2), one row per action type
  if p_payload ? 'actions' then
    v_keys := '{}';
    -- remove first, so the BR-104 exclusivity check sees only the new set
    delete from public.visit_actions a
    where a.visit_id = p_visit_id
      and not exists (select 1 from jsonb_array_elements(public.vc_assert_array(p_payload -> 'actions', 'actions')) e
                      where e ->> 'action' = (select t.code from public.action_types t where t.id = a.action_type_id));
    for v_elem in select * from jsonb_array_elements(public.vc_assert_array(p_payload -> 'actions', 'actions')) loop
      perform public.vc_assert_keys(v_elem, array['action', 'firmware_before', 'firmware_after',
        'conversion_from', 'conversion_to', 'conversion_details', 'other_text'], 'action');
      v_act := public.vc_action_type_id(v_elem ->> 'action');
      if v_act::text = any (v_keys) then
        raise exception 'VALIDATION:Action "%" sent twice', v_elem ->> 'action' using errcode = 'P0001';
      end if;
      v_keys := v_keys || v_act::text;
      r_action := jsonb_populate_record(null::public.visit_actions, v_elem - 'action');
      update public.visit_actions a set
        firmware_before = r_action.firmware_before, firmware_after = r_action.firmware_after,
        conversion_from = r_action.conversion_from, conversion_to = r_action.conversion_to,
        conversion_details = r_action.conversion_details, other_text = r_action.other_text
      where a.visit_id = p_visit_id and a.action_type_id = v_act;
      if not found then
        insert into public.visit_actions (visit_id, action_type_id, firmware_before, firmware_after,
          conversion_from, conversion_to, conversion_details, other_text)
        values (p_visit_id, v_act, r_action.firmware_before, r_action.firmware_after, r_action.conversion_from,
          r_action.conversion_to, r_action.conversion_details, r_action.other_text);
      end if;
    end loop;
  end if;

  -- Repaired components (BR-108): a list of component codes
  if p_payload ? 'repaired_components' then
    v_keys := '{}';
    for v_elem in select * from jsonb_array_elements(public.vc_assert_array(p_payload -> 'repaired_components', 'repaired_components')) loop
      if jsonb_typeof(v_elem) <> 'string' then
        raise exception 'VALIDATION:repaired_components is a list of component codes' using errcode = 'P0001';
      end if;
      v_comp := public.vc_component_id(v_elem #>> '{}');
      if not (v_comp::text = any (v_keys)) then
        v_keys := v_keys || v_comp::text;
        insert into public.visit_repaired_components (visit_id, component_id) values (p_visit_id, v_comp)
        on conflict do nothing;
      end if;
    end loop;
    delete from public.visit_repaired_components rc where rc.visit_id = p_visit_id and not (rc.component_id::text = any (v_keys));
  end if;

  -- Replacements: one per component, or one Entire MNVR (BR-105..BR-107, BR-113, BR-119..BR-121)
  if p_payload ? 'replacements' then
    v_keys := '{}';
    for v_elem in select * from jsonb_array_elements(public.vc_assert_array(p_payload -> 'replacements', 'replacements')) loop
      perform public.vc_assert_keys(v_elem, array['replacement_kind', 'component', 'part_condition',
        'new_part_model', 'new_serial', 'new_imei', 'new_sim_number'], 'replacement');
      r_repl := jsonb_populate_record(null::public.visit_replacements, v_elem - 'component');
      v_comp := case when v_elem ? 'component' and v_elem ->> 'component' is not null
                     then public.vc_component_id(v_elem ->> 'component') end;
      if coalesce(v_comp::text, 'entire_mnvr') = any (v_keys) then
        raise exception 'VALIDATION:Replacement for % sent twice', coalesce(v_elem ->> 'component', 'Entire MNVR') using errcode = 'P0001';
      end if;
      v_keys := v_keys || coalesce(v_comp::text, 'entire_mnvr');
      update public.visit_replacements x set
        replacement_kind = r_repl.replacement_kind, part_condition = r_repl.part_condition,
        new_part_model = r_repl.new_part_model, new_serial = r_repl.new_serial,
        new_imei = r_repl.new_imei, new_sim_number = r_repl.new_sim_number
      where x.visit_id = p_visit_id
        and ((v_comp is not null and x.component_id = v_comp)
          or (v_comp is null and x.component_id is null and x.replacement_kind = 'entire_mnvr'));
      if not found then
        insert into public.visit_replacements (visit_id, replacement_kind, component_id, part_condition,
          new_part_model, new_serial, new_imei, new_sim_number)
        values (p_visit_id, r_repl.replacement_kind, v_comp, r_repl.part_condition, r_repl.new_part_model,
          r_repl.new_serial, r_repl.new_imei, r_repl.new_sim_number);
      end if;
    end loop;
    delete from public.visit_replacements x
    where x.visit_id = p_visit_id and not (coalesce(x.component_id::text, 'entire_mnvr') = any (v_keys));
  end if;

  -- Jordan Report details (Jordan visits only; the VC-1 trigger refuses others)
  if p_payload ? 'jordan' then
    v_obj := coalesce(nullif(p_payload -> 'jordan', 'null'::jsonb), '{}'::jsonb);
    perform public.vc_assert_keys(v_obj, array['report_url', 'report_note', 'escalation_outcome', 'reviewed_by'], 'jordan');
    r_jordan := jsonb_populate_record(null::public.jordan_reports, v_obj);
    insert into public.jordan_reports (visit_id, report_url, report_note, escalation_outcome, reviewed_by)
    values (p_visit_id, r_jordan.report_url, r_jordan.report_note, r_jordan.escalation_outcome, r_jordan.reviewed_by)
    on conflict (visit_id) do update set
      report_url = excluded.report_url, report_note = excluded.report_note,
      escalation_outcome = excluded.escalation_outcome, reviewed_by = excluded.reviewed_by, updated_at = now();
  end if;
end $$;

-- Device Profile from the device's latest non-deleted visit only (decision B).
-- Values: what this visit recorded, with the new part's details where a part was
-- replaced and the "after" firmware/platform where those actions were done. A
-- value this visit did not record keeps the previous latest-known value.
-- Returns false (and changes nothing) when the visit is not the latest.
create or replace function public.vc_sync_device_profile(p_visit_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_device uuid;
  v_latest uuid;
  s   public.visit_snapshots;
  os  public.visit_storage_readings;
  rec public.visit_storage_readings;
  v_fw text;
  v_platform text;
  v_mb_model text;
  v_mb_serial text;
  v_pmm_serial text;
  v_sim text;
begin
  select v.device_id into v_device from public.visits v where v.id = p_visit_id;
  select v.id into v_latest from public.visits v
  where v.device_id = v_device and v.deleted_at is null
  order by v.first_saved_at desc, v.id desc limit 1;
  if v_latest is distinct from p_visit_id then
    return false;
  end if;

  select * into s from public.visit_snapshots where visit_id = p_visit_id;
  select * into os from public.visit_storage_readings where visit_id = p_visit_id and drive_role = 'os';
  select * into rec from public.visit_storage_readings where visit_id = p_visit_id and drive_role = 'recording';
  select a.firmware_after into v_fw from public.visit_actions a join public.action_types t on t.id = a.action_type_id
    where a.visit_id = p_visit_id and t.code = 'pmm_firmware_updated';
  select a.conversion_to into v_platform from public.visit_actions a join public.action_types t on t.id = a.action_type_id
    where a.visit_id = p_visit_id and t.code = 'platform_conversion';
  select x.new_part_model, x.new_serial into v_mb_model, v_mb_serial
    from public.visit_replacements x join public.components c on c.id = x.component_id
    where x.visit_id = p_visit_id and c.code = 'motherboard';
  select x.new_serial into v_pmm_serial
    from public.visit_replacements x join public.components c on c.id = x.component_id
    where x.visit_id = p_visit_id and c.code = 'pmm';
  select x.new_sim_number into v_sim
    from public.visit_replacements x join public.components c on c.id = x.component_id
    where x.visit_id = p_visit_id and c.code = 'sim_modem';

  insert into public.device_profiles as dp (device_id, source_visit_id, platform, v3_storage_config,
    software_version, motherboard_model, motherboard_serial, pmm_hw_revision, pmm_serial, pmm_firmware,
    sim_number, os_drive_type, os_drive_model, os_drive_serial, recording_drive_type, recording_drive_model,
    recording_drive_serial, updated_at)
  values (v_device, p_visit_id, coalesce(v_platform, s.platform), s.v3_storage_config, s.software_version,
    coalesce(v_mb_model, s.motherboard_model), coalesce(v_mb_serial, s.motherboard_serial), s.pmm_hw_revision,
    coalesce(v_pmm_serial, s.pmm_serial), v_fw, coalesce(v_sim, s.sim_number),
    os.drive_type, os.model, os.serial_number, rec.drive_type, rec.model, rec.serial_number, now())
  on conflict (device_id) do update set
    source_visit_id        = excluded.source_visit_id,
    platform               = coalesce(excluded.platform, dp.platform),
    v3_storage_config      = coalesce(excluded.v3_storage_config, dp.v3_storage_config),
    software_version       = coalesce(excluded.software_version, dp.software_version),
    motherboard_model      = coalesce(excluded.motherboard_model, dp.motherboard_model),
    motherboard_serial     = coalesce(excluded.motherboard_serial, dp.motherboard_serial),
    pmm_hw_revision        = coalesce(excluded.pmm_hw_revision, dp.pmm_hw_revision),
    pmm_serial             = coalesce(excluded.pmm_serial, dp.pmm_serial),
    pmm_firmware           = coalesce(excluded.pmm_firmware, dp.pmm_firmware),
    sim_number             = coalesce(excluded.sim_number, dp.sim_number),
    os_drive_type          = coalesce(excluded.os_drive_type, dp.os_drive_type),
    os_drive_model         = coalesce(excluded.os_drive_model, dp.os_drive_model),
    os_drive_serial        = coalesce(excluded.os_drive_serial, dp.os_drive_serial),
    recording_drive_type   = coalesce(excluded.recording_drive_type, dp.recording_drive_type),
    recording_drive_model  = coalesce(excluded.recording_drive_model, dp.recording_drive_model),
    recording_drive_serial = coalesce(excluded.recording_drive_serial, dp.recording_drive_serial),
    updated_at             = now();
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- Client functions
-- ---------------------------------------------------------------------------

-- First Save of a new visit.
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
  r           public.visits;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();

  if p_payload is null then
    raise exception 'VALIDATION:Visit details are required' using errcode = 'P0001';
  end if;
  perform public.vc_assert_keys(p_payload, array['imei', 'is_jordan', 'vehicle_number', 'customer_id',
    'visit_kind', 'location_id', 'location_other', 'rma_removed_from_vehicle', 'imr_number',
    'device_condition_id', 'general_note', 'pending_actions', 'is_test_data',
    'snapshot', 'storage', 'issues', 'actions', 'repaired_components', 'replacements', 'jordan'], 'visit');

  v_imei := btrim(coalesce(p_payload ->> 'imei', ''));
  if v_imei = '' then
    raise exception 'VALIDATION:Device IMEI is required' using errcode = 'P0001';     -- BR-117, BR-244
  end if;
  if jsonb_typeof(p_payload -> 'is_jordan') is distinct from 'boolean' then
    raise exception 'VALIDATION:Jordan Team informed must be answered (true or false)' using errcode = 'P0001';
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

  insert into public.visits (device_id, vehicle_id, customer_id, visit_kind, location_id, location_other,
    rma_removed_from_vehicle, technician_id, imr_number, device_condition_id, general_note, pending_actions,
    is_jordan, status, first_saved_at, edit_window_ends_at, monitoring_started_at, monitoring_ends_at,
    resolved_at, resolved_by, is_test_data)
  select v_device,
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
         p_payload - 'imei' - 'is_jordan' - 'vehicle_number' - 'is_test_data'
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

-- Data edit of one existing visit. Never changes lifecycle fields.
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
  x          public.visits;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();

  if p_payload is null then
    raise exception 'VALIDATION:Visit details are required' using errcode = 'P0001';
  end if;
  perform public.vc_assert_keys(p_payload, array['imei', 'is_jordan', 'vehicle_number', 'customer_id',
    'visit_kind', 'location_id', 'location_other', 'rma_removed_from_vehicle', 'imr_number',
    'device_condition_id', 'general_note', 'pending_actions',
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
  elsif v.is_jordan and v.status = 'monitoring' then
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

  -- Fixed after the first Save (BR-241, K-8; decision B/F: the device is the visit's identity)
  if p_payload ? 'is_jordan' and (p_payload -> 'is_jordan') is distinct from to_jsonb(v.is_jordan) then
    raise exception 'FORBIDDEN:Jordan Team informed cannot change after the first Save' using errcode = '42501';
  end if;
  if p_payload ? 'imei' and lower(btrim(coalesce(p_payload ->> 'imei', '')))
       is distinct from (select lower(btrim(d.imei)) from public.mnvr_devices d where d.id = v.device_id) then
    raise exception 'FORBIDDEN:The device of a saved visit cannot change' using errcode = '42501';
  end if;

  -- Scalar fields that were sent; everything else stays as it is.
  x := jsonb_populate_record(v, p_payload - 'imei' - 'is_jordan' - 'vehicle_number'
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

  perform public.vc_write_visit_sections(v.id, v.device_id, p_payload);
  v_synced := public.vc_sync_device_profile(v.id);

  return jsonb_build_object('visit_id', v.id, 'status', v.status, 'edited_via', v_via, 'profile_updated', v_synced);
end $$;

-- Admin grants the visit's technician a 24-hour editing exception (BR-235, BR-242, K-1).
create or replace function public.grant_edit_exception(p_visit_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid;
  v_is_admin boolean;
  v          public.visits;
  v_now      timestamptz := now();
  e          public.edit_exceptions;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();
  if not v_is_admin then
    raise exception 'FORBIDDEN:Active administrator required' using errcode = '42501';
  end if;
  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'NOT_FOUND:Visit not found' using errcode = 'P0001';
  end if;
  if v.deleted_at is not null then
    raise exception 'FORBIDDEN:A visit in the recycle bin cannot be edited' using errcode = '42501';
  end if;
  if v.status not in ('resolved', 'closed') then
    raise exception 'VALIDATION:Exceptions apply to Resolved or Closed visits' using errcode = 'P0001';   -- BR-235
  end if;
  insert into public.edit_exceptions (visit_id, technician_id, granted_by, granted_at, expires_at)
  values (v.id, v.technician_id, v_uid, v_now, v_now + interval '24 hours')
  returning * into e;
  return jsonb_build_object('exception_id', e.id, 'visit_id', e.visit_id, 'technician_id', e.technician_id,
                            'granted_at', e.granted_at, 'expires_at', e.expires_at);
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: helpers are internal; the three client functions are for
-- signed-in users only (each checks the caller itself).
-- ---------------------------------------------------------------------------
revoke all on function public.vc_require_active_user() from public, anon, authenticated, service_role;
revoke all on function public.vc_assert_keys(jsonb, text[], text) from public, anon, authenticated, service_role;
revoke all on function public.vc_assert_array(jsonb, text) from public, anon, authenticated, service_role;
revoke all on function public.vc_component_id(text) from public, anon, authenticated, service_role;
revoke all on function public.vc_action_type_id(text) from public, anon, authenticated, service_role;
revoke all on function public.vc_vehicle_id(text, uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.vc_write_visit_sections(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.vc_sync_device_profile(uuid) from public, anon, authenticated, service_role;

revoke all on function public.create_visit(jsonb, boolean) from public, anon, service_role;
revoke all on function public.update_visit(uuid, jsonb) from public, anon, service_role;
revoke all on function public.grant_edit_exception(uuid) from public, anon, service_role;
grant execute on function public.create_visit(jsonb, boolean) to authenticated;
grant execute on function public.update_visit(uuid, jsonb) to authenticated;
grant execute on function public.grant_edit_exception(uuid) to authenticated;

commit;
