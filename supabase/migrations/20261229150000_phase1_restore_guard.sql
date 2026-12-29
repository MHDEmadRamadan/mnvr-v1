-- Phase 1, guard 2: an old migration or rollback script cannot bring back the save functions that
-- overwrote readings, or remove the links that keep readings with their record.
-- The database owner can still switch this off on purpose:
--   drop event trigger phase1_block_old_functions; drop event trigger phase1_block_link_removal;
begin;

create or replace function public.phase1_block_old_functions()
returns event_trigger language plpgsql set search_path to 'public' as $$
declare
  c record;
begin
  for c in select objid from pg_event_trigger_ddl_commands() where classid = 'pg_proc'::regclass loop
    if exists (
      select 1 from pg_proc p
      where p.oid = c.objid and p.pronamespace = 'public'::regnamespace
        and ((p.proname in ('create_maintenance_record', 'update_maintenance_record') and p.prosrc not like '%phase1:independent-readings%')
          or (p.proname in ('phase1_guard_reading', 'phase1_guard_issue_vehicle') and p.prosrc not like '%PROTECTED:%'))
    ) then
      raise exception 'PROTECTED:This script would restore a save function that overwrites earlier readings. Nothing was applied. Roll back the application only.';
    end if;
  end loop;
end;
$$;

create or replace function public.phase1_block_link_removal()
returns event_trigger language plpgsql set search_path to 'public' as $$
declare
  o record;
begin
  for o in select object_type, object_identity from pg_event_trigger_dropped_objects() loop
    if (o.object_type = 'table column' and o.object_identity in (
          'public.issues.vehicle_id', 'public.device_status.issue_id', 'public.hardware.issue_id',
          'public.storage.issue_id', 'public.replacements.issue_id'))
       or (o.object_type = 'trigger' and o.object_identity like 'phase1_guard on public.%')
       or (o.object_type = 'function' and o.object_identity like 'public.phase1_guard_%') then
      raise exception 'PROTECTED:This script would remove % %, which keeps earlier readings with their record. Nothing was applied.', o.object_type, o.object_identity;
    end if;
  end loop;
end;
$$;

revoke all on function public.phase1_block_old_functions(), public.phase1_block_link_removal() from public, anon, authenticated;

drop event trigger if exists phase1_block_old_functions;
create event trigger phase1_block_old_functions on ddl_command_end
  when tag in ('CREATE FUNCTION', 'ALTER FUNCTION')
  execute function public.phase1_block_old_functions();

drop event trigger if exists phase1_block_link_removal;
create event trigger phase1_block_link_removal on sql_drop
  execute function public.phase1_block_link_removal();

commit;
