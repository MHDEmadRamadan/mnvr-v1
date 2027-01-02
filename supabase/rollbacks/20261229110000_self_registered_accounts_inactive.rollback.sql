-- ROLLBACK for 20261229110000_self_registered_accounts_inactive.sql
-- WARNING: self-registered accounts become active at once again.
-- Accounts that are disabled at that moment stay disabled.
begin;

drop trigger if exists on_auth_user_admin_confirmed on auth.users;
drop function if exists public.activate_admin_created_user();

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''), 'user')
  on conflict (id) do update set email = excluded.email, updated_at = now();
  return new;
end; $function$;

commit;
