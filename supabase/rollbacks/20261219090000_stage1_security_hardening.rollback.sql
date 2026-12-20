-- =============================================================================
-- ROLLBACK for 20261219090000_stage1_security_hardening.sql
-- =============================================================================
-- Restores the exact grants, policies and triggers captured before Stage 1
-- (local replica of the hosted schema, verified identical, 2026-12-19).
-- WARNING: running this re-opens the security findings S-1 … S-6.
-- After running it on a hosted project, also delete the migration version from
-- supabase_migrations.schema_migrations (version '20261219090000') so the CLI
-- history matches, or re-apply the migration later.
-- =============================================================================

begin;

-- S-1 profiles
drop trigger if exists profiles_guard_privileged_columns on public.profiles;
drop function if exists public.tg_profiles_guard_privileged_columns();
revoke update (full_name, updated_at) on table public.profiles from authenticated;
grant select, insert, update, delete, truncate, references, trigger, maintain
  on table public.profiles to anon, authenticated;

-- S-2 / S-3 table privileges (previously full privileges for anon and authenticated)
grant select, insert, update, delete, truncate, references, trigger, maintain
  on table public.vehicles, public.device, public.device_vehicle_history,
           public.device_status, public.hardware, public.storage,
           public.replacements, public.issues
  to anon, authenticated;

alter default privileges for role postgres in schema public
  grant insert, update, delete, truncate, references, trigger, maintain on tables to anon;
alter default privileges for role postgres in schema public
  grant insert, update, delete, truncate, references, trigger, maintain on tables to authenticated;
alter default privileges for role postgres in schema public
  grant execute on functions to anon;

-- issues policies, exactly as before
drop policy if exists issues_insert_authenticated on public.issues;
create policy issues_insert_authenticated on public.issues
  for insert to authenticated with check (public.is_active_user());
drop policy if exists issues_update_authenticated on public.issues;
create policy issues_update_authenticated on public.issues
  for update to authenticated using (public.is_active_user()) with check (public.is_active_user());
drop policy if exists issues_delete_admin on public.issues;
create policy issues_delete_admin on public.issues
  for delete to authenticated using (public.is_admin());

-- S-5 / S-6 function EXECUTE, exactly as before

