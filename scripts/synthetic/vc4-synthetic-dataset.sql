-- VC-4: synthetic test dataset for the visit-centric tables. LOCAL USE ONLY.
--
-- Every record is clearly synthetic: IMEIs and vehicle numbers start with
-- TEST-VC4-, users are the test.*@example.invalid accounts, and devices,
-- vehicles and visits carry is_test_data = true.
--
-- Visits are created through the real functions (create_visit, update_visit,
-- grant_edit_exception, lifecycle and recycle-bin functions) as the real users,
-- so permissions, snapshots, profile updates and audit entries are produced the
-- normal way. To show aged records (expired windows, ended Monitoring periods,
-- old recycle-bin entries), the script moves the timestamps of these synthetic
-- visits into the past with the guard trigger switched off for those statements
-- only; the audit log records each such change with no user attached.
--
-- Needs the local test users test.tech1, test.tech2 (role user) and test.admin
-- (role admin), e.g. from scripts/security/stage1-security-test.mjs.
-- Refuses to run twice, and refuses to run on a database without those users.
-- Usage: psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f scripts/synthetic/vc4-synthetic-dataset.sql
-- Remove: scripts/synthetic/vc4-remove-synthetic-dataset.sql

begin;

do $$
begin
  if exists (select 1 from public.mnvr_devices where imei like 'TEST-VC4-%') then
    raise exception 'VC-4 synthetic dataset is already loaded';
  end if;
  if (select count(*) from public.profiles where email in
      ('test.tech1@example.invalid', 'test.tech2@example.invalid', 'test.admin@example.invalid') and disabled_at is null) <> 3 then
    raise exception 'Test users test.tech1, test.tech2 and test.admin must exist and be active';
  end if;
end $$;

create temp table u as
select (select id from public.profiles where email = 'test.tech1@example.invalid') tech1,
       (select id from public.profiles where email = 'test.tech2@example.invalid') tech2,
       (select id from public.profiles where email = 'test.admin@example.invalid') admin;
create temp table r (k text primary key, v jsonb);
create temp table log (n serial, scenario text, outcome text);
grant select on u to public;
grant all on r, log to public;
grant usage on sequence log_n_seq to public;

create function pg_temp.vid(p_k text) returns uuid language sql stable as $$ select (v ->> 'visit_id')::uuid from r where k = p_k $$;
grant execute on function pg_temp.vid(text) to public;

-- Moves a synthetic visit's first Save (and its timers) back in time.
create function pg_temp.age_visit(p_visit uuid, p_age interval) returns void language plpgsql as $$
begin
  alter table public.visits disable trigger visits_immutable_fields;
  update public.visits set
    first_saved_at = first_saved_at - p_age,
    edit_window_ends_at = edit_window_ends_at - p_age,
    monitoring_started_at = monitoring_started_at - p_age,
    monitoring_ends_at = monitoring_ends_at - p_age,
    resolved_at = resolved_at - p_age
  where id = p_visit and is_jordan is not null;
  alter table public.visits enable trigger visits_immutable_fields;
  alter table public.visit_status_events disable trigger visit_status_events_append_only;
  update public.visit_status_events set occurred_at = occurred_at - p_age
  where visit_id = p_visit and event_kind = 'first_save';
  alter table public.visit_status_events enable trigger visit_status_events_append_only;
end $$;

-- ===========================================================================
-- Device 1: three visits by two technicians; old visit corrected later
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from u;
set local role authenticated;

-- Unknown IMEI without confirmation: refused, nothing created
do $$ begin
  perform public.create_visit('{"imei": "TEST-VC4-IMEI-0001", "is_jordan": false}'::jsonb, false);
  insert into log (scenario, outcome) values ('unknown IMEI without confirmation', 'UNEXPECTED: accepted');
exception when others then
  insert into log (scenario, outcome) values ('unknown IMEI without confirmation', 'refused: ' || left(sqlerrm, 60));
end $$;

