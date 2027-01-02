-- =============================================================================
-- Self-registered accounts start inactive
-- =============================================================================
-- Before: handle_new_user() gave every new login an active profile, so anyone
-- who completed public sign-up could read and add maintenance records.
-- After:
--   * a new login starts disabled (profiles.disabled_at set) unless it is
--     already confirmed when it is created;
--   * it becomes active automatically only when an administrator created it:
--     the Auth admin API confirms the address without ever sending a
--     confirmation email. The admin "Add User" screen therefore works as before;
--   * a login that confirmed itself through an emailed link, or came from an
--     external provider, stays disabled until an admin enables it on the Users
--     page.
-- Existing accounts and profiles are not touched.
-- Limit: this relies on "Confirm email" being on in the Auth settings. With it
-- off, Auth confirms public sign-ups itself and they look admin-created. Public
-- sign-up should be switched off as well; this is the second line of defence.
-- Rollback: supabase/rollbacks/20261229110000_self_registered_accounts_inactive.rollback.sql
-- =============================================================================

begin;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role, disabled_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    'user',
    case when new.email_confirmed_at is null then now() end
  )
  on conflict (id) do update set email = excluded.email, updated_at = now();
  return new;
end;
$$;

create or replace function public.activate_admin_created_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set disabled_at = null
   where id = new.id
     and disabled_at is not null;
  return null;
end;
$$;

revoke execute on function public.activate_admin_created_user() from public, anon, authenticated, service_role;

drop trigger if exists on_auth_user_admin_confirmed on auth.users;
create trigger on_auth_user_admin_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null
        and new.email_confirmed_at is not null
        and new.confirmation_sent_at is null
        and new.raw_app_meta_data->>'provider' = 'email')
  execute function public.activate_admin_created_user();

commit;
