-- Rollback for 20261225100000_vc2_visit_write_rpcs.sql
-- Drops only the functions VC-2 created. Tables, data and VC-1 objects are untouched.
-- Afterwards remove the migration row if the CLI history is used:
--   delete from supabase_migrations.schema_migrations where version = '20261225100000';

begin;

drop function if exists public.grant_edit_exception(uuid);
drop function if exists public.update_visit(uuid, jsonb);
drop function if exists public.create_visit(jsonb, boolean);
drop function if exists public.vc_sync_device_profile(uuid);
drop function if exists public.vc_write_visit_sections(uuid, uuid, jsonb);
drop function if exists public.vc_vehicle_id(text, uuid, boolean);
drop function if exists public.vc_action_type_id(text);
drop function if exists public.vc_component_id(text);
drop function if exists public.vc_assert_array(jsonb, text);
drop function if exists public.vc_assert_keys(jsonb, text[], text);
drop function if exists public.vc_require_active_user();

commit;