insert into r select 'd1v1', public.create_visit($j${
  "imei": "TEST-VC4-IMEI-0001", "is_jordan": false, "vehicle_number": "TEST-VC4-CAR-101",
  "visit_kind": "on_site", "imr_number": "TEST-IMR-0001", "general_note": "Synthetic: full inspection, several issues",
  "snapshot": {"platform": "V2", "software_version": "SW 4.2.0", "motherboard_model": "MB-V2-A", "motherboard_serial": "MB-0001-A",
               "pmm_hw_revision": "PMM rev C", "pmm_serial": "PMM-0001", "sim_number": "SIM-0001",
               "screen_status": "OK", "dotmatrix_status": "OK", "flespi_status": "Online", "ssh_status": "Reachable"},
  "storage": [{"drive_role": "os", "drive_type": "ssd", "model": "SSD-128", "serial_number": "SSD-OS-0001", "firmware": "FW1",
               "disk_health": "Good", "power_on_hours": 8760, "power_cycles": 410, "power_loss": 12, "lifetime_remaining": "92%"},
              {"drive_role": "recording", "drive_type": "ssd", "model": "SSD-1TB", "serial_number": "SSD-REC-0001",
               "disk_health": "Warning", "power_on_hours": 8755, "power_cycles": 409}],
  "issues": [{"component": "motherboard", "issue": "Does not boot after power loss"},
             {"component": "pmm", "issue": "Firmware outdated"},
             {"component": "ssd_storage", "issue_slot": "ssd", "issue": "Reallocated sectors", "ssd_error_detail": "SMART 5 = 120"},
             {"component": "ssd_storage", "issue_slot": "partition", "affected_partition": "sda6", "partition_condition": "Full"}],
  "actions": [{"action": "component_replaced"}, {"action": "pmm_firmware_updated", "firmware_before": "3.1", "firmware_after": "3.4"}],
  "replacements": [{"replacement_kind": "component", "component": "motherboard", "part_condition": "new", "new_part_model": "MB-V2-B", "new_serial": "MB-0001-B"},
                   {"replacement_kind": "component", "component": "ssd_storage", "part_condition": "used", "new_part_model": "SSD-1TB", "new_serial": "SSD-REC-0002"}]
}$j$::jsonb, true);
reset role;
select pg_temp.age_visit(pg_temp.vid('d1v1'), interval '10 days');

select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd1v2', public.create_visit($j${
  "imei": "test-vc4-imei-0001 ", "is_jordan": true, "vehicle_number": "TEST-VC4-CAR-101", "visit_kind": "on_site",
  "general_note": "Synthetic: recording gaps, Jordan Team informed",
  "snapshot": {"platform": "V2", "software_version": "SW 4.2.1", "motherboard_model": "MB-V2-B", "motherboard_serial": "MB-0001-B"},
  "issues": [{"component": "other", "other_component_text": "Camera harness", "issue": "Intermittent video loss"}],
  "actions": [{"action": "troubleshooting_performed"}],
  "jordan": {"report_url": "https://example.invalid/jordan/TEST-VC4-0001", "report_note": "Synthetic report", "reviewed_by": "Jordan Team (test)"}
}$j$::jsonb, false);
reset role;
select pg_temp.age_visit(pg_temp.vid('d1v2'), interval '5 days');
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
select public.confirm_jordan_resolution(pg_temp.vid('d1v2'));
select public.close_jordan_report(pg_temp.vid('d1v2'));
reset role;

select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd1v3', public.create_visit(jsonb_build_object(
  'imei', 'TEST-VC4-IMEI-0001', 'is_jordan', false, 'vehicle_number', 'TEST-VC4-CAR-10l', 'visit_kind', 'on_site',
  'general_note', 'Synthetic: repeat motherboard symptom; SIM and antenna replaced',
  'snapshot', jsonb_build_object('platform', 'V2', 'software_version', 'SW 4.3.0', 'motherboard_model', 'MB-V2-B',
                                 'motherboard_serial', 'MB-0001-B', 'sim_number', 'SIM-0001'),
  'issues', jsonb_build_array(jsonb_build_object('component', 'motherboard', 'issue', 'Slow boot',
              'previous_issue_id', (select i.id from public.visit_component_issues i join public.components c on c.id = i.component_id
                                    where i.visit_id = pg_temp.vid('d1v1') and c.code = 'motherboard')),
            jsonb_build_object('component', 'sim_modem', 'issue', 'No network')),
  'actions', jsonb_build_array(jsonb_build_object('action', 'component_replaced'), jsonb_build_object('action', 'antenna_replaced')),
  'replacements', jsonb_build_array(
     jsonb_build_object('replacement_kind', 'component', 'component', 'sim_modem', 'new_sim_number', 'SIM-0002'),
     jsonb_build_object('replacement_kind', 'component', 'component', 'antenna', 'new_part_model', 'ANT-4G'))), false);
