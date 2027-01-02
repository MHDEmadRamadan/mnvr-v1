-- Rollback for 20261225120000_vc3b_jordan_report_updates.sql (drops the one new function).
--   delete from supabase_migrations.schema_migrations where version = '20261225120000';
begin;
drop function if exists public.add_jordan_report_update(uuid, text);
commit;
