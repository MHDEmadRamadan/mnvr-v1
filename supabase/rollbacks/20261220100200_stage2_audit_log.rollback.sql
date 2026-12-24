-- Rollback for 20261220100200_stage2_audit_log.sql
-- WARNING: dropping public.audit_log DESTROYS recorded audit history.
-- Use this full rollback only while the log holds test data. Once it holds
-- real entries, use the "disable only" variant at the bottom instead, which
-- stops logging but keeps the table and its history.
-- On hosted, also: delete from supabase_migrations.schema_migrations where version = '20261220100200';

begin;

drop trigger if exists audit_row on public.issues;
drop trigger if exists audit_row on public.device;
drop trigger if exists audit_row on public.vehicles;
drop trigger if exists audit_row on public.device_vehicle_history;
drop trigger if exists audit_row on public.device_status;
drop trigger if exists audit_row on public.hardware;
drop trigger if exists audit_row on public.storage;
drop trigger if exists audit_row on public.replacements;
drop trigger if exists audit_row on public.profiles;
drop function if exists public.tg_audit_row();

drop table if exists public.audit_log;   -- also drops its policy, indexes and immutability triggers
drop function if exists public.tg_audit_log_immutable();

commit;

-- "Disable only" variant (keeps history):
--   begin;
--   drop trigger if exists audit_row on public.issues;   -- ... and the other 8 tables
--   drop function if exists public.tg_audit_row();
--   commit;