revoke execute on function public.create_maintenance_record(jsonb) from public, anon, authenticated;
grant execute on function public.create_maintenance_record(jsonb) to authenticated, service_role;
revoke execute on function public.delete_maintenance_records(uuid[]) from public, anon, authenticated;
grant execute on function public.delete_maintenance_records(uuid[]) to authenticated, service_role;
revoke execute on function public.update_maintenance_record(jsonb) from public, anon, authenticated;
grant execute on function public.update_maintenance_record(jsonb) to authenticated, service_role;
revoke execute on function public.record_device_vehicle_assignment(uuid,uuid) from public, anon, authenticated;
grant execute on function public.record_device_vehicle_assignment(uuid,uuid) to authenticated, service_role;
revoke execute on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated, service_role;
revoke execute on function public.is_active_user() from public, anon, authenticated;
grant execute on function public.is_active_user() to authenticated, service_role;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to service_role;
revoke execute on function public.bump_profile_permissions_version() from public, anon, authenticated;
grant execute on function public.bump_profile_permissions_version() to public, anon, authenticated, service_role;
revoke execute on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to authenticated, service_role;
revoke execute on function public.escape_ilike_pattern(text) from public, anon, authenticated;
grant execute on function public.escape_ilike_pattern(text) to public, anon, authenticated, service_role;
revoke execute on function public.page_filtered_issues(jsonb,integer,integer,text,boolean) from public, anon, authenticated;
grant execute on function public.page_filtered_issues(jsonb,integer,integer,text,boolean) to public, anon, authenticated, service_role;
revoke execute on function public.count_filtered_issues(jsonb) from public, anon, authenticated;
grant execute on function public.count_filtered_issues(jsonb) to public, anon, authenticated, service_role;
revoke execute on function public.text_filter_matches(text,jsonb) from public, anon, authenticated;
grant execute on function public.text_filter_matches(text,jsonb) to public, anon, authenticated, service_role;
revoke execute on function public.tg_issues_touch_edited_at() from public, anon, authenticated;
grant execute on function public.tg_issues_touch_edited_at() to public, anon, authenticated, service_role;
revoke execute on function public.jsonb_filter_present(jsonb) from public, anon, authenticated;
grant execute on function public.jsonb_filter_present(jsonb) to public, anon, authenticated, service_role;
revoke execute on function public.issue_vehicle_id_at(uuid,timestamp with time zone,uuid) from public, anon, authenticated;
grant execute on function public.issue_vehicle_id_at(uuid,timestamp with time zone,uuid) to public, anon, authenticated, service_role;
revoke execute on function public.refresh_issue_repeat_count_for_pair(uuid,text) from public, anon, authenticated;
grant execute on function public.refresh_issue_repeat_count_for_pair(uuid,text) to authenticated, service_role;
revoke execute on function public.issue_pair_keys_from_issue(uuid,timestamp with time zone) from public, anon, authenticated;
grant execute on function public.issue_pair_keys_from_issue(uuid,timestamp with time zone) to authenticated, service_role;
revoke execute on function public.set_issue_repeat_count_after_insert() from public, anon, authenticated;
grant execute on function public.set_issue_repeat_count_after_insert() to authenticated, service_role;
revoke execute on function public.set_issue_repeat_count_after_delete() from public, anon, authenticated;
grant execute on function public.set_issue_repeat_count_after_delete() to authenticated, service_role;
revoke execute on function public.issue_dashboard_kpis(jsonb) from public, anon, authenticated;
grant execute on function public.issue_dashboard_kpis(jsonb) to public, anon, authenticated, service_role;
revoke execute on function public.set_issue_repeat_count_after_soft_delete() from public, anon, authenticated;
grant execute on function public.set_issue_repeat_count_after_soft_delete() to authenticated, service_role;
revoke execute on function public.restore_maintenance_records(uuid[]) from public, anon, authenticated;
grant execute on function public.restore_maintenance_records(uuid[]) to authenticated, service_role;
revoke execute on function public.permanently_delete_maintenance_records(uuid[]) from public, anon, authenticated;
grant execute on function public.permanently_delete_maintenance_records(uuid[]) to authenticated, service_role;
revoke execute on function public.exact_text_filter_matches(text,jsonb) from public, anon, authenticated;
grant execute on function public.exact_text_filter_matches(text,jsonb) to public, anon, authenticated, service_role;
revoke execute on function public.get_field_suggestion_values(text,jsonb) from public, anon, authenticated;
grant execute on function public.get_field_suggestion_values(text,jsonb) to public, anon, authenticated, service_role;
revoke execute on function public.purge_recycle_bin_issues(uuid[]) from public, anon, authenticated;
grant execute on function public.purge_recycle_bin_issues(uuid[]) to service_role;
revoke execute on function public.cleanup_expired_recycle_bin_issues() from public, anon, authenticated;
grant execute on function public.cleanup_expired_recycle_bin_issues() to service_role;

-- report_metrics exists on the hosted project only (its drop migration is pending).
-- Its original ACL is DERIVED, not observed: replaying 20260729130000_report_metrics_rpc.sql
-- locally under the original default privileges gives
--   {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
-- Confirm with a read-only query on hosted before deploying Stage 1:
--   select proacl from pg_proc where oid = 'public.report_metrics(jsonb, integer)'::regprocedure;
do $$
begin
  if to_regprocedure('public.report_metrics(jsonb, integer)') is not null then
    execute 'grant execute on function public.report_metrics(jsonb, integer) to public, anon, authenticated, service_role';
  end if;
end $$;

commit;
