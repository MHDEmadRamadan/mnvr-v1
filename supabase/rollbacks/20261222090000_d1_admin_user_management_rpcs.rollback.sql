-- Rollback for 20261222090000_d1_admin_user_management_rpcs.sql
-- Removes the four D-1 functions. Restore the previous API route code at the
-- same time (the routes call these functions). Audit entries already written
-- are kept.
begin;
drop function if exists public.admin_record_password_reset(uuid);
drop function if exists public.admin_update_user(uuid, text, text, boolean);
drop function if exists public.admin_create_user_profile(uuid, text, text);
drop function if exists public.admin_require_active_admin();
commit;
