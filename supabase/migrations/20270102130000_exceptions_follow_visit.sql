-- The 24-hour exceptions of a visit in the Recycle Bin are readable by Admins only, like everything else of that visit.
-- Rollback: supabase/rollbacks/20270102130000_exceptions_follow_visit.rollback.sql
begin;
alter policy edit_exceptions_select_admin_or_technician on public.edit_exceptions
  using (public.is_admin() or (public.is_active_user() and technician_id = (select auth.uid())
    and exists (select 1 from public.visits v where v.id = visit_id)));
commit;
