-- =============================================================================
-- Keep one active admin, and give visitors no table access
-- =============================================================================
-- 1. The last active admin cannot be demoted, disabled or deleted, by any path
--    (Users page, service role, dashboard). Before: an admin could demote or
--    disable the only active admin, themselves included, and nobody could then
--    manage users. Admins can still change each other while one remains.
-- 2. anon (a visitor who is not signed in) no longer holds SELECT on any table
--    or view in public, now or for new tables. Row level security already
--    returned no rows; this removes the reliance on it alone.
-- 3. jsonb_filter_present gets a fixed search_path like every other function.
-- No row is changed.
-- Rollback: supabase/rollbacks/20261230100000_last_admin_and_visitor_access.rollback.sql
-- =============================================================================

begin;

create or replace function public.tg_profiles_keep_active_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serialise admin removals, so two admins cannot remove each other at once.
  perform pg_advisory_xact_lock(hashtext('public.profiles:last_active_admin'));

  if not exists (
    select 1 from public.profiles p
    where p.id <> old.id and p.role = 'admin' and p.disabled_at is null
  ) then
    raise exception 'VALIDATION:At least one active administrator must remain'
      using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke execute on function public.tg_profiles_keep_active_admin() from public, anon, authenticated, service_role;

drop trigger if exists profiles_keep_active_admin_update on public.profiles;
create trigger profiles_keep_active_admin_update
  before update on public.profiles
  for each row
  when (old.role = 'admin' and old.disabled_at is null
        and (new.role is distinct from 'admin' or new.disabled_at is not null))
  execute function public.tg_profiles_keep_active_admin();

drop trigger if exists profiles_keep_active_admin_delete on public.profiles;
create trigger profiles_keep_active_admin_delete
  before delete on public.profiles
  for each row
  when (old.role = 'admin' and old.disabled_at is null)
  execute function public.tg_profiles_keep_active_admin();

revoke select on all tables in schema public from anon;
alter default privileges for role postgres in schema public
  revoke select on tables from anon;

alter function public.jsonb_filter_present(jsonb) set search_path = public;

commit;
