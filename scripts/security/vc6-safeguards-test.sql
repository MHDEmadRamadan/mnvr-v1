-- VC-6 tests: recycle bin readable by Admins only, outdated and repeated saves, Monitoring end, and the
-- Device Profile after edits, deletes and replacements. One transaction, rolled back.
-- Needs the local test users test.tech1 (role user) and test.admin (role admin).
-- Usage: psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f scripts/security/vc6-safeguards-test.sql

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

create function pg_temp.dp(p_k text) returns public.device_profiles language sql stable as $$
  select p.* from public.device_profiles p where p.device_id = (select (v ->> 'device_id')::uuid from t_var where k = p_k) $$;

grant execute on function pg_temp.dp(text) to public;

create temp table fx as select
  (select id from public.profiles where email = 'test.tech1@example.invalid') as tech1,
  (select id from public.profiles where email = 'test.tech2@example.invalid') as tech2,
  (select id from public.profiles where email = 'test.admin@example.invalid') as admin;
grant select on fx to public;
select pg_temp.check('F0', 'fixtures present', tech1 is not null and tech2 is not null and admin is not null) from fx;

-- As the technician ---------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;

-- Repeated first Save
insert into t_var select 'r1', public.create_visit('{"visit_id": "00000000-0000-4000-8000-00000000c601", "imei": "TEST-VC6-R", "is_jordan": false, "general_note": "first"}'::jsonb, true);
insert into t_var select 'r2', public.create_visit('{"visit_id": "00000000-0000-4000-8000-00000000c601", "imei": "TEST-VC6-R", "is_jordan": false, "general_note": "again"}'::jsonb, true);
select pg_temp.check('R1', 'a repeated Save with the same id returns the saved visit, and says so',
  pg_temp.vid('r1') = '00000000-0000-4000-8000-00000000c601' and pg_temp.vid('r2') = pg_temp.vid('r1') and (pg_temp.v('r2') ->> 'already_saved')::boolean
  and not (pg_temp.v('r1') ? 'already_saved'));
select pg_temp.check('R2', 'only one visit exists, with the first values', count(*) = 1 and min(general_note) = 'first')
  from public.visits where device_id = (pg_temp.v('r1') ->> 'device_id')::uuid;
insert into t_var select 'r3', public.create_visit('{"imei": "TEST-VC6-R", "is_jordan": false}'::jsonb, true);
select pg_temp.check('R3', 'without an id every Save is a new visit, as before', pg_temp.vid('r3') <> pg_temp.vid('r1'));

-- Outdated copy
select pg_temp.must_fail('S1', 'a save from an outdated copy is refused',
  $q$ select public.update_visit(pg_temp.vid('r1'), '{"loaded_updated_at": "2026-01-01T00:00:00+00:00", "general_note": "stale"}'::jsonb) $q$, 'VALIDATION:This visit changed');
select pg_temp.must_pass('S2', 'a save from the current copy is accepted',
  $q$ select public.update_visit(v.id, jsonb_build_object('loaded_updated_at', v.updated_at, 'general_note', 'fresh')) from public.visits v where v.id = pg_temp.vid('r1') $q$);
select pg_temp.must_pass('S3', 'a save without the marker works as before',
  $q$ select public.update_visit(pg_temp.vid('r1'), '{"general_note": "plain"}'::jsonb) $q$);

-- Device Profile
insert into t_var select 'p1', public.create_visit('{"imei": "TEST-VC6-P", "is_jordan": false, "snapshot": {"platform": "V3", "v3_storage_config": "emmc_ssd",
  "motherboard_model": "M1", "motherboard_serial": "OLD-1", "pmm_serial": "PMM-1", "pmm_hw_revision": "REV-1"}}'::jsonb, true);
insert into t_var select 'p2', public.create_visit('{"imei": "TEST-VC6-P", "is_jordan": false, "snapshot": {"sim_number": "WRONG"}}'::jsonb, false);
select pg_temp.check('P1', 'a value the newest visit did not record keeps the earlier one', (x).motherboard_serial = 'OLD-1' and (x).sim_number = 'WRONG') from (select pg_temp.dp('p1') x) q;
select pg_temp.must_pass('P2a', 'the technician clears the wrong SIM number', $q$ select public.update_visit(pg_temp.vid('p2'), '{"snapshot": {}}'::jsonb) $q$);
select pg_temp.check('P2', 'a cleared value leaves the profile', (x).sim_number is null and (x).motherboard_serial = 'OLD-1' and (x).source_visit_id = pg_temp.vid('p2')) from (select pg_temp.dp('p1') x) q;
insert into t_var select 'p3', public.create_visit('{"imei": "TEST-VC6-P", "is_jordan": false, "actions": [{"action": "component_replaced"}, {"action": "platform_conversion", "conversion_from": "V3", "conversion_to": "V2"}],
  "replacements": [{"replacement_kind": "component", "component": "motherboard", "part_condition": "new", "new_part_model": "M2"},
                   {"replacement_kind": "component", "component": "pmm", "part_condition": "new", "new_serial": "PMM-2"}]}'::jsonb, false);
select pg_temp.check('P3', 'after a replacement the old part''s serial and revision are not shown as current',
  (x).motherboard_model = 'M2' and (x).motherboard_serial is null and (x).pmm_serial = 'PMM-2' and (x).pmm_hw_revision is null) from (select pg_temp.dp('p1') x) q;