-- Vehicle number typo corrected by the technician inside the window (this visit only)
select public.update_visit(pg_temp.vid('d1v3'), '{"vehicle_number": "TEST-VC4-CAR-101"}'::jsonb);
reset role;
select pg_temp.age_visit(pg_temp.vid('d1v3'), interval '2 hours');

-- Admin corrects the OLD visit after newer visits exist: the profile must not change
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd1v1_fix', public.update_visit(pg_temp.vid('d1v1'), $j${
  "snapshot": {"platform": "V2", "software_version": "SW 4.2.0", "motherboard_model": "MB-V2-A", "motherboard_serial": "MB-0001-A-CORRECTED",
               "pmm_hw_revision": "PMM rev C", "pmm_serial": "PMM-0001", "sim_number": "SIM-0001",
               "screen_status": "OK", "dotmatrix_status": "OK", "flespi_status": "Online", "ssh_status": "Reachable"}}$j$::jsonb);
reset role;

-- ===========================================================================
-- Device 2: Jordan report in Monitoring (active)
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd2v1', public.create_visit($j${
  "imei": "TEST-VC4-IMEI-0002", "is_jordan": true, "vehicle_number": "TEST-VC4-BUS-201", "visit_kind": "rma",
  "rma_removed_from_vehicle": "Yes", "general_note": "Synthetic: overheating under load", "pending_actions": "Waiting for Jordan feedback",
  "snapshot": {"platform": "V3", "v3_storage_config": "emmc_ssd", "software_version": "SW 5.0.1"},
  "storage": [{"drive_role": "os", "drive_type": "emmc", "model": "eMMC-32"}, {"drive_role": "recording", "drive_type": "ssd", "model": "SSD-512"}],
  "issues": [{"component": "pmm", "issue": "Thermal shutdown"}],
  "actions": [{"action": "thermal_pad_added"}, {"action": "heat_sink_added"}],
  "jordan": {"report_note": "Synthetic: logs sent"}
}$j$::jsonb, true);
select public.add_jordan_report_update(pg_temp.vid('d2v1'), 'Synthetic: Jordan Team asked for the thermal logs');
select public.add_jordan_report_update(pg_temp.vid('d2v1'), 'Synthetic: logs uploaded; Jordan Team reviewing');
reset role;
select pg_temp.age_visit(pg_temp.vid('d2v1'), interval '3 days');

-- ===========================================================================
-- Device 3: Normal visit closed by the timer, then an Admin exception used
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd3v1', public.create_visit($j${
  "imei": "TEST-VC4-IMEI-0003", "is_jordan": false, "vehicle_number": "TEST-VC4-CAR-301",
  "general_note": "Synthetic: wiring fault", "snapshot": {"platform": "V1"},
  "actions": [{"action": "wiring_repaired"}]}$j$::jsonb, true);
reset role;
select pg_temp.age_visit(pg_temp.vid('d3v1'), interval '2 days');
select public.close_expired_visits();
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd3_exc', public.grant_edit_exception(pg_temp.vid('d3v1'));
reset role;
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
select public.update_visit(pg_temp.vid('d3v1'), '{"general_note": "Synthetic: wiring fault (note added under an Admin exception)"}'::jsonb);
reset role;

-- ===========================================================================
-- Device 4: new device, readings not recorded; then a duplicate-IMEI attempt
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd4v1', public.create_visit(
  '{"imei": "TEST-VC4-IMEI-0004", "is_jordan": false, "general_note": "Synthetic: quick check, readings not recorded", "snapshot": {"platform": "V2"}}'::jsonb, true);
