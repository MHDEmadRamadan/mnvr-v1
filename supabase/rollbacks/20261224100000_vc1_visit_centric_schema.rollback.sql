-- Rollback for 20261224100000_vc1_visit_centric_schema.sql
-- Drops only the new visit-centric objects (none hold legacy data) and restores
-- the Stage 2 definition of tg_audit_row. Audit entries already written for the
-- new tables stay in audit_log.
begin;

drop table if exists
  public.edit_exceptions, public.visit_status_events, public.jordan_report_updates, public.jordan_reports,
  public.visit_replacements, public.visit_repaired_components, public.visit_actions,
  public.visit_component_issues, public.device_profiles, public.visit_storage_readings,
  public.visit_snapshots, public.visits, public.device_vehicle_assignments, public.mnvr_devices,
  public.fleet_vehicles, public.action_types, public.device_condition_types, public.components,
  public.visit_locations, public.customers, public.vehicle_types;

drop function if exists public.tg_vc_edit_exception_rules();
drop function if exists public.tg_vc_jordan_visit_only();
drop function if exists public.tg_vc_replacement_rules();
drop function if exists public.tg_vc_action_rules();
drop function if exists public.tg_vc_issue_slot();
drop function if exists public.tg_visits_immutable_fields();
drop function if exists public.tg_vc_append_only();

-- Stage 2 (20261220100200) definition of the audit writer.
create or replace function public.tg_audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old     jsonb;
  v_new     jsonb;
  v_row     jsonb;
  v_fields  text[];
  v_old_out jsonb;
  v_new_out jsonb;
  v_actor   uuid;
  v_claims  jsonb;
  v_record  uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  v_row := coalesce(v_new, v_old);

  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key),
           jsonb_object_agg(n.key, v_old -> n.key),
           jsonb_object_agg(n.key, n.value)
      into v_fields, v_old_out, v_new_out
    from jsonb_each(v_new) n
    where (v_old -> n.key) is distinct from n.value;

    if v_fields is null then
      return null;  -- no field changed: nothing to record
    end if;
  elsif tg_op = 'INSERT' then
    v_new_out := v_new;
  else
    v_old_out := v_old;
  end if;

  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := null;
  end;
  v_actor := auth.uid();

  begin
    v_record := (v_row ->> 'id')::uuid;
  exception when others then
    v_record := null;
  end;

  insert into public.audit_log (
    action, table_name, record_id, visit_id,
    actor_id, actor_role, actor_is_admin,
    request_method, request_path,
    changed_fields, old_values, new_values
  ) values (
    tg_op, tg_table_name, v_record,
    case when tg_table_name = 'issues' then v_record end,
    v_actor,
    v_claims ->> 'role',
    coalesce((select p.role = 'admin' and p.disabled_at is null
              from public.profiles p where p.id = v_actor), false),
    nullif(current_setting('request.method', true), ''),
    nullif(current_setting('request.path', true), ''),
    v_fields, v_old_out, v_new_out
  );

  return null;  -- AFTER trigger
end;
$$;
revoke execute on function public.tg_audit_row() from public, anon, authenticated, service_role;

commit;
