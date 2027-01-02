-- A disabled user whose access token had not expired yet could still change their own display name, because
-- 20260721104301 dropped the is_active_user() check that 20260708053113 had on this policy. This restores it.
-- No data changes. Rollback: supabase/rollbacks/20270102060000_profiles_update_own_active_only.rollback.sql
alter policy profiles_update_own on public.profiles
  using (id = (select auth.uid()) and public.is_active_user())
  with check (id = (select auth.uid()) and public.is_active_user());
