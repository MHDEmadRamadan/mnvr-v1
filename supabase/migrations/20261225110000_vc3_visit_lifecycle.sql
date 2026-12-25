-- Visit-centric maintenance database, stage VC-3: lifecycle operations (additive).
--
-- Source of truth: BUSINESS_RULES.md section 2 (current authoritative lifecycle)
-- and BR-94, BR-208, BR-220, BR-224..BR-227, BR-232, BR-237, BR-238, BR-243,
-- BR-245, BR-246.
--
-- New client functions (EXECUTE for authenticated only; each checks for an
-- active Admin itself, BR-94 item 4 and section 2):
--   * confirm_jordan_resolution(visit_id)          Monitoring -> Resolved (path 1)
--   * close_jordan_report(visit_id)                Resolved -> Closed, manual (path 1)
--   * administrative_close(visit_id, reason)       Monitoring -> Closed, reason required (path 3, BR-237, BR-245)
--   * reopen_jordan_report(visit_id)               Closed Jordan -> Monitoring, fresh 30 days (BR-232, BR-238);
--                                                  Normal visits are never reopened (BR-243)
--   * soft_delete_visits(visit_ids)                to the recycle bin (BR-94 items 4 and 5)
--   * restore_visits(visit_ids)                    within 30 days; history, status and timestamps kept;
--                                                  a timer that ran out while deleted counts as expired (BR-246)
-- Scheduled (not callable by clients):
--   * close_expired_visits()   every minute: Normal past its 24 h window -> Closed (BR-208);
--                              Jordan past its 30-day Monitoring -> Closed, not Resolved (BR-226)
--   * purge_expired_visits()   daily: permanently deletes visits 30 days in the recycle bin (BR-94 item 5)
--
-- Every transition locks the visit, checks the current state, the caller and the
-- timers, writes one visit_status_events row, and leaves data fields untouched.
-- "Manager/Admin" in BR-220 / BR-227: the database has no Manager role, so these
-- are Admin-only until a Manager role is decided.
--
-- Rollback: supabase/rollbacks/20261225110000_vc3_visit_lifecycle.rollback.sql

begin;

-- ---------------------------------------------------------------------------
-- Append-only tables may lose rows only through the 30-day purge, which marks
-- its own transaction. Client roles have no DELETE grant either way.
-- ---------------------------------------------------------------------------
create or replace function public.tg_vc_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.vc_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'FORBIDDEN:% is append-only', tg_table_name using errcode = '42501';
end;
$$;
revoke all on function public.tg_vc_append_only() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Device Profile helpers
-- ---------------------------------------------------------------------------

-- Applies one visit's values to the profile (no "latest" check).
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
end $$;

