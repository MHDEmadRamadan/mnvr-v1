-- D-1 (approved 2026-12-22, local only): admin user-management writes go
-- through database functions that verify the caller themselves.
--
-- Each function:
--   * takes the caller's identity only from the verified JWT (auth.uid());
--     no admin id is accepted as a parameter;
--   * re-checks on every call that the caller is an active admin
--     (profiles.role = 'admin' and disabled_at is null), so disabled or
--     demoted admins are refused even with a still-valid token;
--   * is SECURITY DEFINER with an empty search_path and fully qualified names;
--   * is executable by `authenticated` only (not PUBLIC, anon or service_role:
--     service_role has no auth.uid(), so it could never pass the check anyway).
--
-- Because the profile writes now run inside the admin's own request, the A-10
-- audit trigger records the real admin as actor_id with actor_is_admin = true.
--
-- Auth-server operations (create the login, set a password, ban/unban, revoke
-- sessions) still need the GoTrue admin API / service role. The API routes call
-- these functions first, so the database authorises every operation before the
-- service role is used.
--
-- Rollback: supabase/rollbacks/20261222090000_d1_admin_user_management_rpcs.rollback.sql

begin;

-- ---------------------------------------------------------------------------
-- Guard: returns the caller's id if they are an active admin, otherwise raises.
-- ---------------------------------------------------------------------------
create or replace function public.admin_require_active_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'AUTH:Not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = v_actor and p.role = 'admin' and p.disabled_at is null
  ) then
    raise exception 'FORBIDDEN:Active administrator required' using errcode = '42501';
  end if;
  return v_actor;
end;
$$;

-- ---------------------------------------------------------------------------
-- Create: set name and role on the profile of a login the route has just
-- created through the Auth admin API. Email comes from auth.users, never from
-- the client.
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_user_profile(
  p_user_id   uuid,
  p_full_name text,
  p_role      text
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_row   public.profiles;
begin
  perform public.admin_require_active_admin();

  if p_user_id is null then
    raise exception 'VALIDATION:User id is required' using errcode = 'P0001';
  end if;
  if p_role is null or p_role not in ('admin', 'user') then
    raise exception 'VALIDATION:Role must be admin or user' using errcode = 'P0001';
  end if;

  select u.email into v_email from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'NOT_FOUND:User not found' using errcode = 'P0001';
  end if;

  insert into public.profiles as p (id, email, full_name, role, updated_at)
  values (p_user_id, lower(v_email), coalesce(btrim(p_full_name), ''), p_role::public.user_role, now())
  on conflict (id) do update
    set full_name  = excluded.full_name,
        role       = excluded.role,
        updated_at = excluded.updated_at
  returning p.* into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Update: name, role and/or disabled flag. Null parameters are left unchanged.
-- Same semantics as the previous route: disabling sets disabled_at to now(),
-- enabling clears it. permissions_version is bumped by the existing
-- profiles_bump_permissions_version trigger when role or disabled_at changes.
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_user(
  p_user_id   uuid,
  p_full_name text    default null,
  p_role      text    default null,
  p_disabled  boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.profiles;
  v_after  public.profiles;
begin
  perform public.admin_require_active_admin();

  if p_user_id is null then
    raise exception 'VALIDATION:User id is required' using errcode = 'P0001';
  end if;
  if p_role is not null and p_role not in ('admin', 'user') then
    raise exception 'VALIDATION:Role must be admin or user' using errcode = 'P0001';
  end if;

  select * into v_before from public.profiles p where p.id = p_user_id for update;
  if not found then
    raise exception 'NOT_FOUND:User not found' using errcode = 'P0001';
  end if;

  update public.profiles p
     set full_name   = case when p_full_name is null then p.full_name else btrim(p_full_name) end,
         role        = case when p_role is null then p.role else p_role::public.user_role end,
         disabled_at = case when p_disabled is null then p.disabled_at
                            when p_disabled then now()
                            else null end,
         updated_at  = now()
   where p.id = p_user_id
  returning p.* into v_after;

  return jsonb_build_object(
    'profile', to_jsonb(v_after),
    'role_changed', p_role is not null and v_before.role is distinct from v_after.role,
    'disabled_changed', p_disabled is not null
                        and (v_before.disabled_at is not null) is distinct from (v_after.disabled_at is not null)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Password reset: authorise and record the reset before the route sets the new
-- password through the Auth admin API. Bumps permissions_version (as the
-- previous route did) so cached sessions re-check permissions.
-- ---------------------------------------------------------------------------
create or replace function public.admin_record_password_reset(p_user_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.profiles;
begin
  perform public.admin_require_active_admin();

  if p_user_id is null then
    raise exception 'VALIDATION:User id is required' using errcode = 'P0001';
  end if;

  update public.profiles p
     set permissions_version = coalesce(p.permissions_version, 1) + 1,
         updated_at = now()
   where p.id = p_user_id
  returning p.* into v_row;

  if not found then
    raise exception 'NOT_FOUND:User not found' using errcode = 'P0001';
  end if;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: authenticated only (the functions themselves check admin).
-- ---------------------------------------------------------------------------
revoke all on function public.admin_require_active_admin()                       from public, anon, service_role;
revoke all on function public.admin_create_user_profile(uuid, text, text)        from public, anon, service_role;
revoke all on function public.admin_update_user(uuid, text, text, boolean)       from public, anon, service_role;
revoke all on function public.admin_record_password_reset(uuid)                  from public, anon, service_role;
grant execute on function public.admin_require_active_admin()                    to authenticated;
grant execute on function public.admin_create_user_profile(uuid, text, text)     to authenticated;
grant execute on function public.admin_update_user(uuid, text, text, boolean)    to authenticated;
grant execute on function public.admin_record_password_reset(uuid)               to authenticated;

commit;
