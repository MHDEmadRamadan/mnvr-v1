-- VC-2 tests: create_visit, update_visit, grant_edit_exception.
-- Calls run as the real client role (set local role authenticated + JWT claims),
-- inside one transaction that is rolled back. Deadlines are tested by moving a
-- visit's or an exception's timestamps into the past with the guard triggers
-- switched off for that one statement (test harness only, rolled back).
-- Needs the local test users: test.tech1, test.tech2 (role user), test.admin
-- (role admin).
-- Usage: psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f scripts/security/vc2-visit-rpc-test.sql

begin;

create temp table t_result (id text, description text, pass boolean, detail text);
create temp table t_var (k text primary key, v jsonb);
grant all on t_result, t_var to public;

create function pg_temp.must_fail(p_id text, p_desc text, p_sql text, p_expect text default null) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into t_result values (p_id, p_desc, p_expect is null or sqlerrm like p_expect || '%', left(sqlerrm, 100));
    return;
  end;
  insert into t_result values (p_id, p_desc, false, 'statement succeeded');
end $$;

create function pg_temp.must_pass(p_id text, p_desc text, p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into t_result values (p_id, p_desc, false, sqlstate || ' ' || left(sqlerrm, 100));
    return;
  end;
  insert into t_result values (p_id, p_desc, true, null);
end $$;

create function pg_temp.check(p_id text, p_desc text, p_ok boolean, p_detail text default null) returns void
language sql as $$ insert into t_result values (p_id, p_desc, coalesce(p_ok, false), p_detail) $$;

create function pg_temp.v(p_k text) returns jsonb language sql stable as $$ select v from t_var where k = p_k $$;
create function pg_temp.vid(p_k text) returns uuid language sql stable as $$ select (v ->> 'visit_id')::uuid from t_var where k = p_k $$;

grant execute on function pg_temp.must_fail(text, text, text, text), pg_temp.must_pass(text, text, text),
  pg_temp.check(text, text, boolean, text), pg_temp.v(text), pg_temp.vid(text) to public;

-- A disabled technician for the "valid token, disabled account" case (rolled back)
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('00000000-0000-4000-8000-0000000000d0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'test.vc.disabled.tech@example.invalid', '', now(), now(), now());
update public.profiles set disabled_at = now() where id = '00000000-0000-4000-8000-0000000000d0';

create temp table fx as
select
  (select id from public.profiles where email = 'test.tech1@example.invalid') as tech1,
  (select id from public.profiles where email = 'test.tech2@example.invalid') as tech2,
  (select id from public.profiles where email = 'test.admin@example.invalid') as admin,
  (select id from public.profiles where disabled_at is not null and role = 'user' limit 1) as disabled_user;
grant select on fx to public;

select pg_temp.check('F0', 'fixtures present (test users)',
  tech1 is not null and tech2 is not null and admin is not null and disabled_user is not null) from fx;

-- Visit payloads used below
insert into t_var values ('p_v1', jsonb_build_object(
  'imei', 'TEST-VC2-IMEI-0001', 'is_jordan', false, 'vehicle_number', 'TEST-VC2-CAR-1',
  'general_note', 'first visit',
  'snapshot', jsonb_build_object('platform', 'V2', 'motherboard_model', 'MB-A', 'motherboard_serial', 'MBS-1',
                                 'pmm_serial', 'PMM-1', 'sim_number', 'SIM-1', 'software_version', 'SW-1'),
  'storage', jsonb_build_array(jsonb_build_object('drive_role', 'os', 'drive_type', 'ssd', 'model', 'SSD-A',
                                 'serial_number', 'SSDS-1', 'power_on_hours', 1200)),
  'issues', jsonb_build_array(
     jsonb_build_object('component', 'motherboard', 'issue', 'no boot'),
     jsonb_build_object('component', 'ssd_storage', 'issue_slot', 'ssd', 'issue', 'bad sectors'),
     jsonb_build_object('component', 'ssd_storage', 'issue_slot', 'partition', 'affected_partition', 'sda6',
                        'partition_condition', 'Full')),
  'actions', jsonb_build_array(jsonb_build_object('action', 'component_replaced'),
                               jsonb_build_object('action', 'pmm_firmware_updated', 'firmware_before', '1.0', 'firmware_after', '1.1')),
  'replacements', jsonb_build_array(
     jsonb_build_object('replacement_kind', 'component', 'component', 'motherboard', 'part_condition', 'new',
                        'new_part_model', 'MB-B', 'new_serial', 'MBS-2'),
     jsonb_build_object('replacement_kind', 'component', 'component', 'sim_modem', 'new_sim_number', 'SIM-2'))));

-- ===========================================================================
-- Unknown IMEI, create, duplicates (decision F, BR-117)
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;

select pg_temp.must_fail('C1', 'unknown IMEI without confirmation is refused with UNKNOWN_IMEI',
  $q$ select public.create_visit(pg_temp.v('p_v1'), false) $q$, 'UNKNOWN_IMEI:');
select pg_temp.check('C2', 'refused unknown IMEI created no device',
  not exists (select 1 from public.mnvr_devices where lower(imei) = 'test-vc2-imei-0001'));
select pg_temp.must_fail('C3', 'IMEI is mandatory',
  $q$ select public.create_visit('{"is_jordan": false}'::jsonb, true) $q$, 'VALIDATION:Device IMEI is required');
select pg_temp.must_fail('C4', 'Jordan Team informed must be answered',
  $q$ select public.create_visit('{"imei": "TEST-VC2-IMEI-0001"}'::jsonb, true) $q$, 'VALIDATION:Jordan');
select pg_temp.must_fail('C5', 'unknown field is refused (no silent ignore)',
  $q$ select public.create_visit('{"imei": "TEST-VC2-IMEI-0001", "is_jordan": false, "technician_id": "00000000-0000-0000-0000-000000000000"}'::jsonb, true) $q$,
  'VALIDATION:Unknown field');
select pg_temp.must_fail('C6', 'technician cannot create test data',
  $q$ select public.create_visit('{"imei": "TEST-VC2-IMEI-0001", "is_jordan": false, "is_test_data": true}'::jsonb, true) $q$,
  'FORBIDDEN:');

insert into t_var select 'v1', public.create_visit(pg_temp.v('p_v1'), true);
select pg_temp.check('C7', 'confirmed unknown IMEI creates the device and the visit',
  (pg_temp.v('v1') ->> 'device_created')::boolean and pg_temp.vid('v1') is not null, pg_temp.v('v1')::text);
reset role;

select pg_temp.check('C8', 'Normal first Save: Resolved, window = first Save + 24 h, technician = caller',
  status = 'resolved' and edit_window_ends_at = first_saved_at + interval '24 hours' and technician_id = (select tech1 from fx)
  and monitoring_ends_at is null and resolved_by = technician_id, status)
from public.visits where id = pg_temp.vid('v1');
select pg_temp.check('C9', 'first_save status event recorded with the actor',
  exists (select 1 from public.visit_status_events where visit_id = pg_temp.vid('v1') and event_kind = 'first_save'
          and to_status = 'resolved' and actor_id = (select tech1 from fx)));
select pg_temp.check('C10', 'snapshot, storage, issues, actions and replacements saved on the visit',
  (select count(*) from public.visit_snapshots where visit_id = pg_temp.vid('v1')) = 1
  and (select count(*) from public.visit_storage_readings where visit_id = pg_temp.vid('v1')) = 1
  and (select count(*) from public.visit_component_issues where visit_id = pg_temp.vid('v1')) = 3
  and (select count(*) from public.visit_actions where visit_id = pg_temp.vid('v1')) = 2
  and (select count(*) from public.visit_replacements where visit_id = pg_temp.vid('v1')) = 2);
select pg_temp.check('C11', 'a reading that was not sent stays NULL (Not Recorded), nothing invented',
  s.screen_status is null and s.pmm_hw_revision is null and r.disk_health is null and r.power_cycles is null
  and not exists (select 1 from public.visit_storage_readings where visit_id = s.visit_id and drive_role = 'recording'))
from public.visit_snapshots s join public.visit_storage_readings r on r.visit_id = s.visit_id
where s.visit_id = pg_temp.vid('v1');
select pg_temp.check('C12', 'Device Profile built from the new (latest) visit, with replaced parts and new firmware',
  p.source_visit_id = pg_temp.vid('v1') and p.motherboard_model = 'MB-B' and p.motherboard_serial = 'MBS-2'
  and p.sim_number = 'SIM-2' and p.pmm_firmware = '1.1' and p.os_drive_serial = 'SSDS-1' and p.platform = 'V2',
  row_to_json(p)::text)
from public.device_profiles p where p.device_id = (pg_temp.v('v1') ->> 'device_id')::uuid;
select pg_temp.check('C13', 'vehicle created from the number; current assignment not touched (K-5)',
  exists (select 1 from public.fleet_vehicles where vehicle_number = 'TEST-VC2-CAR-1')
  and not exists (select 1 from public.device_vehicle_assignments where device_id = (pg_temp.v('v1') ->> 'device_id')::uuid));

-- Same IMEI again with different case and spaces, confirmed: no duplicate device
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'v2', public.create_visit(jsonb_build_object(
  'imei', '  test-vc2-imei-0001 ', 'is_jordan', false, 'vehicle_number', 'test-vc2-car-1 ',
  'snapshot', jsonb_build_object('platform', 'V2', 'motherboard_model', 'MB-B', 'software_version', 'SW-2')), true);
reset role;
select pg_temp.check('C14', 'known IMEI (other case/spaces) reuses the device, no duplicate',
  (select count(*) from public.mnvr_devices where lower(btrim(imei)) = 'test-vc2-imei-0001') = 1
  and not (pg_temp.v('v2') ->> 'device_created')::boolean
  and (pg_temp.v('v2') ->> 'device_id') = (pg_temp.v('v1') ->> 'device_id'));
select pg_temp.check('C15', 'same vehicle number (other case/spaces) reuses the vehicle',
  (select count(*) from public.fleet_vehicles where upper(btrim(vehicle_number)) = 'TEST-VC2-CAR-1') = 1);
select pg_temp.must_fail('C16', 'duplicate IMEI cannot be inserted directly even by the owner role',
  $q$ insert into public.mnvr_devices (imei) values ('TEST-VC2-IMEI-0001') $q$);

-- Scenario 1: creating visit 2 did not change visit 1
select pg_temp.check('S1', 'new visit did not change the previous visit''s snapshot or readings',
  s.motherboard_model = 'MB-A' and s.software_version = 'SW-1' and s.motherboard_serial = 'MBS-1'
  and (select serial_number from public.visit_storage_readings where visit_id = s.visit_id and drive_role = 'os') = 'SSDS-1')
from public.visit_snapshots s where s.visit_id = pg_temp.vid('v1');
select pg_temp.check('S1b', 'new visit has its own snapshot; nothing copied from visit 1 (decision A)',
  s.motherboard_serial is null and s.pmm_serial is null and s.sim_number is null
  and not exists (select 1 from public.visit_storage_readings where visit_id = s.visit_id))
from public.visit_snapshots s where s.visit_id = pg_temp.vid('v2');
select pg_temp.check('S1c', 'profile now follows visit 2 and keeps latest-known values visit 2 did not record',
  p.source_visit_id = pg_temp.vid('v2') and p.software_version = 'SW-2' and p.motherboard_serial = 'MBS-2'
  and p.os_drive_serial = 'SSDS-1', row_to_json(p)::text)
from public.device_profiles p where p.device_id = (pg_temp.v('v1') ->> 'device_id')::uuid;

-- ===========================================================================
-- Editing: old vs latest visit (decisions A, B)
-- ===========================================================================
create temp table t_snap as
select 'v2_before' k, row_to_json(s)::jsonb j from public.visit_snapshots s where visit_id = pg_temp.vid('v2')
union all select 'profile_before', row_to_json(p)::jsonb from public.device_profiles p
  where device_id = (pg_temp.v('v1') ->> 'device_id')::uuid;
grant select on t_snap to public;

select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'e1', public.update_visit(pg_temp.vid('v1'), jsonb_build_object(
  'snapshot', jsonb_build_object('platform', 'V2', 'motherboard_model', 'MB-A', 'motherboard_serial', 'MBS-1-FIXED',
                                 'pmm_serial', 'PMM-1', 'sim_number', 'SIM-1', 'software_version', 'SW-1')));
reset role;
select pg_temp.check('S2', 'editing the old visit did not change the newer visit',
  (select row_to_json(s)::jsonb from public.visit_snapshots s where visit_id = pg_temp.vid('v2'))
  = (select j from t_snap where k = 'v2_before'));
select pg_temp.check('S3', 'editing the old visit did not update the Device Profile',
  (select row_to_json(p)::jsonb - 'updated_at' from public.device_profiles p where device_id = (pg_temp.v('v1') ->> 'device_id')::uuid)
  = (select j - 'updated_at' from t_snap where k = 'profile_before')
  and not (pg_temp.v('e1') ->> 'profile_updated')::boolean);
select pg_temp.check('S3b', 'the old visit itself was corrected',
  (select motherboard_serial from public.visit_snapshots where visit_id = pg_temp.vid('v1')) = 'MBS-1-FIXED');
select pg_temp.check('S3c', 'sections not sent were left as they were',
  (select count(*) from public.visit_component_issues where visit_id = pg_temp.vid('v1')) = 3
  and (select count(*) from public.visit_replacements where visit_id = pg_temp.vid('v1')) = 2);

select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'e2', public.update_visit(pg_temp.vid('v2'), jsonb_build_object(
  'snapshot', jsonb_build_object('platform', 'V3', 'v3_storage_config', 'emmc_ssd', 'motherboard_model', 'MB-C',
                                 'motherboard_serial', 'MBS-3', 'software_version', 'SW-3')));
reset role;
select pg_temp.check('S4', 'editing the latest visit updates the Device Profile',
  p.source_visit_id = pg_temp.vid('v2') and p.platform = 'V3' and p.motherboard_model = 'MB-C'
  and p.motherboard_serial = 'MBS-3' and p.software_version = 'SW-3' and (pg_temp.v('e2') ->> 'profile_updated')::boolean,
  row_to_json(p)::text)
from public.device_profiles p where p.device_id = (pg_temp.v('v1') ->> 'device_id')::uuid;
select pg_temp.check('S4b', 'visit 1 kept its own historical values after the profile changed',
  motherboard_model = 'MB-A' and software_version = 'SW-1') from public.visit_snapshots where visit_id = pg_temp.vid('v1');

-- ===========================================================================
-- Technician permissions (decision C, BR-208, BR-228, BR-240)
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('S5', 'a technician cannot edit another technician''s visit',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{"general_note": "tech2 was here"}'::jsonb) $q$, 'FORBIDDEN:');
reset role;
select pg_temp.check('S5b', 'the other technician''s visit is unchanged', general_note = 'first visit')
from public.visits where id = pg_temp.vid('v1');

-- Window ended: move visit 1's first Save 24 h into the past (harness only)
alter table public.visits disable trigger visits_immutable_fields;
update public.visits set first_saved_at = now() - interval '24 hours', edit_window_ends_at = now()
where id = pg_temp.vid('v1');
alter table public.visits enable trigger visits_immutable_fields;

select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('S6', 'technician cannot edit once the 24 h window has ended (exactly at the deadline)',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{"general_note": "late"}'::jsonb) $q$, 'FORBIDDEN:The editing period has ended');
select pg_temp.must_fail('S6b', 'a technician cannot grant an exception',
  $q$ select public.grant_edit_exception(pg_temp.vid('v1')) $q$, 'FORBIDDEN:Active administrator required');
select pg_temp.must_fail('S6c', 'direct table write is refused (no client write grants)',
  $q$ update public.visits set general_note = 'direct' where id = pg_temp.vid('v1') $q$);
select pg_temp.must_fail('S6d', 'direct insert of an exception is refused',
  $q$ insert into public.edit_exceptions (visit_id, technician_id, granted_by, expires_at)
      select pg_temp.vid('v1'), tech1, tech1, now() + interval '24 hours' from fx $q$);
reset role;

-- Just before the deadline the technician may still edit (visit 2 window moved to 1 s left)
alter table public.visits disable trigger visits_immutable_fields;
update public.visits set first_saved_at = now() - interval '24 hours' + interval '1 second',
  edit_window_ends_at = now() + interval '1 second' where id = pg_temp.vid('v2');
alter table public.visits enable trigger visits_immutable_fields;
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('S6e', 'technician can edit one second before the window ends',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"general_note": "in time"}'::jsonb) $q$);
reset role;

-- ===========================================================================
-- Admin exception (BR-235, BR-242, K-1)
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'x1', public.grant_edit_exception(pg_temp.vid('v1'));
reset role;
select pg_temp.check('X1', 'exception granted to the visit''s own technician for 24 h from the grant',
  e.technician_id = (select tech1 from fx) and e.granted_by = (select admin from fx)
  and e.expires_at = e.granted_at + interval '24 hours' and e.first_used_at is null)
from public.edit_exceptions e where e.id = (pg_temp.v('x1') ->> 'exception_id')::uuid;

select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('S7', 'another technician cannot use tech1''s exception',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{"general_note": "tech2 via exception"}'::jsonb) $q$, 'FORBIDDEN:');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'x_e1', public.update_visit(pg_temp.vid('v1'), '{"general_note": "via exception 1"}'::jsonb);
insert into t_var select 'x_e2', public.update_visit(pg_temp.vid('v1'), '{"general_note": "via exception 2"}'::jsonb);
reset role;
select pg_temp.check('S7b', 'the original technician can edit with the exception',
  pg_temp.v('x_e1') ->> 'edited_via' = 'exception' and (select general_note from public.visits where id = pg_temp.vid('v1')) = 'via exception 2');
select pg_temp.check('S9', 'repeated edits do not extend the exception; first use recorded once',
  e.expires_at = e.granted_at + interval '24 hours' and e.first_used_at is not null
  and (select count(*) from public.audit_log a where a.table_name = 'edit_exceptions' and a.record_id = e.id and a.action = 'UPDATE') = 1)
from public.edit_exceptions e where e.id = (pg_temp.v('x1') ->> 'exception_id')::uuid;
select pg_temp.check('S9b', 'using the exception did not change status or timers',
  v.status = 'resolved' and v.edit_window_ends_at = v.first_saved_at + interval '24 hours'
  and v.closed_at is null) from public.visits v where v.id = pg_temp.vid('v1');

-- Exact expiry: move the grant so the exception ends exactly now, then 1 s from now
alter table public.edit_exceptions disable trigger edit_exceptions_rules;
update public.edit_exceptions set granted_at = now() - interval '24 hours', expires_at = now(), first_used_at = null
where id = (pg_temp.v('x1') ->> 'exception_id')::uuid;
alter table public.edit_exceptions enable trigger edit_exceptions_rules;
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('S8', 'exception refused exactly 24 h after the grant',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{"general_note": "expired"}'::jsonb) $q$, 'FORBIDDEN:The editing period has ended');
reset role;
alter table public.edit_exceptions disable trigger edit_exceptions_rules;
update public.edit_exceptions set granted_at = now() - interval '24 hours' + interval '1 second',
  expires_at = now() + interval '1 second' where id = (pg_temp.v('x1') ->> 'exception_id')::uuid;
alter table public.edit_exceptions enable trigger edit_exceptions_rules;
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('S8b', 'exception still usable one second before it ends',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{"general_note": "last second"}'::jsonb) $q$);
reset role;

-- Exceptions only for Resolved / Closed visits
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'j1', public.create_visit(jsonb_build_object('imei', 'TEST-VC2-IMEI-0002', 'is_jordan', true,
  'jordan', jsonb_build_object('report_note', 'sent to Jordan')), true);
reset role;
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('X2', 'no exception for a visit in Monitoring',
  $q$ select public.grant_edit_exception(pg_temp.vid('j1')) $q$, 'VALIDATION:Exceptions apply');
reset role;

-- ===========================================================================
-- Jordan visit (BR-225, BR-226, BR-228, BR-241)
-- ===========================================================================
select pg_temp.check('J1', 'Jordan first Save: Monitoring for 30 days, no edit window, report recorded',
  v.status = 'monitoring' and v.monitoring_ends_at = v.monitoring_started_at + interval '30 days'
  and v.monitoring_started_at = v.first_saved_at and v.edit_window_ends_at is null and v.resolved_at is null
  and (select report_note from public.jordan_reports where visit_id = v.id) = 'sent to Jordan')
from public.visits v where v.id = pg_temp.vid('j1');
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('J2', 'technician edits own Jordan visit while in Monitoring',
  $q$ select public.update_visit(pg_temp.vid('j1'), '{"general_note": "monitoring note"}'::jsonb) $q$);
select pg_temp.must_fail('J3', 'Jordan Team informed cannot change after the first Save',
  $q$ select public.update_visit(pg_temp.vid('j1'), '{"is_jordan": false}'::jsonb) $q$, 'FORBIDDEN:Jordan');
select pg_temp.must_fail('J4', 'the device of a saved visit cannot change',
  $q$ select public.update_visit(pg_temp.vid('j1'), '{"imei": "TEST-VC2-IMEI-0001"}'::jsonb) $q$, 'FORBIDDEN:The device');
select pg_temp.must_pass('J4b', 'sending the same IMEI and the same Jordan flag is accepted',
  $q$ select public.update_visit(pg_temp.vid('j1'), '{"imei": " test-vc2-imei-0002", "is_jordan": true}'::jsonb) $q$);
select pg_temp.must_fail('J5', 'Jordan details cannot be added to a Normal visit',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"jordan": {"report_note": "x"}}'::jsonb) $q$);
reset role;
update public.visits set status = 'resolved', resolved_at = now(), resolved_by = (select admin from fx) where id = pg_temp.vid('j1');
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('J6', 'technician cannot edit a Resolved Jordan report without an exception',
  $q$ select public.update_visit(pg_temp.vid('j1'), '{"general_note": "after resolution"}'::jsonb) $q$, 'FORBIDDEN:');
reset role;

-- ===========================================================================
-- Admin editing (decision D)
-- ===========================================================================
update public.visits set status = 'closed', closed_at = now(), closure_type = 'auto_edit_window' where id = pg_temp.vid('v1');
create temp table t_life as
select id, status, first_saved_at, edit_window_ends_at, monitoring_started_at, monitoring_ends_at,
       resolved_at, resolved_by, closed_at, closed_by, closure_type, closure_reason, is_jordan, technician_id, device_id
from public.visits where id in (pg_temp.vid('v1'), pg_temp.vid('j1'));
grant select on t_life to public;

select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'a1', public.update_visit(pg_temp.vid('v1'), '{"general_note": "admin fix on closed visit"}'::jsonb);
insert into t_var select 'a2', public.update_visit(pg_temp.vid('j1'), '{"general_note": "admin fix on resolved jordan"}'::jsonb);
reset role;
select pg_temp.check('S10', 'Admin edits any visit without an exception or time limit',
  pg_temp.v('a1') ->> 'edited_via' = 'admin' and pg_temp.v('a2') ->> 'edited_via' = 'admin'
  and (select general_note from public.visits where id = pg_temp.vid('v1')) = 'admin fix on closed visit');
select pg_temp.check('S11', 'Admin data edits changed no status, timer, technician or device',
  not exists (
    select id, status, first_saved_at, edit_window_ends_at, monitoring_started_at, monitoring_ends_at,
           resolved_at, resolved_by, closed_at, closed_by, closure_type, closure_reason, is_jordan, technician_id, device_id
    from public.visits where id in (pg_temp.vid('v1'), pg_temp.vid('j1'))
    except select * from t_life));
select pg_temp.check('S12', 'Admin edit did not reopen the closed Normal visit',
  status = 'closed' and closure_type = 'auto_edit_window') from public.visits where id = pg_temp.vid('v1');
select pg_temp.check('S12b', 'no status event was written by data edits',
  (select count(*) from public.visit_status_events where visit_id in (pg_temp.vid('v1'), pg_temp.vid('j1'))) = 2);

-- ===========================================================================
-- Vehicle correction (decision E, K-5, K-6)
-- ===========================================================================
create temp table t_veh as select id, vehicle_number from public.fleet_vehicles where vehicle_number = 'TEST-VC2-CAR-1';
grant select on t_veh to public;
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('S13', 'Admin corrects the vehicle number of visit 1',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{"vehicle_number": "TEST-VC2-CAR-9"}'::jsonb) $q$);
reset role;
select pg_temp.check('S13b', 'correction re-pointed only visit 1',
  (select vehicle_number from public.fleet_vehicles f join public.visits v on v.vehicle_id = f.id where v.id = pg_temp.vid('v1')) = 'TEST-VC2-CAR-9'
  and (select vehicle_number from public.fleet_vehicles f join public.visits v on v.vehicle_id = f.id where v.id = pg_temp.vid('v2')) = 'TEST-VC2-CAR-1');
select pg_temp.check('S13c', 'the global vehicle record was not renamed and no assignment changed',
  (select vehicle_number from public.fleet_vehicles where id = (select id from t_veh)) = 'TEST-VC2-CAR-1'
  and not exists (select 1 from public.device_vehicle_assignments where device_id = (pg_temp.v('v1') ->> 'device_id')::uuid));
-- end tech1's exception so only the expired window applies
update public.edit_exceptions set revoked_at = now(), revoked_by = (select admin from fx)
where id = (pg_temp.v('x1') ->> 'exception_id')::uuid;
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('S13d', 'technician cannot correct the vehicle after the window without an exception',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{"vehicle_number": "TEST-VC2-CAR-7"}'::jsonb) $q$, 'FORBIDDEN:');
reset role;

-- ===========================================================================
-- Issue recurrence (BR-164), sections and validation
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('R1', 'a new visit can reference a previous issue of the same device',
  format($q$ select public.update_visit(%L, jsonb_build_object('issues', jsonb_build_array(
     jsonb_build_object('component', 'motherboard', 'issue', 'no boot again', 'previous_issue_id', %L)))) $q$,
   pg_temp.vid('v2'), (select i.id from public.visit_component_issues i join public.components c on c.id = i.component_id
                       where i.visit_id = pg_temp.vid('v1') and c.code = 'motherboard')));
select pg_temp.must_fail('R2', 'a previous issue of another device is refused',
  format($q$ select public.update_visit(%L, jsonb_build_object('issues', jsonb_build_array(
     jsonb_build_object('component', 'pmm', 'previous_issue_id', %L)))) $q$,
   pg_temp.vid('v2'), gen_random_uuid()), 'VALIDATION:Previous issue');
select pg_temp.must_fail('R3', 'SSD / Storage needs the SSD or Partition slot',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"issues": [{"component": "ssd_storage", "issue": "x"}]}'::jsonb) $q$, 'VALIDATION:SSD');
select pg_temp.must_fail('R4', 'unknown component is refused',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"issues": [{"component": "flux_capacitor"}]}'::jsonb) $q$, 'VALIDATION:Unknown component');
select pg_temp.must_fail('R5', 'New/Used does not apply to SIM',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"replacements": [{"replacement_kind": "component", "component": "sim_modem", "part_condition": "new"}]}'::jsonb) $q$,
  'VALIDATION:New/Used');
select pg_temp.must_fail('R6', 'No corrective action cannot be combined with a corrective action',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"actions": [{"action": "no_corrective_action"}, {"action": "thermal_pad_added"}]}'::jsonb) $q$,
  'VALIDATION:No corrective');
select pg_temp.must_pass('R7', 'replacing the action list removes old actions first (exclusivity checked on the new set)',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"actions": [{"action": "thermal_pad_added"}]}'::jsonb) $q$);
select pg_temp.must_pass('R7b', 'and can switch to No corrective action alone',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"actions": [{"action": "no_corrective_action"}]}'::jsonb) $q$);
select pg_temp.must_fail('R8', 'unknown nested field is refused',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"snapshot": {"cpu_temp": "90"}}'::jsonb) $q$, 'VALIDATION:Unknown field');
select pg_temp.must_fail('R9', 'status cannot be sent in a data edit',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"status": "closed"}'::jsonb) $q$, 'VALIDATION:Unknown field');
reset role;
select pg_temp.check('R1b', 'the referenced earlier issue was not changed',
  i.issue = 'no boot' and i.previous_issue_id is null)
from public.visit_component_issues i join public.components c on c.id = i.component_id
where i.visit_id = pg_temp.vid('v1') and c.code = 'motherboard';
select pg_temp.check('R7c', 'actions now hold only No corrective action',
  array(select t.code from public.visit_actions a join public.action_types t on t.id = a.action_type_id
        where a.visit_id = pg_temp.vid('v2')) = array['no_corrective_action']);

-- ===========================================================================
-- Recycle bin, unauthorized callers, audit
-- ===========================================================================
update public.visits set deleted_at = now(), deleted_by = (select admin from fx) where id = pg_temp.vid('v2');
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('D1', 'nobody, Admin included, edits a visit in the recycle bin',
  $q$ select public.update_visit(pg_temp.vid('v2'), '{"general_note": "deleted"}'::jsonb) $q$, 'FORBIDDEN:A visit in the recycle bin');
select pg_temp.must_fail('D2', 'no exception for a visit in the recycle bin',
  $q$ select public.grant_edit_exception(pg_temp.vid('v2')) $q$, 'FORBIDDEN:A visit in the recycle bin');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', disabled_user, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('U1', 'a disabled user with a valid token cannot create a visit',
  $q$ select public.create_visit('{"imei": "TEST-VC2-IMEI-0003", "is_jordan": false}'::jsonb, true) $q$, 'FORBIDDEN:Active user required');
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select pg_temp.must_fail('U2', 'anonymous cannot execute create_visit',
  $q$ select public.create_visit('{"imei": "TEST-VC2-IMEI-0003", "is_jordan": false}'::jsonb, true) $q$, 'permission denied');
select pg_temp.must_fail('U3', 'anonymous cannot execute update_visit',
  $q$ select public.update_visit(pg_temp.vid('v1'), '{}'::jsonb) $q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('U4', 'clients cannot call the internal helpers',
  $q$ select public.vc_sync_device_profile(pg_temp.vid('v1')) $q$, 'permission denied');
select pg_temp.must_fail('U5', 'clients cannot call the internal section writer',
  $q$ select public.vc_write_visit_sections(pg_temp.vid('v1'), gen_random_uuid(), '{}'::jsonb) $q$, 'permission denied');
reset role;

select pg_temp.check('U6', 'function privileges: only authenticated may run the three client functions',
  (select bool_and(has_function_privilege('authenticated', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE')
                   and not has_function_privilege('service_role', f, 'EXECUTE'))
   from unnest(array['public.create_visit(jsonb, boolean)', 'public.update_visit(uuid, jsonb)', 'public.grant_edit_exception(uuid)']) f)
  and (select bool_and(not has_function_privilege(r, f, 'EXECUTE'))
       from unnest(array['public.vc_require_active_user()', 'public.vc_assert_keys(jsonb, text[], text)',
                         'public.vc_assert_array(jsonb, text)', 'public.vc_component_id(text)', 'public.vc_action_type_id(text)',
                         'public.vc_vehicle_id(text, uuid, boolean)', 'public.vc_write_visit_sections(uuid, uuid, jsonb)',
                         'public.vc_sync_device_profile(uuid)']) f,
            unnest(array['anon', 'authenticated', 'service_role']) r));
select pg_temp.check('U7', 'client functions are SECURITY DEFINER with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""'])
   from pg_proc p where p.oid in ('public.create_visit(jsonb, boolean)'::regprocedure, 'public.update_visit(uuid, jsonb)'::regprocedure,
                                  'public.grant_edit_exception(uuid)'::regprocedure)), null);

select pg_temp.check('S20', 'audit: visit creation recorded with the technician as actor',
  exists (select 1 from public.audit_log where table_name = 'visits' and action = 'INSERT' and record_id = pg_temp.vid('v1')
          and actor_id = (select tech1 from fx) and not actor_is_admin));
select pg_temp.check('S20b', 'audit: Admin edit recorded with field, old and new value',
  exists (select 1 from public.audit_log where table_name = 'visits' and action = 'UPDATE' and record_id = pg_temp.vid('v1')
          and actor_id = (select admin from fx) and actor_is_admin and 'general_note' = any (changed_fields)
          and new_values ->> 'general_note' = 'admin fix on closed visit'));
select pg_temp.check('S20c', 'audit: snapshot correction on the old visit linked to that visit',
  exists (select 1 from public.audit_log where table_name = 'visit_snapshots' and action = 'UPDATE' and visit_id = pg_temp.vid('v1')
          and old_values ->> 'motherboard_serial' = 'MBS-1' and new_values ->> 'motherboard_serial' = 'MBS-1-FIXED'));
select pg_temp.check('S20d', 'audit: exception grant and its first use recorded',
  exists (select 1 from public.audit_log where table_name = 'edit_exceptions' and action = 'INSERT' and actor_id = (select admin from fx))
  and exists (select 1 from public.audit_log where table_name = 'edit_exceptions' and action = 'UPDATE'
              and 'first_used_at' = any (changed_fields) and actor_id = (select tech1 from fx)));
select pg_temp.check('S20e', 'audit: Device Profile writes recorded',
  (select count(*) from public.audit_log where table_name = 'device_profiles' and action in ('INSERT', 'UPDATE')) >= 2);

select case when pass then 'PASS' else 'FAIL' end || '  ' || rpad(id, 5) || ' ' || description || coalesce('  [' || detail || ']', '')
from t_result order by left(id, 1), length(id), id;
select (count(*) filter (where pass))::text || '/' || count(*)::text || ' passed' from t_result;

rollback;
