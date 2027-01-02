-- Rollback for 20261225110000_vc3_visit_lifecycle.sql
-- Removes the VC-3 jobs and functions and restores the VC-1 append-only trigger
-- function and the VC-2 profile sync function exactly. Tables and data are untouched.
-- Afterwards remove the migration row if the CLI history is used:
--   delete from supabase_migrations.schema_migrations where version = '20261225110000';

begin;

do $jobs$
declare v_jobid bigint;
begin
  for v_jobid in select jobid from cron.job where jobname in ('vc-close-expired-visits', 'vc-purge-expired-visits') loop
    perform cron.unschedule(v_jobid);
  end loop;
end
$jobs$;

drop function if exists public.restore_visits(uuid[]);
drop function if exists public.soft_delete_visits(uuid[]);
drop function if exists public.purge_expired_visits();
drop function if exists public.close_expired_visits();
drop function if exists public.reopen_jordan_report(uuid);
drop function if exists public.administrative_close(uuid, text);
drop function if exists public.close_jordan_report(uuid);
drop function if exists public.confirm_jordan_resolution(uuid);
drop function if exists public.vc_lock_visit_for_admin(uuid);
drop function if exists public.vc_rebuild_device_profile(uuid);

-- VC-2 body of vc_sync_device_profile (it no longer calls vc_apply_device_profile)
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

drop function if exists public.vc_apply_device_profile(uuid);

-- VC-1 body of tg_vc_append_only
create or replace function public.tg_vc_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'FORBIDDEN:% is append-only', tg_table_name using errcode = '42501';
end;
$$;

commit;
