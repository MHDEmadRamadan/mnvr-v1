begin;
alter policy edit_exceptions_select_admin_or_technician on public.edit_exceptions
  using (public.is_admin() or (public.is_active_user() and technician_id = (select auth.uid())));
commit;
