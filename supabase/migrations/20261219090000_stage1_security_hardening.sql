-- =============================================================================
-- Stage 1 — Security hardening (MNVR maintenance)
-- =============================================================================
-- Purpose: close the privilege and write-path findings S-1 … S-6 from
--   maintenance-discovery/implementation/IMPLEMENTATION_ASSESSMENT.md and
--   maintenance-discovery/implementation/STAGE1_SECURITY_REPORT.md.
--
-- Scope: GRANTs, RLS policies, one guard trigger. No table, column or row is
-- created, altered or deleted. No business logic changes.
-- Rollback: supabase/rollbacks/20261219090000_stage1_security_hardening.rollback.sql
--
-- Verified prerequisites (repository + live catalog, 2026-12-19):
--   * The web app never writes tables directly; all maintenance writes go
--     through SECURITY DEFINER RPCs (create/update/delete/restore/permanently
--     delete). Direct table access from the browser is SELECT only.
--   * profiles: browser code only SELECTs; admin user management uses the
--     service-role client (src/lib/supabase-admin.ts).
--   * revoke_user_sessions is called only with the service-role client
--     (src/lib/auth-admin.ts).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- S-1  profiles: users must not change role / disabled_at / permissions_version
-- -----------------------------------------------------------------------------
-- Before: authenticated (and anon) held table-wide INSERT/UPDATE/DELETE on
-- profiles, and policy profiles_update_own allowed updating any column of the
-- caller's own row, including role → self-promotion to admin.

revoke insert, update, delete, truncate, references, trigger, maintain
  on table public.profiles from anon, authenticated;

-- Users may still edit their own display name (policy profiles_update_own
-- limits the row; the column grant limits the columns).
grant update (full_name, updated_at) on table public.profiles to authenticated;

-- Defence in depth: even if a grant is re-added later by mistake, privileged
-- columns can only change through the service role / database owner, or an
-- active admin.
create or replace function public.tg_profiles_guard_privileged_columns()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if (new.role is distinct from old.role
      or new.disabled_at is distinct from old.disabled_at
      or new.permissions_version is distinct from old.permissions_version
      or new.id is distinct from old.id
      or new.email is distinct from old.email
      or new.created_at is distinct from old.created_at)
     and current_user in ('anon', 'authenticated')
     and not public.is_admin()
  then
    raise exception 'FORBIDDEN:Only an administrator can change role, status or identity fields'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.tg_profiles_guard_privileged_columns() from public, anon, authenticated;

drop trigger if exists profiles_guard_privileged_columns on public.profiles;
-- Name sorts before profiles_bump_permissions_version, so it runs first.
create trigger profiles_guard_privileged_columns
  before update on public.profiles
  for each row execute function public.tg_profiles_guard_privileged_columns();

-- -----------------------------------------------------------------------------
-- S-2  anon: no write privileges on any public table
-- -----------------------------------------------------------------------------
revoke insert, update, delete, truncate, references, trigger, maintain
  on table public.vehicles, public.device, public.device_vehicle_history,
           public.device_status, public.hardware, public.storage,
           public.replacements, public.issues
  from anon;

-- Future tables/functions created by the migration owner (postgres) in public
-- no longer grant write/MAINTAIN/execute to anon, nor write/MAINTAIN to
-- authenticated, automatically. SELECT default kept for both; new tables get
-- any further client privileges explicitly in their own migration.
alter default privileges for role postgres in schema public
  revoke insert, update, delete, truncate, references, trigger, maintain on tables from anon;
alter default privileges for role postgres in schema public
  revoke insert, update, delete, truncate, references, trigger, maintain on tables from authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon;

-- -----------------------------------------------------------------------------
-- S-3  authenticated: maintenance tables are written only through RPCs
-- -----------------------------------------------------------------------------
revoke insert, update, delete, truncate, references, trigger, maintain
  on table public.vehicles, public.device, public.device_vehicle_history,
           public.device_status, public.hardware, public.storage,
           public.replacements, public.issues
  from authenticated;

-- Direct-write policies on issues are no longer reachable; drop them so that a
-- future grant cannot silently re-open direct writes (incl. hard DELETE that
-- bypassed the 30-day recycle bin).
drop policy if exists issues_insert_authenticated on public.issues;
drop policy if exists issues_update_authenticated on public.issues;
drop policy if exists issues_delete_admin on public.issues;

-- -----------------------------------------------------------------------------
-- S-5 / S-6  function EXECUTE: only intended RPCs are callable by clients
-- -----------------------------------------------------------------------------
-- Functions get EXECUTE for PUBLIC by default; remove that and the explicit
-- anon/authenticated grants, then re-grant only what the app calls (directly or
-- from SECURITY INVOKER functions / RLS policies).
revoke execute on all functions in schema public from public, anon, authenticated;

-- Used by RLS policies (evaluated as the calling role).
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Issues list / filters / KPIs (SECURITY INVOKER; they call the helpers below).
grant execute on function public.page_filtered_issues(jsonb, integer, integer, text, boolean) to authenticated;
grant execute on function public.count_filtered_issues(jsonb) to authenticated;
grant execute on function public.issue_dashboard_kpis(jsonb) to authenticated;
grant execute on function public.get_field_suggestion_values(text, jsonb) to authenticated;
grant execute on function public.escape_ilike_pattern(text) to authenticated;
grant execute on function public.text_filter_matches(text, jsonb) to authenticated;
grant execute on function public.exact_text_filter_matches(text, jsonb) to authenticated;
grant execute on function public.jsonb_filter_present(jsonb) to authenticated;

-- Maintenance write RPCs (SECURITY DEFINER; check auth / admin inside).
grant execute on function public.create_maintenance_record(jsonb) to authenticated;
grant execute on function public.update_maintenance_record(jsonb) to authenticated;
grant execute on function public.delete_maintenance_records(uuid[]) to authenticated;
grant execute on function public.restore_maintenance_records(uuid[]) to authenticated;
grant execute on function public.permanently_delete_maintenance_records(uuid[]) to authenticated;

-- Deliberately NOT granted to anon/authenticated (service role / owner only):
--   record_device_vehicle_assignment, refresh_issue_repeat_count_for_pair,
--   issue_pair_keys_from_issue, issue_vehicle_id_at   (internal helpers; the
--     first two are SECURITY DEFINER writers that bypassed RLS)
--   revoke_user_sessions  (SECURITY DEFINER, no admin check inside; any user
--     could end any other user's sessions — called only by the service role)
--   report_metrics        (unused by the app; drop remains pending, see
--     20260813170805_drop_report_metrics.sql)
--   purge_recycle_bin_issues, cleanup_expired_recycle_bin_issues, handle_new_user,
--   trigger functions (triggers fire regardless of EXECUTE privilege).

-- service_role keeps its explicit EXECUTE from the default ACL; re-assert for
-- the functions the server-side code calls.
grant execute on function public.revoke_user_sessions(uuid) to service_role;

commit;
