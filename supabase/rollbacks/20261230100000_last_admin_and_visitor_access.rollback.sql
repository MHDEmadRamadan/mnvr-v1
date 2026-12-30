-- ROLLBACK for 20261230100000_last_admin_and_visitor_access.sql
-- anon gets SELECT back on every table except audit_log, which never had it.
begin;

drop trigger if exists profiles_keep_active_admin_update on public.profiles;
drop trigger if exists profiles_keep_active_admin_delete on public.profiles;
drop function if exists public.tg_profiles_keep_active_admin();

grant select on all tables in schema public to anon;
do $$
begin
  if to_regclass('public.audit_log') is not null then
    execute 'revoke all on table public.audit_log from anon';
  end if;
end $$;
alter default privileges for role postgres in schema public
  grant select on tables to anon;

alter function public.jsonb_filter_present(jsonb) reset search_path;

commit;