select pg_temp.check('P4', 'no V3 storage configuration after a conversion to V2', (x).platform = 'V2' and (x).v3_storage_config is null) from (select pg_temp.dp('p1') x) q;

-- Repeat issue
insert into t_var select 'i1', public.create_visit('{"imei": "TEST-VC6-I", "is_jordan": false, "issues": [{"component": "pmm", "issue": "a"}]}'::jsonb, true);
insert into t_var select 'i2', public.create_visit(jsonb_build_object('imei', 'TEST-VC6-I', 'is_jordan', false, 'issues', jsonb_build_array(jsonb_build_object('component', 'pmm', 'issue', 'a',
  'previous_issue_id', (select id from public.visit_component_issues where visit_id = pg_temp.vid('i1'))))), false);
select pg_temp.must_fail('I1', 'removing an issue that a later visit refers to is refused in plain words',
  $q$ select public.update_visit(pg_temp.vid('i1'), '{"issues": []}'::jsonb) $q$, 'VALIDATION:A later visit refers');
select pg_temp.must_pass('I2', 'the later visit can drop its own issue', $q$ select public.update_visit(pg_temp.vid('i2'), '{"issues": []}'::jsonb) $q$);

-- Monitoring end
insert into t_var select 'j1', public.create_visit('{"imei": "TEST-VC6-J", "is_jordan": true}'::jsonb, true);
select pg_temp.must_pass('J1', 'the technician edits while in Monitoring', $q$ select public.update_visit(pg_temp.vid('j1'), '{"general_note": "x"}'::jsonb) $q$);
reset role;
set local session_replication_role = replica;
update public.visits set first_saved_at = now() - interval '31 days', monitoring_started_at = now() - interval '31 days', monitoring_ends_at = now() - interval '1 day' where id = pg_temp.vid('j1');
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.must_fail('J2', 'no technician edit after the 30 days, even before the timer job ran',
  $q$ select public.update_visit(pg_temp.vid('j1'), '{"general_note": "y"}'::jsonb) $q$, 'FORBIDDEN:The editing period has ended');
select pg_temp.must_fail('J3', 'no technician update after the 30 days either',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j1'), 'late') $q$, 'FORBIDDEN:The report is no longer in Monitoring');

-- Someone else's id
select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
select pg_temp.must_fail('R4', 'another technician cannot use the id of an existing visit',
  $q$ select public.create_visit('{"visit_id": "00000000-0000-4000-8000-00000000c601", "imei": "TEST-VC6-R", "is_jordan": false}'::jsonb, true) $q$, 'FORBIDDEN:This visit already exists');

-- As the Admin: recycle bin ---------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
select public.grant_edit_exception(pg_temp.vid('p1'));
select pg_temp.must_pass('D0', 'Admin deletes the oldest visit of the device', $q$ select public.soft_delete_visits(array[pg_temp.vid('p1')]) $q$);
select pg_temp.check('D1', 'what only the deleted visit recorded leaves the profile', (x).source_visit_id = pg_temp.vid('p3') and (x).motherboard_model = 'M2'
  and (select count(*) from public.visit_snapshots where visit_id = pg_temp.vid('p1')) = 1) from (select pg_temp.dp('p1') x) q;
select pg_temp.must_pass('D2a', 'and the newest one', $q$ select public.soft_delete_visits(array[pg_temp.vid('p3')]) $q$);
select pg_temp.check('D2', 'the remaining visit recorded nothing, so the profile is empty', (x).source_visit_id = pg_temp.vid('p2') and (x).motherboard_serial is null and (x).platform is null) from (select pg_temp.dp('p1') x) q;
select pg_temp.check('D3', 'the Admin reads visits in the recycle bin', count(*) = 2) from public.visits where id in (pg_temp.vid('p1'), pg_temp.vid('p3'));
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
select pg_temp.check('D4', 'the technician does not, not even their own', count(*) = 0) from public.visits where id in (pg_temp.vid('p1'), pg_temp.vid('p3'));
select pg_temp.check('D5', 'nor anything recorded with them',
  (select count(*) from public.visit_snapshots where visit_id = pg_temp.vid('p1')) + (select count(*) from public.visit_replacements where visit_id = pg_temp.vid('p3'))
  + (select count(*) from public.visit_actions where visit_id = pg_temp.vid('p3')) + (select count(*) from public.visit_status_events where visit_id = pg_temp.vid('p1')) = 0);
select pg_temp.check('D5b', 'nor the 24-hour exception given on it', count(*) = 0) from public.edit_exceptions where visit_id = pg_temp.vid('p1');
select pg_temp.check('D6', 'other visits stay readable, with their details', (select count(*) from public.visits where id = pg_temp.vid('p2')) = 1
  and (select count(*) from public.visit_snapshots where visit_id = pg_temp.vid('p2')) = 1);
reset role;

select case when pass then 'PASS' else 'FAIL' end || '  ' || rpad(id, 4) || ' ' || description || coalesce('  [' || detail || ']', '')
from t_result order by left(id, 1), length(id), id;
select (count(*) filter (where pass))::text || '/' || count(*)::text || ' passed' from t_result;

rollback;
