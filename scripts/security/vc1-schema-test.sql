-- VC-1 schema tests (visit-centric tables): constraints, rule triggers,
-- append-only history, audit attribution, RLS and privileges.
-- Runs inside one transaction and rolls everything back.
-- Needs the local test users from the Stage 1/2 suites:
--   test.tech1@example.invalid, test.tech2@example.invalid (role user),
--   test.admin@example.invalid (role admin).
-- Usage: psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f scripts/security/vc1-schema-test.sql

begin;

create temp table t_result (id text, description text, pass boolean, detail text);
grant all on t_result to public;

-- Run a statement that must fail; records PASS when it raises.
create function pg_temp.must_fail(p_id text, p_desc text, p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into t_result values (p_id, p_desc, true, sqlstate || ' ' || left(sqlerrm, 90));
    return;
  end;
  insert into t_result values (p_id, p_desc, false, 'statement succeeded');
end $$;

-- Run a statement that must succeed.
create function pg_temp.must_pass(p_id text, p_desc text, p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into t_result values (p_id, p_desc, false, sqlstate || ' ' || left(sqlerrm, 90));
    return;
  end;
  insert into t_result values (p_id, p_desc, true, null);
end $$;

grant execute on function pg_temp.must_fail(text, text, text), pg_temp.must_pass(text, text, text) to public;

-- A disabled technician for the "valid token, disabled account" case (rolled back)
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('00000000-0000-4000-8000-0000000000d0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'test.vc.disabled.tech@example.invalid', '', now(), now(), now());
update public.profiles set disabled_at = now() where id = '00000000-0000-4000-8000-0000000000d0';

-- Fixture ids
create temp table fx as
select
  (select id from public.profiles where email = 'test.tech1@example.invalid') as tech1,
  (select id from public.profiles where email = 'test.tech2@example.invalid') as tech2,
  (select id from public.profiles where email = 'test.admin@example.invalid') as admin,
  (select id from public.profiles where disabled_at is not null and role = 'user' limit 1) as disabled_user,
  (select id from public.components where code = 'motherboard') as c_mb,
  (select id from public.components where code = 'pmm') as c_pmm,
  (select id from public.components where code = 'ssd_storage') as c_ssd,
  (select id from public.components where code = 'sim_modem') as c_sim,
  (select id from public.components where code = 'antenna') as c_ant,
  (select id from public.action_types where code = 'no_corrective_action') as a_none,
  (select id from public.action_types where code = 'troubleshooting_performed') as a_trouble,
  (select id from public.action_types where code = 'component_replaced') as a_replaced,
  (select id from public.action_types where code = 'pmm_firmware_updated') as a_fw,
  (select id from public.action_types where code = 'thermal_pad_added') as a_pad;
grant select on fx to public;

insert into t_result select 'F0', 'fixtures present (test users, seeded lists)',
  tech1 is not null and tech2 is not null and admin is not null and disabled_user is not null
  and c_mb is not null and a_none is not null, null from fx;

-- Base data
insert into public.mnvr_devices (id, imei, is_test_data) values
  ('00000000-0000-4000-8000-00000000d001', 'TEST-VC1-IMEI-1', true),
  ('00000000-0000-4000-8000-00000000d002', 'TEST-VC1-IMEI-2', true);
insert into public.fleet_vehicles (id, vehicle_number, is_test_data) values
  ('00000000-0000-4000-8000-00000000f001', 'TEST-VC1-VEH-1', true),
  ('00000000-0000-4000-8000-00000000f002', 'TEST-VC1-VEH-2', true);
insert into public.visits (id, device_id, vehicle_id, technician_id, is_jordan, status, first_saved_at, edit_window_ends_at, is_test_data)
select '00000000-0000-4000-8000-0000000a0001', '00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000f001',
       tech1, false, 'resolved', '2026-12-01 10:00+00', '2026-12-02 10:00+00', true from fx;
insert into public.visits (id, device_id, technician_id, is_jordan, status, first_saved_at, monitoring_started_at, monitoring_ends_at, is_test_data)
select '00000000-0000-4000-8000-0000000a0002', '00000000-0000-4000-8000-00000000d001',
       tech2, true, 'monitoring', '2026-12-05 10:00+00', '2026-12-05 10:00+00', '2027-01-04 10:00+00', true from fx;

-- ---------------- identity ----------------
select pg_temp.must_fail('I1', 'duplicate IMEI (case and spaces ignored) is rejected',
  $q$insert into public.mnvr_devices (imei) values ('  test-vc1-imei-1 ')$q$);
select pg_temp.must_fail('I2', 'duplicate vehicle number (case and spaces ignored) is rejected',
  $q$insert into public.fleet_vehicles (vehicle_number) values ('test-vc1-veh-1 ')$q$);
select pg_temp.must_fail('I3', 'blank IMEI is rejected',
  $q$insert into public.mnvr_devices (imei) values ('  ')$q$);
select pg_temp.must_pass('I4', 'first open vehicle assignment for a device is accepted',
  $q$insert into public.device_vehicle_assignments (device_id, vehicle_id) values ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000f001')$q$);
select pg_temp.must_fail('I5', 'second open assignment for the same device is rejected',
  $q$insert into public.device_vehicle_assignments (device_id, vehicle_id) values ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000f002')$q$);

-- ---------------- lifecycle constraints ----------------
select pg_temp.must_fail('L1', 'Normal visit whose window is not first Save + 24 h is rejected',
  format($q$insert into public.visits (device_id, technician_id, is_jordan, status, first_saved_at, edit_window_ends_at)
            values ('00000000-0000-4000-8000-00000000d002', %L, false, 'resolved', '2026-12-01 10:00+00', '2026-12-03 10:00+00')$q$, (select tech1 from fx)));
select pg_temp.must_fail('L2', 'Normal visit in Monitoring is rejected',
  format($q$insert into public.visits (device_id, technician_id, is_jordan, status, first_saved_at, edit_window_ends_at)
            values ('00000000-0000-4000-8000-00000000d002', %L, false, 'monitoring', '2026-12-01 10:00+00', '2026-12-02 10:00+00')$q$, (select tech1 from fx)));
select pg_temp.must_fail('L3', 'Jordan Report whose Monitoring is not 30 days is rejected',
  format($q$insert into public.visits (device_id, technician_id, is_jordan, status, first_saved_at, monitoring_started_at, monitoring_ends_at)
            values ('00000000-0000-4000-8000-00000000d002', %L, true, 'monitoring', now(), now(), now() + interval '31 days')$q$, (select tech1 from fx)));
select pg_temp.must_fail('L4', 'Jordan Report with a 24-hour edit window is rejected',
  format($q$insert into public.visits (device_id, technician_id, is_jordan, status, first_saved_at, edit_window_ends_at, monitoring_started_at, monitoring_ends_at)
            values ('00000000-0000-4000-8000-00000000d002', %L, true, 'monitoring', '2026-12-01 10:00+00', '2026-12-02 10:00+00', '2026-12-01 10:00+00', '2026-12-31 10:00+00')$q$, (select tech1 from fx)));
select pg_temp.must_fail('L5', 'administrative closure with an empty reason is rejected (BR-245)',
  format($q$update public.visits set status = 'closed', closed_at = now(), closed_by = %L, closure_type = 'administrative', closure_reason = '  '
            where id = '00000000-0000-4000-8000-0000000a0002'$q$, (select admin from fx)));
select pg_temp.must_fail('L6', 'administrative closure without Closed By is rejected',
  $q$update public.visits set status = 'closed', closed_at = now(), closure_type = 'administrative', closure_reason = 'Customer withdrew'
     where id = '00000000-0000-4000-8000-0000000a0002'$q$);
select pg_temp.must_fail('L7', 'Closed status without closure time and type is rejected',
  $q$update public.visits set status = 'closed' where id = '00000000-0000-4000-8000-0000000a0001'$q$);
select pg_temp.must_fail('L8', 'edit-window auto-close on a Jordan Report is rejected',
  $q$update public.visits set status = 'closed', closed_at = now(), closure_type = 'auto_edit_window'
     where id = '00000000-0000-4000-8000-0000000a0002'$q$);
select pg_temp.must_fail('L9', 'Jordan Report Resolved without the confirming Admin is rejected',
  $q$update public.visits set status = 'resolved', resolved_at = now() where id = '00000000-0000-4000-8000-0000000a0002'$q$);
select pg_temp.must_pass('L10', 'administrative closure with reason and Closed By is accepted',
  format($q$update public.visits set status = 'closed', closed_at = now(), closed_by = %L, closure_type = 'administrative', closure_reason = 'Customer withdrew'
            where id = '00000000-0000-4000-8000-0000000a0002'$q$, (select admin from fx)));
select pg_temp.must_fail('L11', 'Jordan Team informed cannot change after first Save, even for the owner role (BR-241)',
  $q$update public.visits set is_jordan = true, edit_window_ends_at = null, monitoring_started_at = now(), monitoring_ends_at = now() + interval '30 days', status = 'monitoring'
     where id = '00000000-0000-4000-8000-0000000a0001'$q$);
select pg_temp.must_fail('L12', 'first Save and the 24-hour window cannot be moved (BR-240)',
  $q$update public.visits set first_saved_at = first_saved_at + interval '1 hour', edit_window_ends_at = edit_window_ends_at + interval '1 hour'
     where id = '00000000-0000-4000-8000-0000000a0001'$q$);
select pg_temp.must_fail('L13', 'technician of a visit cannot be changed',
  format($q$update public.visits set technician_id = %L where id = '00000000-0000-4000-8000-0000000a0001'$q$, (select tech2 from fx)));
select pg_temp.must_pass('L14', 'vehicle correction on one visit is accepted and leaves the device assignment alone (K-5)',
  $q$update public.visits set vehicle_id = '00000000-0000-4000-8000-00000000f002' where id = '00000000-0000-4000-8000-0000000a0001'$q$);
insert into t_result select 'L15', 'after the correction the device''s open assignment still points to the original vehicle',
  (select vehicle_id from public.device_vehicle_assignments where device_id = '00000000-0000-4000-8000-00000000d001' and unassigned_at is null)
    = '00000000-0000-4000-8000-00000000f001', null;

-- ---------------- snapshots and readings ----------------
select pg_temp.must_pass('R1', 'snapshot with no readings is accepted (all Not Recorded)',
  $q$insert into public.visit_snapshots (visit_id) values ('00000000-0000-4000-8000-0000000a0001')$q$);
insert into t_result select 'R2', 'unrecorded readings stay NULL, never 0 or a default (BR-55, BR-58)',
  platform is null and software_version is null and motherboard_serial is null and ssh_status is null, null
  from public.visit_snapshots where visit_id = '00000000-0000-4000-8000-0000000a0001';
select pg_temp.must_fail('R3', 'second snapshot for the same visit is rejected',
  $q$insert into public.visit_snapshots (visit_id) values ('00000000-0000-4000-8000-0000000a0001')$q$);
select pg_temp.must_fail('R4', 'V3 storage configuration on a V2 platform is rejected',
  $q$insert into public.visit_snapshots (visit_id, platform, v3_storage_config) values ('00000000-0000-4000-8000-0000000a0002', 'V2', 'emmc_ssd')$q$);
select pg_temp.must_pass('R5', 'OS drive and recording drive readings stored separately (BR-53)',
  $q$insert into public.visit_storage_readings (visit_id, drive_role, drive_type, power_on_hours) values
     ('00000000-0000-4000-8000-0000000a0001', 'os', 'emmc', 1200), ('00000000-0000-4000-8000-0000000a0001', 'recording', 'ssd', null)$q$);
select pg_temp.must_fail('R6', 'second reading for the same drive role is rejected',
  $q$insert into public.visit_storage_readings (visit_id, drive_role) values ('00000000-0000-4000-8000-0000000a0001', 'os')$q$);
select pg_temp.must_fail('R7', 'negative SMART counter is rejected',
  $q$insert into public.visit_storage_readings (visit_id, drive_role, power_cycles) values ('00000000-0000-4000-8000-0000000a0002', 'os', -1)$q$);
select pg_temp.must_pass('R8', 'a later visit''s snapshot leaves the earlier snapshot unchanged',
  $q$insert into public.visit_snapshots (visit_id, motherboard_serial) values ('00000000-0000-4000-8000-0000000a0002', 'MB-NEW')$q$);
insert into t_result select 'R9', 'earlier visit snapshot still Not Recorded after the later snapshot',
  (select motherboard_serial from public.visit_snapshots where visit_id = '00000000-0000-4000-8000-0000000a0001') is null, null;

-- ---------------- components and issues ----------------
select pg_temp.must_pass('C1', 'SSD Issue and Partition Issue in the same visit are accepted (BR-175)',
  format($q$insert into public.visit_component_issues (visit_id, component_id, issue_slot, issue, ssd_error_detail) values
            ('00000000-0000-4000-8000-0000000a0001', %L, 'ssd', 'I/O Error', 'ata2.00');
            insert into public.visit_component_issues (visit_id, component_id, issue_slot, affected_partition, partition_condition) values
            ('00000000-0000-4000-8000-0000000a0001', %L, 'partition', 'sda6', 'Full')$q$, (select c_ssd from fx), (select c_ssd from fx)));
select pg_temp.must_fail('C2', 'second SSD Issue in the same visit is rejected',
  format($q$insert into public.visit_component_issues (visit_id, component_id, issue_slot) values ('00000000-0000-4000-8000-0000000a0001', %L, 'ssd')$q$, (select c_ssd from fx)));
select pg_temp.must_fail('C3', 'Partition slot under Motherboard is rejected',
  format($q$insert into public.visit_component_issues (visit_id, component_id, issue_slot) values ('00000000-0000-4000-8000-0000000a0001', %L, 'partition')$q$, (select c_mb from fx)));
select pg_temp.must_fail('C4', 'general slot under SSD / Storage is rejected',
  format($q$insert into public.visit_component_issues (visit_id, component_id) values ('00000000-0000-4000-8000-0000000a0001', %L)$q$, (select c_ssd from fx)));
select pg_temp.must_pass('C5', 'Component entry without an Issue is accepted (FM-12)',
  format($q$insert into public.visit_component_issues (visit_id, component_id) values ('00000000-0000-4000-8000-0000000a0001', %L)$q$, (select c_pmm from fx)));
select pg_temp.must_fail('C6', 'second Issue for the same Component in the same visit is rejected (BR-154)',
  format($q$insert into public.visit_component_issues (visit_id, component_id, issue) values ('00000000-0000-4000-8000-0000000a0001', %L, 'x')$q$, (select c_pmm from fx)));
select pg_temp.must_fail('C7', 'partition details on an SSD Issue are rejected',
  format($q$insert into public.visit_component_issues (visit_id, component_id, issue_slot, affected_partition) values ('00000000-0000-4000-8000-0000000a0002', %L, 'ssd', 'sda1')$q$, (select c_ssd from fx)));
select pg_temp.must_pass('C8', 'a later visit references the earlier Issue (BR-164)',
  format($q$insert into public.visit_component_issues (visit_id, component_id, issue, previous_issue_id)
            select '00000000-0000-4000-8000-0000000a0002', %L, 'Recurring', id from public.visit_component_issues
            where visit_id = '00000000-0000-4000-8000-0000000a0001' and component_id = %L$q$, (select c_pmm from fx), (select c_pmm from fx)));
insert into t_result select 'C9', 'the referenced original Issue is unchanged',
  (select issue from public.visit_component_issues where visit_id = '00000000-0000-4000-8000-0000000a0001' and component_id = (select c_pmm from fx)) is null, null;

-- ---------------- actions and replacements ----------------
select pg_temp.must_pass('A1', 'No corrective action with Troubleshooting performed is accepted (BR-104)',
  format($q$insert into public.visit_actions (visit_id, action_type_id) values ('00000000-0000-4000-8000-0000000a0001', %L), ('00000000-0000-4000-8000-0000000a0001', %L)$q$,
         (select a_none from fx), (select a_trouble from fx)));
select pg_temp.must_fail('A2', 'No corrective action with a corrective action is rejected (BR-104)',
  format($q$insert into public.visit_actions (visit_id, action_type_id) values ('00000000-0000-4000-8000-0000000a0001', %L)$q$, (select a_pad from fx)));
select pg_temp.must_fail('A3', 'corrective action first, then No corrective action, is rejected',
  format($q$insert into public.visit_actions (visit_id, action_type_id) values ('00000000-0000-4000-8000-0000000a0002', %L);
            insert into public.visit_actions (visit_id, action_type_id) values ('00000000-0000-4000-8000-0000000a0002', %L)$q$, (select a_pad from fx), (select a_none from fx)));
select pg_temp.must_fail('A4', 'firmware before/after on a non-PMM action is rejected',
  format($q$insert into public.visit_actions (visit_id, action_type_id, firmware_after) values ('00000000-0000-4000-8000-0000000a0002', %L, '2.1')$q$, (select a_replaced from fx)));
select pg_temp.must_pass('A5', 'PMM firmware updated with Before unknown and After set is accepted (REQ-P1)',
  format($q$insert into public.visit_actions (visit_id, action_type_id, firmware_after) values ('00000000-0000-4000-8000-0000000a0002', %L, '2.1')$q$, (select a_fw from fx)));
select pg_temp.must_fail('A6', 'the same action twice in one visit is rejected',
  format($q$insert into public.visit_actions (visit_id, action_type_id) values ('00000000-0000-4000-8000-0000000a0002', %L)$q$, (select a_fw from fx)));
select pg_temp.must_pass('P1', 'Motherboard replacement marked Used with new model and S/N is accepted',
  format($q$insert into public.visit_replacements (visit_id, replacement_kind, component_id, part_condition, new_part_model, new_serial)
            values ('00000000-0000-4000-8000-0000000a0002', 'component', %L, 'used', 'J1900', 'MB-NEW')$q$, (select c_mb from fx)));
select pg_temp.must_fail('P2', 'New/Used on a SIM replacement is rejected (BR-121)',
  format($q$insert into public.visit_replacements (visit_id, replacement_kind, component_id, part_condition) values ('00000000-0000-4000-8000-0000000a0002', 'component', %L, 'new')$q$, (select c_sim from fx)));
select pg_temp.must_fail('P3', 'New/Used on an Antenna replacement is rejected (BR-120)',
  format($q$insert into public.visit_replacements (visit_id, replacement_kind, component_id, part_condition) values ('00000000-0000-4000-8000-0000000a0002', 'component', %L, 'used')$q$, (select c_ant from fx)));
select pg_temp.must_fail('P4', 'New/Used on an Entire MNVR replacement is rejected (BR-119)',
  $q$insert into public.visit_replacements (visit_id, replacement_kind, part_condition, new_imei) values ('00000000-0000-4000-8000-0000000a0002', 'entire_mnvr', 'new', 'TEST-NEW')$q$);
select pg_temp.must_fail('P5', 'new IMEI on a component replacement is rejected',
  format($q$insert into public.visit_replacements (visit_id, replacement_kind, component_id, new_imei) values ('00000000-0000-4000-8000-0000000a0001', 'component', %L, 'X')$q$, (select c_pmm from fx)));
select pg_temp.must_pass('P6', 'SIM replacement with a new SIM number and no condition is accepted',
  format($q$insert into public.visit_replacements (visit_id, replacement_kind, component_id, new_sim_number) values ('00000000-0000-4000-8000-0000000a0001', 'component', %L, '8997')$q$, (select c_sim from fx)));
select pg_temp.must_fail('P7', 'new SIM number on a non-SIM replacement is rejected',
  format($q$insert into public.visit_replacements (visit_id, replacement_kind, component_id, new_sim_number) values ('00000000-0000-4000-8000-0000000a0001', 'component', %L, '8997')$q$, (select c_pmm from fx)));
select pg_temp.must_fail('P8', 'replacement row with "No" as condition is rejected (BR-106)',
  format($q$insert into public.visit_replacements (visit_id, replacement_kind, component_id, part_condition) values ('00000000-0000-4000-8000-0000000a0001', 'component', %L, 'no')$q$, (select c_mb from fx)));

-- ---------------- Jordan, history, exceptions ----------------
select pg_temp.must_fail('J1', 'Jordan details on a Normal visit are rejected',
  $q$insert into public.jordan_reports (visit_id) values ('00000000-0000-4000-8000-0000000a0001')$q$);
select pg_temp.must_pass('J2', 'Jordan details and an update on a Jordan Report are accepted',
  format($q$insert into public.jordan_reports (visit_id, escalation_outcome) values ('00000000-0000-4000-8000-0000000a0002', 'instructions_provided');
            insert into public.jordan_report_updates (visit_id, author_id, body) values ('00000000-0000-4000-8000-0000000a0002', %L, 'Waiting for OTA')$q$, (select tech2 from fx)));
select pg_temp.must_fail('J3', 'Jordan report update cannot be edited',
  $q$update public.jordan_report_updates set body = 'changed'$q$);
select pg_temp.must_fail('J4', 'Jordan report update cannot be deleted',
  $q$delete from public.jordan_report_updates$q$);
select pg_temp.must_pass('H1', 'status event is recorded',
  $q$insert into public.visit_status_events (visit_id, from_status, to_status, event_kind) values ('00000000-0000-4000-8000-0000000a0002', null, 'monitoring', 'first_save')$q$);
select pg_temp.must_fail('H2', 'status event cannot be edited', $q$update public.visit_status_events set reason = 'x'$q$);
select pg_temp.must_fail('H3', 'status event cannot be deleted', $q$delete from public.visit_status_events$q$);
select pg_temp.must_fail('E1', 'edit exception for someone other than the visit''s technician is rejected',
  format($q$insert into public.edit_exceptions (visit_id, technician_id, granted_by, granted_at, expires_at)
            values ('00000000-0000-4000-8000-0000000a0001', %L, %L, now(), now() + interval '24 hours')$q$, (select tech2 from fx), (select admin from fx)));
select pg_temp.must_fail('E2', 'edit exception that does not last exactly 24 h from the grant is rejected (K-1)',
  format($q$insert into public.edit_exceptions (visit_id, technician_id, granted_by, granted_at, expires_at)
            values ('00000000-0000-4000-8000-0000000a0001', %L, %L, now(), now() + interval '25 hours')$q$, (select tech1 from fx), (select admin from fx)));
select pg_temp.must_pass('E3', 'valid edit exception for the original technician is accepted',
  format($q$insert into public.edit_exceptions (id, visit_id, technician_id, granted_by, granted_at, expires_at)
            values ('00000000-0000-4000-8000-0000000e0001', '00000000-0000-4000-8000-0000000a0001', %L, %L, now(), now() + interval '24 hours')$q$, (select tech1 from fx), (select admin from fx)));
select pg_temp.must_fail('E4', 'an exception cannot be extended',
  $q$update public.edit_exceptions set granted_at = granted_at + interval '1 hour', expires_at = expires_at + interval '1 hour' where id = '00000000-0000-4000-8000-0000000e0001'$q$);
select pg_temp.must_pass('E5', 'first use is recorded once',
  $q$update public.edit_exceptions set first_used_at = now() where id = '00000000-0000-4000-8000-0000000e0001'$q$);
select pg_temp.must_fail('E6', 'first use cannot be moved later',
  $q$update public.edit_exceptions set first_used_at = first_used_at + interval '1 minute' where id = '00000000-0000-4000-8000-0000000e0001'$q$);
select pg_temp.must_fail('E7', 'an exception cannot be deleted', $q$delete from public.edit_exceptions$q$);

-- ---------------- audit ----------------
insert into t_result select 'AU1', 'visit INSERT is audited with its visit id',
  exists (select 1 from public.audit_log where table_name = 'visits' and action = 'INSERT'
          and visit_id = '00000000-0000-4000-8000-0000000a0001'), null;
insert into t_result select 'AU2', 'child row (snapshot) is audited with its visit id',
  exists (select 1 from public.audit_log where table_name = 'visit_snapshots' and visit_id = '00000000-0000-4000-8000-0000000a0001'), null;
insert into t_result select 'AU3', 'vehicle correction is audited field by field',
  exists (select 1 from public.audit_log where table_name = 'visits' and action = 'UPDATE'
          and visit_id = '00000000-0000-4000-8000-0000000a0001' and 'vehicle_id' = any (changed_fields)), null;
insert into t_result select 'AU4', 'legacy issues rows still audited with visit_id = record id',
  (select bool_and(visit_id = record_id) from (select * from public.audit_log where table_name = 'issues' order by occurred_at desc limit 20) x)
  is not false, null;

-- ---------------- access ----------------
insert into t_result select 'X1', 'RLS is enabled on all 21 new tables',
  count(*) = 21 and bool_and(c.relrowsecurity), string_agg(c.relname, ',') filter (where not c.relrowsecurity)
from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname = any (array[
  'vehicle_types','customers','visit_locations','components','device_condition_types','action_types','fleet_vehicles',
  'mnvr_devices','device_vehicle_assignments','visits','visit_snapshots','visit_storage_readings','device_profiles',
  'visit_component_issues','visit_actions','visit_repaired_components','visit_replacements','jordan_reports',
  'jordan_report_updates','visit_status_events','edit_exceptions']);
insert into t_result select 'X2', 'anon and authenticated hold no INSERT/UPDATE/DELETE/TRUNCATE on any new table',
  not bool_or(has_table_privilege(r, 'public.' || t, p)), null
from unnest(array['anon','authenticated']) r,
     unnest(array['visits','visit_snapshots','visit_actions','visit_replacements','mnvr_devices','fleet_vehicles',
                  'edit_exceptions','visit_status_events','jordan_report_updates','device_profiles','components']) t,
     unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p;
insert into t_result select 'X3', 'new rule/append-only trigger functions are not executable by client roles',
  not bool_or(has_function_privilege(r, f, 'EXECUTE')), null
from unnest(array['anon','authenticated','service_role']) r,
     unnest(array['public.tg_vc_append_only()','public.tg_visits_immutable_fields()','public.tg_vc_issue_slot()',
                  'public.tg_vc_action_rules()','public.tg_vc_replacement_rules()','public.tg_vc_jordan_visit_only()',
                  'public.tg_vc_edit_exception_rules()','public.tg_audit_row()']) f;

-- As an active technician
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_result select 'X4', 'active technician reads visits', count(*) >= 2, count(*)::text from public.visits;
insert into t_result select 'X5', 'technician sees only their own edit exceptions',
  (select count(*) from public.edit_exceptions where technician_id <> (select auth.uid())) = 0
  and (select count(*) from public.edit_exceptions) >= 1, null;
select pg_temp.must_fail('X6', 'technician cannot insert a visit directly',
  format($q$insert into public.visits (device_id, technician_id, is_jordan, status, first_saved_at, edit_window_ends_at)
            values ('00000000-0000-4000-8000-00000000d002', %L, false, 'resolved', now(), now() + interval '24 hours')$q$, (select tech1 from fx)));
select pg_temp.must_fail('X7', 'technician cannot update a visit directly',
  $q$update public.visits set general_note = 'x' where id = '00000000-0000-4000-8000-0000000a0001'$q$);
select pg_temp.must_fail('X8', 'technician cannot grant themselves an edit exception',
  format($q$insert into public.edit_exceptions (visit_id, technician_id, granted_by, granted_at, expires_at)
            values ('00000000-0000-4000-8000-0000000a0001', %L, %L, now(), now() + interval '24 hours')$q$, (select tech1 from fx), (select tech1 from fx)));
reset role;

-- As another technician: cannot see tech1's exception
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_result select 'X9', 'other technician cannot see that exception', count(*) = 0, count(*)::text from public.edit_exceptions;
reset role;

-- As admin: sees the exception
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_result select 'X10', 'admin sees all edit exceptions', count(*) >= 1, count(*)::text from public.edit_exceptions;
reset role;

-- As a disabled user with a still-valid token
select set_config('request.jwt.claims', json_build_object('sub', disabled_user, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_result select 'X11', 'disabled user reads no visits', count(*) = 0, count(*)::text from public.visits;
reset role;

-- As anonymous
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select pg_temp.must_fail('X12', 'anonymous cannot read visits', 'select count(*) from public.visits');
select pg_temp.must_fail('X13', 'anonymous cannot read devices', 'select count(*) from public.mnvr_devices');
reset role;

select case when pass then 'PASS' else 'FAIL' end || '  ' || rpad(id, 4) || ' ' || description || coalesce('  [' || detail || ']', '')
from t_result order by left(id, 1), length(id), id;
select (count(*) filter (where pass))::text || '/' || count(*)::text || ' passed' from t_result;

rollback;