-- VC-2 sync, now built on the shared apply step (same behaviour).
create or replace function public.vc_sync_device_profile(p_visit_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare v_device uuid; v_latest uuid;
begin
  select v.device_id into v_device from public.visits v where v.id = p_visit_id;
  select v.id into v_latest from public.visits v
  where v.device_id = v_device and v.deleted_at is null
  order by v.first_saved_at desc, v.id desc limit 1;
  if v_latest is distinct from p_visit_id then
    return false;
  end if;
  perform public.vc_apply_device_profile(p_visit_id);
  return true;
end $$;

-- Rebuilds the profile from the device's non-deleted visits, oldest first, so
-- the result is what the latest remaining visit leaves. Used when the latest
-- visit leaves or returns from the recycle bin.
create or replace function public.vc_rebuild_device_profile(p_device_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare r record;
begin
  delete from public.device_profiles where device_id = p_device_id;
  for r in select v.id from public.visits v where v.device_id = p_device_id and v.deleted_at is null
           order by v.first_saved_at, v.id loop
    perform public.vc_apply_device_profile(r.id);
  end loop;
end $$;

-- Locks one visit for a lifecycle step and checks the caller is an active Admin.
create or replace function public.vc_lock_visit_for_admin(p_visit_id uuid)
returns public.visits
language plpgsql
set search_path = ''
as $$
declare v_is_admin boolean; v public.visits;
begin
  select u.o_is_admin into v_is_admin from public.vc_require_active_user() u;
  if not v_is_admin then
    raise exception 'FORBIDDEN:Active administrator required' using errcode = '42501';
  end if;
  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'NOT_FOUND:Visit not found' using errcode = 'P0001';
  end if;
  if v.deleted_at is not null then
    raise exception 'FORBIDDEN:A visit in the recycle bin cannot change status' using errcode = '42501';
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Jordan Report lifecycle
-- ---------------------------------------------------------------------------

-- Path 1: Admin confirms the resolution (Monitoring -> Resolved). BR-220, BR-224.
create or replace function public.confirm_jordan_resolution(p_visit_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid; v public.visits; v_now timestamptz := now();
begin
  v := public.vc_lock_visit_for_admin(p_visit_id);
  v_uid := auth.uid();
  if not v.is_jordan then
    raise exception 'VALIDATION:Only a Jordan Report is confirmed as resolved' using errcode = 'P0001';
  end if;
  if v.status <> 'monitoring' then
    raise exception 'VALIDATION:Only a report in Monitoring can be confirmed as resolved' using errcode = 'P0001';
  end if;
  if v_now >= v.monitoring_ends_at then
    raise exception 'VALIDATION:The 30-day Monitoring period has ended; the report is closed' using errcode = 'P0001';
  end if;
  update public.visits set status = 'resolved', resolved_at = v_now, resolved_by = v_uid where id = v.id;
  insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, actor_id, occurred_at)
  values (v.id, 'monitoring', 'resolved', 'confirm_resolution', v_uid, v_now);
  return jsonb_build_object('visit_id', v.id, 'status', 'resolved', 'resolved_at', v_now);
end $$;

-- Path 1: Admin closes a Resolved Jordan Report (Resolved -> Closed). BR-220, BR-227.
create or replace function public.close_jordan_report(p_visit_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid; v public.visits; v_now timestamptz := now();
begin
  v := public.vc_lock_visit_for_admin(p_visit_id);
  v_uid := auth.uid();
  if not v.is_jordan then
    raise exception 'VALIDATION:Normal visits close automatically after 24 hours' using errcode = 'P0001';
  end if;
  if v.status <> 'resolved' then
    raise exception 'VALIDATION:Only a Resolved report can be closed this way' using errcode = 'P0001';
  end if;
  update public.visits set status = 'closed', closed_at = v_now, closed_by = v_uid, closure_type = 'manual'
  where id = v.id;
  insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, actor_id, occurred_at)
  values (v.id, 'resolved', 'closed', 'manual_close', v_uid, v_now);
  return jsonb_build_object('visit_id', v.id, 'status', 'closed', 'closed_at', v_now);
end $$;

-- Path 3: administrative closure from Monitoring, with a mandatory reason.
-- A closure, not a resolution (BR-237, BR-245).
create or replace function public.administrative_close(p_visit_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid; v public.visits; v_now timestamptz := now();
begin
  v := public.vc_lock_visit_for_admin(p_visit_id);
  v_uid := auth.uid();
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'VALIDATION:Closure Reason is required' using errcode = 'P0001';                    -- BR-245
  end if;
  if not v.is_jordan or v.status <> 'monitoring' then
    raise exception 'VALIDATION:Administrative closure applies to a Jordan Report in Monitoring' using errcode = 'P0001';
  end if;
  if v_now >= v.monitoring_ends_at then
    raise exception 'VALIDATION:The 30-day Monitoring period has ended; the report is closed' using errcode = 'P0001';
  end if;
  update public.visits set status = 'closed', closed_at = v_now, closed_by = v_uid,
         closure_type = 'administrative', closure_reason = btrim(p_reason)
  where id = v.id;
  insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, actor_id, reason, occurred_at)
  values (v.id, 'monitoring', 'closed', 'administrative_close', v_uid, btrim(p_reason), v_now);
  return jsonb_build_object('visit_id', v.id, 'status', 'closed', 'closed_at', v_now);
end $$;

-- Admin reopens a Closed Jordan Report: same visit and report, back to
-- Monitoring with a new 30-day period (BR-232, BR-238). Never a Normal visit (BR-243).
create or replace function public.reopen_jordan_report(p_visit_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid; v public.visits; v_now timestamptz := now();
begin
  v := public.vc_lock_visit_for_admin(p_visit_id);
  v_uid := auth.uid();
  if not v.is_jordan then
    raise exception 'VALIDATION:A Closed Normal Visit cannot be reopened' using errcode = 'P0001';     -- BR-243
  end if;
  if v.status <> 'closed' then
    raise exception 'VALIDATION:Only a Closed Jordan Report can be reopened' using errcode = 'P0001';
  end if;
  update public.visits set status = 'monitoring',
         monitoring_started_at = v_now, monitoring_ends_at = v_now + interval '30 days',
         resolved_at = null, resolved_by = null,
         closed_at = null, closed_by = null, closure_type = null, closure_reason = null
  where id = v.id;
  insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, actor_id, occurred_at)
  values (v.id, 'closed', 'monitoring', 'reopen', v_uid, v_now);
  return jsonb_build_object('visit_id', v.id, 'status', 'monitoring', 'monitoring_ends_at', v_now + interval '30 days');
end $$;

-- ---------------------------------------------------------------------------
-- Timers
-- ---------------------------------------------------------------------------

-- Closes what has run out. Deleted visits are left alone here; their timers
-- are applied when they are restored (BR-246). Returns the number closed.
create or replace function public.close_expired_visits()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare r record; n integer := 0;
begin
  for r in
    select v.id, v.is_jordan, v.status, v.edit_window_ends_at, v.monitoring_ends_at
    from public.visits v
    where v.deleted_at is null
      and ((not v.is_jordan and v.status = 'resolved' and v.edit_window_ends_at <= now())
        or (v.is_jordan and v.status = 'monitoring' and v.monitoring_ends_at <= now()))
    for update skip locked
  loop
    if r.is_jordan then
      update public.visits set status = 'closed', closed_at = r.monitoring_ends_at, closure_type = 'auto_monitoring' where id = r.id;
      insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, occurred_at)
      values (r.id, 'monitoring', 'closed', 'auto_close_monitoring', r.monitoring_ends_at);
    else
      update public.visits set status = 'closed', closed_at = r.edit_window_ends_at, closure_type = 'auto_edit_window' where id = r.id;
      insert into public.visit_status_events (visit_id, from_status, to_status, event_kind, occurred_at)
      values (r.id, 'resolved', 'closed', 'auto_close_edit_window', r.edit_window_ends_at);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Recycle bin (BR-94 items 4 and 5, BR-246)
-- ---------------------------------------------------------------------------

create or replace function public.soft_delete_visits(p_visit_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid; v_is_admin boolean; v_now timestamptz := now();
  r record; n integer := 0; v_devices uuid[] := '{}';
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
  -- The profile follows the latest visit that is not deleted (decision B).
  for r in select distinct d from unnest(v_devices) d loop
    if exists (select 1 from public.device_profiles p where p.device_id = r.d and p.source_visit_id = any (p_visit_ids)) then
      perform public.vc_rebuild_device_profile(r.d);
    end if;
  end loop;
  return n;
end $$;

-- Restore keeps history, status and timestamps. Timers kept running while the
-- visit was deleted: one that ran out returns the visit as Closed (BR-246).
create or replace function public.restore_visits(p_visit_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid; v_is_admin boolean; v_now timestamptz := now();
  r public.visits; n integer := 0; n_closed integer := 0; v_devices uuid[] := '{}';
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
  foreach d in array (select array_agg(distinct x) from unnest(v_devices) x) loop
    perform public.vc_rebuild_device_profile(d);
  end loop;
  return jsonb_build_object('restored', n, 'closed_on_restore', n_closed);
end $$;

-- Permanently deletes visits that have been in the recycle bin for 30 days.
-- The audit log keeps their history. A later visit that pointed at one of their
-- issues as "previous issue" keeps its own record; only the dangling link is
-- cleared (and audited).
create or replace function public.purge_expired_visits()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_ids uuid[]; n integer;
begin
  select array_agg(v.id) into v_ids from public.visits v
  where v.deleted_at is not null and v.deleted_at <= now() - interval '30 days';
  if v_ids is null then return 0; end if;

  update public.visit_component_issues i set previous_issue_id = null
  where i.previous_issue_id in (select x.id from public.visit_component_issues x where x.visit_id = any (v_ids))
    and not (i.visit_id = any (v_ids));
  update public.device_profiles p set source_visit_id = null where p.source_visit_id = any (v_ids);

  perform set_config('app.vc_purge', 'on', true);
  delete from public.visits v where v.id = any (v_ids);
  get diagnostics n = row_count;
  perform set_config('app.vc_purge', 'off', true);
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.vc_apply_device_profile(uuid) from public, anon, authenticated, service_role;
revoke all on function public.vc_sync_device_profile(uuid) from public, anon, authenticated, service_role;
revoke all on function public.vc_rebuild_device_profile(uuid) from public, anon, authenticated, service_role;
revoke all on function public.vc_lock_visit_for_admin(uuid) from public, anon, authenticated, service_role;
revoke all on function public.close_expired_visits() from public, anon, authenticated, service_role;
revoke all on function public.purge_expired_visits() from public, anon, authenticated, service_role;

revoke all on function public.confirm_jordan_resolution(uuid) from public, anon, service_role;
revoke all on function public.close_jordan_report(uuid) from public, anon, service_role;
revoke all on function public.administrative_close(uuid, text) from public, anon, service_role;
revoke all on function public.reopen_jordan_report(uuid) from public, anon, service_role;
revoke all on function public.soft_delete_visits(uuid[]) from public, anon, service_role;
revoke all on function public.restore_visits(uuid[]) from public, anon, service_role;
grant execute on function public.confirm_jordan_resolution(uuid) to authenticated;
grant execute on function public.close_jordan_report(uuid) to authenticated;
grant execute on function public.administrative_close(uuid, text) to authenticated;
grant execute on function public.reopen_jordan_report(uuid) to authenticated;
grant execute on function public.soft_delete_visits(uuid[]) to authenticated;
grant execute on function public.restore_visits(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Scheduled jobs
-- ---------------------------------------------------------------------------
do $jobs$
declare v_jobid bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception 'pg_cron is required for the visit timers';
  end if;
  for v_jobid in select jobid from cron.job where jobname in ('vc-close-expired-visits', 'vc-purge-expired-visits') loop
    perform cron.unschedule(v_jobid);
  end loop;
  perform cron.schedule('vc-close-expired-visits', '* * * * *', $cron$select public.close_expired_visits()$cron$);
  perform cron.schedule('vc-purge-expired-visits', '15 3 * * *', $cron$select public.purge_expired_visits()$cron$);
end
$jobs$;

commit;
