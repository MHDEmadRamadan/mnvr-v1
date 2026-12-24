-- 30-day Recycle Bin retention: purge soft-deleted issues after deleted_at + 30 days.
-- Reuses existing permanently-delete orphan device/vehicle cleanup.
-- Scheduled via pg_cron (database-side; no HTTP route).
-- Index: public.issues_deleted_at_idx (partial, deleted_at IS NOT NULL) already exists.

create extension if not exists pg_cron with schema pg_catalog;

comment on column public.issues.deleted_at is
  'When set, issue is in the recycle bin (soft deleted). Rows are eligible for automatic permanent delete when deleted_at <= now() - interval ''30 days''.';

-- Internal purge: only rows that are actually in the recycle bin (deleted_at IS NOT NULL).
-- Not granted to anon/authenticated. Called by admin RPC and scheduled cleanup.
create or replace function public.purge_recycle_bin_issues(p_issue_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted_issues integer := 0;
  v_deleted_devices integer := 0;
  v_deleted_vehicles integer := 0;
  r record;
begin
  if p_issue_ids is null or cardinality(p_issue_ids) = 0 then
    return jsonb_build_object('deleted_issues', 0, 'deleted_devices', 0, 'deleted_vehicles', 0);
  end if;

  drop table if exists _maint_del_targets;
  create temp table _maint_del_targets on commit drop as
    select distinct i.device_id, d.vehicle_id
    from public.issues i
    inner join public.device d on d.id = i.device_id
    where i.id = any (p_issue_ids)
      and i.deleted_at is not null;

  delete from public.issues
  where id = any (p_issue_ids)
    and deleted_at is not null;
  get diagnostics v_deleted_issues = row_count;

  for r in select device_id from _maint_del_targets loop
    if not exists (select 1 from public.issues where device_id = r.device_id) then
      delete from public.device where id = r.device_id;
      v_deleted_devices := v_deleted_devices + 1;
    end if;
  end loop;

  for r in select distinct vehicle_id from _maint_del_targets loop
    if not exists (select 1 from public.device where vehicle_id = r.vehicle_id) then
      delete from public.vehicles where id = r.vehicle_id;
      v_deleted_vehicles := v_deleted_vehicles + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'deleted_issues', v_deleted_issues,
    'deleted_devices', v_deleted_devices,
    'deleted_vehicles', v_deleted_vehicles
  );
end;
$$;

revoke execute on function public.purge_recycle_bin_issues(uuid[]) from public, anon, authenticated;

-- Admin permanent delete: unchanged permission model; still recycle-bin only.
create or replace function public.permanently_delete_maintenance_records(p_issue_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;
  if not public.is_admin() then
    raise exception 'FORBIDDEN:Admin role required' using errcode = 'P0001';
  end if;
  if p_issue_ids is null or cardinality(p_issue_ids) = 0 then
    return jsonb_build_object('deleted_issues', 0, 'deleted_devices', 0, 'deleted_vehicles', 0);
  end if;

  if exists (
    select 1 from public.issues
    where id = any (p_issue_ids) and deleted_at is null
  ) then
    raise exception 'FORBIDDEN:Only recycle-bin issues can be permanently deleted' using errcode = 'P0001';
  end if;

  return public.purge_recycle_bin_issues(p_issue_ids);
end;
$$;

-- Restore only while inside the 30-day window. Expired rows are left for cleanup.
create or replace function public.restore_maintenance_records(p_issue_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_restored integer;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;
  if not public.is_admin() then
    raise exception 'FORBIDDEN:Admin role required' using errcode = 'P0001';
  end if;
  if p_issue_ids is null or cardinality(p_issue_ids) = 0 then
    return jsonb_build_object('restored_issues', 0);
  end if;

  update public.issues
  set deleted_at = null, deleted_by = null
  where id = any (p_issue_ids)
    and deleted_at is not null
    and deleted_at > now() - interval '30 days';

  get diagnostics v_restored = row_count;
  return jsonb_build_object('restored_issues', v_restored);
end;
$$;

-- Scheduled cleanup: permanently delete expired recycle-bin issues only.
create or replace function public.cleanup_expired_recycle_bin_issues()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
  v_purge jsonb;
  v_executed_at timestamptz := clock_timestamp();
begin
  select coalesce(array_agg(id), '{}'::uuid[])
  into v_ids
  from public.issues
  where deleted_at is not null
    and deleted_at <= now() - interval '30 days';

  v_purge := public.purge_recycle_bin_issues(v_ids);

  raise notice 'recycle_bin_cleanup executed_at=% deleted_issues=%',
    v_executed_at,
    coalesce(v_purge->>'deleted_issues', '0');

  return v_purge || jsonb_build_object('executed_at', v_executed_at);
end;
$$;

revoke execute on function public.cleanup_expired_recycle_bin_issues() from public, anon, authenticated;

comment on function public.cleanup_expired_recycle_bin_issues() is
  'Permanently deletes recycle-bin issues with deleted_at <= now() - 30 days. Idempotent. Invoked by pg_cron, not by end users.';

grant usage on schema cron to postgres;

do $jobs$
declare
  v_jobid bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception 'pg_cron is required to schedule recycle bin cleanup';
  end if;

  for v_jobid in
    select jobid from cron.job where jobname = 'cleanup-expired-recycle-bin-issues'
  loop
    perform cron.unschedule(v_jobid);
  end loop;

  perform cron.schedule(
    'cleanup-expired-recycle-bin-issues',
    '0 3 * * *',
    $cron$select public.cleanup_expired_recycle_bin_issues()$cron$
  );
end
$jobs$;