reset role;
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd4v2', public.create_visit(
  '{"imei": "  test-vc4-imei-0004", "is_jordan": false, "general_note": "Synthetic: same IMEI typed differently, confirmed as new"}'::jsonb, true);
reset role;
insert into log (scenario, outcome)
select 'duplicate IMEI attempt (confirmed "new" with other case/spaces)',
       case when (v ->> 'device_created')::boolean then 'UNEXPECTED: new device' else 'reused existing device' end
from r where k = 'd4v2';

-- ===========================================================================
-- Device 5: Jordan report deleted, Monitoring ran out in the bin, restored as Closed
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd5v1', public.create_visit(
  '{"imei": "TEST-VC4-IMEI-0005", "is_jordan": true, "vehicle_number": "TEST-VC4-CAR-501", "general_note": "Synthetic: deleted by mistake, restored"}'::jsonb, true);
reset role;
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
select public.soft_delete_visits(array[pg_temp.vid('d5v1')]);
reset role;
select pg_temp.age_visit(pg_temp.vid('d5v1'), interval '32 days');
update public.visits set deleted_at = now() - interval '4 days' where id = pg_temp.vid('d5v1');
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd5_restore', public.restore_visits(array[pg_temp.vid('d5v1')]);
reset role;

-- ===========================================================================
-- Device 6: Normal visit in the recycle bin
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd6v1', public.create_visit(
  '{"imei": "TEST-VC4-IMEI-0006", "is_jordan": false, "general_note": "Synthetic: duplicate entry, deleted"}'::jsonb, true);
reset role;
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
select public.soft_delete_visits(array[pg_temp.vid('d6v1')]);
reset role;

-- ===========================================================================
-- Device 7: Jordan report closed administratively, then reopened
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd7v1', public.create_visit(
  '{"imei": "TEST-VC4-IMEI-0007", "is_jordan": true, "vehicle_number": "TEST-VC4-BUS-701", "general_note": "Synthetic: closed administratively, then reopened"}'::jsonb, true);
reset role;
select pg_temp.age_visit(pg_temp.vid('d7v1'), interval '12 days');
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
select public.administrative_close(pg_temp.vid('d7v1'), 'Synthetic: vehicle off the road, customer request');
select public.reopen_jordan_report(pg_temp.vid('d7v1'));
reset role;

-- ===========================================================================
-- Device 8: Normal visit, window still open (active) by tech2
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from u;
set local role authenticated;
insert into r select 'd8v1', public.create_visit(
  '{"imei": "TEST-VC4-IMEI-0008", "is_jordan": false, "vehicle_number": "TEST-VC4-CAR-801", "general_note": "Synthetic: no issue found",
    "actions": [{"action": "no_corrective_action"}]}'::jsonb, true);
reset role;

-- Close whatever the timers have ended (as the per-minute job would)
select public.close_expired_visits();

-- Mark every VC-4 record as synthetic
update public.mnvr_devices set is_test_data = true where imei like 'TEST-VC4-%' or lower(imei) like 'test-vc4-%';
update public.fleet_vehicles set is_test_data = true where upper(vehicle_number) like 'TEST-VC4-%';
update public.visits set is_test_data = true
where device_id in (select id from public.mnvr_devices where imei like 'TEST-VC4-%');

-- Summary
select 'scenario: ' || scenario || ' -> ' || outcome from log order by n;
select rpad(k, 10) || ' ' || coalesce(v.status, '-') || case when v.deleted_at is not null then ' (in recycle bin)' else '' end
       || case when v.is_jordan then ' Jordan' else ' Normal' end
from r join public.visits v on v.id = (r.v ->> 'visit_id')::uuid order by k;
select 'devices: ' || count(*) || ', all test data: ' || bool_and(is_test_data) from public.mnvr_devices where imei like 'TEST-VC4-%';
select 'visits: ' || count(*) || ', all test data: ' || bool_and(is_test_data) from public.visits
where device_id in (select id from public.mnvr_devices where imei like 'TEST-VC4-%');

commit;
