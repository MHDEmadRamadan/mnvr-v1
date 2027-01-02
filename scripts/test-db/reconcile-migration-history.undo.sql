-- Undoes reconcile-migration-history.sql on Test. Do not run it after a newer migration has been applied: that entry would be lost.
do $r$
begin
  if to_regclass('supabase_migrations.schema_migrations_before_reconcile') is null then raise exception 'Stopped: no saved list'; end if;
  delete from supabase_migrations.schema_migrations;
  insert into supabase_migrations.schema_migrations select * from supabase_migrations.schema_migrations_before_reconcile;
  drop table supabase_migrations.schema_migrations_before_reconcile;
  drop index if exists public.device_profiles_source_visit;
  alter policy profiles_update_own on public.profiles using (id = (select auth.uid())) with check (id = (select auth.uid()));
end $r$;
