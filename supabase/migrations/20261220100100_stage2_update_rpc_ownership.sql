-- =============================================================================
-- Stage 2 / A-1 (F-01): ownership and recycle-bin checks in update_maintenance_record
-- =============================================================================
-- Before: any active user could update ANY maintenance record (another
-- technician's, any age, or one in the recycle bin), including its status,
-- and could pass arbitrary device_id / vehicle_id values that this
-- SECURITY DEFINER function then wrote to.
-- After (minimal, approved A-1):
--   * the record must exist (NOT_FOUND otherwise; previously a silent no-op
--     that still wrote to device/vehicle rows);
--   * records in the recycle bin (deleted_at set) cannot be edited by anyone;
--   * a non-admin can edit only records they created (issues.created_by);
--     legacy records with no creator are editable by admins only;
--   * admins keep unrestricted editing;
--   * the payload device_id must be the record's device, and vehicle_id must
--     be that device's current vehicle or one from its assignment history.
-- Not changed: editing windows, status rules, what is written (Stage 3 work).
-- CREATE OR REPLACE keeps the function's existing EXECUTE privileges.
-- Rollback: supabase/rollbacks/20261220100100_stage2_update_rpc_ownership.rollback.sql
-- =============================================================================

begin;

CREATE OR REPLACE FUNCTION public.update_maintenance_record(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid;
  v_issue_id uuid;
  v_current_device_id uuid;
  v_current_vehicle_id uuid;
  v_new_vehicle_number text;
  v_new_imei text;
  v_target_vehicle_id uuid;
  v_target_device_id uuid;
  v_existing_device_id uuid;
  v_current_imei text;
  v_device_changed boolean;
  v_device_status_id uuid;
  v_hardware_id uuid;
  v_storage_id uuid;
  v_replacements_id uuid;
  v_old_status public.issue_status;
  v_new_status public.issue_status;
  v_jordan_reported boolean;
  -- Stage 2 / A-1 (F-01)
  v_record_owner uuid;
  v_record_deleted_at timestamptz;
  v_record_device_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;

  v_issue_id := (p->>'issue_id')::uuid;
  v_current_device_id := (p->>'device_id')::uuid;
  v_current_vehicle_id := (p->>'vehicle_id')::uuid;
  v_jordan_reported := coalesce((p->>'jordan_reported')::boolean, false);

  -- Stage 2 / A-1 (F-01): ownership and recycle-bin checks, enforced here
  -- because this SECURITY DEFINER function bypasses RLS.
  select i.created_by, i.deleted_at, i.device_id
    into v_record_owner, v_record_deleted_at, v_record_device_id
  from public.issues i
  where i.id = v_issue_id
  for update;

  if not found then
    raise exception 'NOT_FOUND:Maintenance record not found' using errcode = 'P0001';
  end if;
  if v_record_deleted_at is not null then
    raise exception 'FORBIDDEN:Records in the recycle bin cannot be edited' using errcode = 'P0001';
  end if;
  if not public.is_admin() and v_record_owner is distinct from v_user_id then
    raise exception 'FORBIDDEN:You can only edit maintenance records you created' using errcode = 'P0001';
  end if;
  -- The client-supplied device/vehicle ids must belong to this record, so the
  -- shared device and vehicle rows of other records cannot be edited through it.
  if v_current_device_id is distinct from v_record_device_id then
    raise exception 'VALIDATION:device_id does not belong to this record' using errcode = 'P0001';
  end if;
  if v_current_vehicle_id is not null and not exists (
       select 1 from public.device d where d.id = v_record_device_id and d.vehicle_id = v_current_vehicle_id
       union all
       select 1 from public.device_vehicle_history h where h.device_id = v_record_device_id and h.vehicle_id = v_current_vehicle_id
     ) then
    raise exception 'VALIDATION:vehicle_id does not belong to this record' using errcode = 'P0001';
  end if;

  select i.status into v_old_status
  from public.issues i
  where i.id = v_issue_id;

  v_new_status := coalesce(
    nullif(btrim(coalesce(p->>'status', '')), ''),
    v_old_status::text,
    'open'
  )::public.issue_status;

  v_new_vehicle_number := nullif(btrim(coalesce(p->>'vehicle_number', '')), '');
  v_new_imei := nullif(btrim(coalesce(p->>'imei', '')), '');

  if v_new_vehicle_number is null then
    raise exception 'VALIDATION:Vehicle number is required' using errcode = 'P0001';
  end if;
  if v_new_imei is null then
    raise exception 'VALIDATION:Device IMEI is required' using errcode = 'P0001';
  end if;

  select id into v_target_vehicle_id
  from public.vehicles
  where btrim(vehicle_number) = v_new_vehicle_number
  limit 1;

  if v_target_vehicle_id is null then
    update public.vehicles set vehicle_number = v_new_vehicle_number, description = coalesce(p->>'vehicle_description', '') where id = v_current_vehicle_id;
    v_target_vehicle_id := v_current_vehicle_id;
  else
    update public.vehicles set description = coalesce(p->>'vehicle_description', '') where id = v_target_vehicle_id;
  end if;

  select btrim(imei) into v_current_imei from public.device where id = v_current_device_id;

  select d.id into v_existing_device_id
  from public.device d where btrim(d.imei) = v_new_imei;

  if v_existing_device_id is not null then
    v_target_device_id := v_existing_device_id;
  elsif v_new_imei is distinct from v_current_imei then
    insert into public.device (vehicle_id, imei, description, tickets)
    values (v_target_vehicle_id, v_new_imei, coalesce(p->>'device_description', ''), nullif(btrim(coalesce(p->>'device_tickets', '')), ''))
    returning id into v_target_device_id;
    perform public.record_device_vehicle_assignment(v_target_device_id, v_target_vehicle_id);
  else
    v_target_device_id := v_current_device_id;
  end if;

  v_device_changed := (v_target_device_id is distinct from v_current_device_id);

  perform public.record_device_vehicle_assignment(v_target_device_id, v_target_vehicle_id);

  update public.device
  set
    vehicle_id = v_target_vehicle_id,
    imei = v_new_imei,
    description = coalesce(p->>'device_description', ''),
    tickets = nullif(btrim(coalesce(p->>'device_tickets', '')), '')
  where id = v_target_device_id;

  if v_device_changed then
    select id into v_device_status_id from public.device_status where device_id = v_target_device_id order by created_at desc limit 1;
    select id into v_hardware_id from public.hardware where device_id = v_target_device_id order by created_at desc limit 1;
    select id into v_storage_id from public.storage where device_id = v_target_device_id order by created_at desc limit 1;
    select id into v_replacements_id from public.replacements where device_id = v_target_device_id order by created_at desc limit 1;
  else
    v_device_status_id := nullif(p->>'device_status_id', '')::uuid;
    v_hardware_id := nullif(p->>'hardware_id', '')::uuid;
    v_storage_id := nullif(p->>'storage_id', '')::uuid;
    v_replacements_id := nullif(p->>'replacements_id', '')::uuid;
  end if;

  if v_device_status_id is not null then
    update public.device_status set software_version = coalesce(p->>'software_version', ''), flespi_status = coalesce(p->>'flespi_status', ''), screen_status = coalesce(p->>'screen_status', ''), dotmatrix_status = coalesce(p->>'dotmatrix_status', ''), ssh_status = coalesce((p->>'ssh_status')::boolean, false), pmm_software = nullif(btrim(coalesce(p->>'pmm_software', '')), ''), description = coalesce(p->>'device_status_description', '') where id = v_device_status_id and device_id = v_target_device_id;
  else
    insert into public.device_status (device_id, software_version, flespi_status, screen_status, dotmatrix_status, ssh_status, pmm_software, description) values (v_target_device_id, coalesce(p->>'software_version', ''), coalesce(p->>'flespi_status', ''), coalesce(p->>'screen_status', ''), coalesce(p->>'dotmatrix_status', ''), coalesce((p->>'ssh_status')::boolean, false), nullif(btrim(coalesce(p->>'pmm_software', '')), ''), coalesce(p->>'device_status_description', ''));
  end if;

  if v_hardware_id is not null then
    update public.hardware set motherboard_type = coalesce(p->>'motherboard_type', ''), pmm_type = coalesce(p->>'pmm_type', ''), description = coalesce(p->>'hardware_description', '') where id = v_hardware_id and device_id = v_target_device_id;
  else
    insert into public.hardware (device_id, motherboard_type, pmm_type, description) values (v_target_device_id, coalesce(p->>'motherboard_type', ''), coalesce(p->>'pmm_type', ''), coalesce(p->>'hardware_description', ''));
  end if;

  if v_storage_id is not null then
    update public.storage set ssd_type = coalesce(p->>'ssd_type', ''), disk_health = coalesce((p->>'disk_health')::boolean, false), power_on_hours = coalesce((p->>'power_on_hours')::integer, 0), power_cycles = coalesce((p->>'power_cycles')::integer, 0), power_off = coalesce((p->>'power_off')::integer, 0), lifetime = coalesce((p->>'lifetime')::integer, 0), summary_ssd = coalesce(p->>'summary_ssd', ''), description = coalesce(p->>'storage_description', '') where id = v_storage_id and device_id = v_target_device_id;
  else
    insert into public.storage (device_id, ssd_type, disk_health, power_on_hours, power_cycles, power_off, lifetime, summary_ssd, description) values (v_target_device_id, coalesce(p->>'ssd_type', ''), coalesce((p->>'disk_health')::boolean, false), coalesce((p->>'power_on_hours')::integer, 0), coalesce((p->>'power_cycles')::integer, 0), coalesce((p->>'power_off')::integer, 0), coalesce((p->>'lifetime')::integer, 0), coalesce(p->>'summary_ssd', ''), coalesce(p->>'storage_description', ''));
  end if;

  if v_replacements_id is not null then
    update public.replacements set
      ssd = coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD",
      motherboard = coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD",
      sata_cable = coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable,
      imei_changed = coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false'),
      sim_changed = coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false'),
      device_changed = coalesce((p->>'device_changed')::boolean, false),
      pmm_replaced = coalesce((p->>'pmm_replaced')::boolean, false),
      description = coalesce(p->>'replacements_description', '')
    where id = v_replacements_id and device_id = v_target_device_id;
  else
    insert into public.replacements (device_id, ssd, motherboard, sata_cable, imei_changed, sim_changed, device_changed, pmm_replaced, description)
    values (v_target_device_id, coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD", coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD", coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable, coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false'), coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false'), coalesce((p->>'device_changed')::boolean, false), coalesce((p->>'pmm_replaced')::boolean, false), coalesce(p->>'replacements_description', ''));
  end if;

  update public.issues
  set
    device_id = v_target_device_id,
    issue_type = coalesce(p->>'issue_type', ''),
    motherboard_issue = coalesce(p->>'motherboard_issue', ''),
    pmm_issue = coalesce(p->>'pmm_issue', ''),
    ssd_issue = coalesce(p->>'ssd_issue', ''),
    other_issue = coalesce(p->>'other_issue', ''),
    description = coalesce(p->>'issue_description', ''),
    status = v_new_status,
    resolved_by = case
      when v_new_status = 'resolved'::public.issue_status
        and v_old_status is distinct from 'resolved'::public.issue_status
      then v_user_id
      else resolved_by
    end,
    resolved_at = case
      when v_new_status = 'resolved'::public.issue_status
        and v_old_status is distinct from 'resolved'::public.issue_status
      then now()
      else resolved_at
    end,
    jordan_reported = v_jordan_reported,
    jordan_reviewed_by = case when v_jordan_reported then nullif(btrim(coalesce(p->>'jordan_reviewed_by', '')), '') else null end,
    jordan_reported_at = case
      when v_jordan_reported then coalesce(jordan_reported_at, now())
      else null
    end,
    jordan_report_note = case when v_jordan_reported then nullif(btrim(coalesce(p->>'jordan_report_note', '')), '') else null end,
    jordan_report_url = case when v_jordan_reported then nullif(btrim(coalesce(p->>'jordan_report_url', '')), '') else null end
  where id = v_issue_id;

  return jsonb_build_object(
    'device_id', v_target_device_id,
    'issues', (
      select coalesce(jsonb_agg(row_to_json(i)::jsonb order by i.created_at desc), '[]'::jsonb)
      from public.issues i
      where i.device_id = v_target_device_id
    )
  );
end;
$function$;

commit;
