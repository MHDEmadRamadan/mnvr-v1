-- VC-3 tests: Jordan lifecycle, administrative closure, reopening, timers,
-- recycle bin (soft delete, restore, purge) and Device Profile rebuild.
-- Runs as the real client role inside one transaction that is rolled back.
-- Deadlines are moved into the past with the guard trigger switched off for
-- that statement only (test harness, rolled back).
-- Needs test.tech1 (user), test.admin (admin) and one disabled admin is created here.
-- Usage: psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f scripts/security/vc3-lifecycle-test.sql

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

-- A disabled Admin for the "valid token, disabled account" case (rolled back)
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'test.vc3.disabled.admin@example.invalid', '', now(), now(), now());
update public.profiles set role = 'admin', disabled_at = now() where id = '00000000-0000-4000-8000-0000000000d1';

create temp table fx as
select
  (select id from public.profiles where email = 'test.tech1@example.invalid') as tech1,
  (select id from public.profiles where email = 'test.admin@example.invalid') as admin,
  '00000000-0000-4000-8000-0000000000d1'::uuid as disabled_admin;
grant select on fx to public;
select pg_temp.check('F0', 'fixtures present', tech1 is not null and admin is not null
  and exists (select 1 from public.profiles where id = disabled_admin and role = 'admin' and disabled_at is not null)) from fx;

-- Visits created by the technician through VC-2
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'n1', public.create_visit('{"imei": "TEST-VC3-IMEI-1", "is_jordan": false, "general_note": "n1",
  "snapshot": {"motherboard_serial": "MB-OLD"}}'::jsonb, true);
insert into t_var select 'n2', public.create_visit('{"imei": "TEST-VC3-IMEI-1", "is_jordan": false, "general_note": "n2",
  "snapshot": {"motherboard_serial": "MB-NEW"}}'::jsonb, false);
insert into t_var select 'n3', public.create_visit('{"imei": "TEST-VC3-IMEI-3", "is_jordan": false}'::jsonb, true);
insert into t_var select 'j1', public.create_visit('{"imei": "TEST-VC3-IMEI-J1", "is_jordan": true, "general_note": "j1"}'::jsonb, true);
insert into t_var select 'j2', public.create_visit('{"imei": "TEST-VC3-IMEI-J2", "is_jordan": true}'::jsonb, true);
insert into t_var select 'j3', public.create_visit('{"imei": "TEST-VC3-IMEI-J3", "is_jordan": true}'::jsonb, true);
insert into t_var select 'j4', public.create_visit('{"imei": "TEST-VC3-IMEI-J4", "is_jordan": true}'::jsonb, true);

-- ===========================================================================
-- Only an active Admin runs lifecycle steps
-- ===========================================================================
select pg_temp.must_fail('A1', 'technician cannot confirm a resolution',
  $q$ select public.confirm_jordan_resolution(pg_temp.vid('j1')) $q$, 'FORBIDDEN:Active administrator');
select pg_temp.must_fail('A2', 'technician cannot close administratively',
  $q$ select public.administrative_close(pg_temp.vid('j1'), 'tech says so') $q$, 'FORBIDDEN:Active administrator');
select pg_temp.must_fail('A3', 'technician cannot reopen',
  $q$ select public.reopen_jordan_report(pg_temp.vid('j1')) $q$, 'FORBIDDEN:Active administrator');
select pg_temp.must_fail('A4', 'technician cannot delete visits (BR-94 item 4)',
  $q$ select public.soft_delete_visits(array[pg_temp.vid('n1')]) $q$, 'FORBIDDEN:Only an Admin can delete');
select pg_temp.must_fail('A5', 'technician cannot restore visits',
  $q$ select public.restore_visits(array[pg_temp.vid('n1')]) $q$, 'FORBIDDEN:Only an Admin can restore');
select pg_temp.must_fail('A6', 'technician cannot close a report directly in the table',
  $q$ update public.visits set status = 'closed' where id = pg_temp.vid('j1') $q$);
select pg_temp.must_fail('A7', 'clients cannot run the timer job',
  $q$ select public.close_expired_visits() $q$, 'permission denied');
select pg_temp.must_fail('A8', 'clients cannot run the purge',
  $q$ select public.purge_expired_visits() $q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', disabled_admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('A9', 'a disabled Admin with a valid token is refused',
  $q$ select public.confirm_jordan_resolution(pg_temp.vid('j1')) $q$, 'FORBIDDEN:Active user required');
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select pg_temp.must_fail('A10', 'anonymous cannot run lifecycle functions',
  $q$ select public.reopen_jordan_report(pg_temp.vid('j1')) $q$, 'permission denied');
reset role;

-- ===========================================================================
-- Jordan path 1: confirm -> Resolved -> manual close (BR-220, BR-224, BR-227)
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('J1', 'a Normal visit is not confirmed as resolved',
  $q$ select public.confirm_jordan_resolution(pg_temp.vid('n1')) $q$, 'VALIDATION:Only a Jordan');
select pg_temp.must_fail('J2', 'a report in Monitoring cannot be closed manually (confirm first)',
  $q$ select public.close_jordan_report(pg_temp.vid('j1')) $q$, 'VALIDATION:Only a Resolved');
select pg_temp.must_pass('J3', 'Admin confirms the resolution',
  $q$ select public.confirm_jordan_resolution(pg_temp.vid('j1')) $q$);
reset role;
select pg_temp.check('J3b', 'Resolved, by the Admin; Monitoring dates and data fields kept',
  v.status = 'resolved' and v.resolved_by = (select admin from fx) and v.resolved_at is not null
  and v.monitoring_ends_at = v.monitoring_started_at + interval '30 days' and v.general_note = 'j1' and v.closed_at is null)
from public.visits v where v.id = pg_temp.vid('j1');
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('J4', 'cannot confirm twice',
  $q$ select public.confirm_jordan_resolution(pg_temp.vid('j1')) $q$, 'VALIDATION:Only a report in Monitoring');
select pg_temp.must_pass('J5', 'Admin closes the Resolved report',
  $q$ select public.close_jordan_report(pg_temp.vid('j1')) $q$);
select pg_temp.must_fail('J6', 'a Normal visit is not closed manually (it closes after 24 h)',
  $q$ select public.close_jordan_report(pg_temp.vid('n1')) $q$, 'VALIDATION:Normal visits close automatically');
reset role;
select pg_temp.check('J5b', 'Closed (manual), Closed By / At recorded, resolution kept',
  v.status = 'closed' and v.closure_type = 'manual' and v.closed_by = (select admin from fx) and v.resolved_at is not null)
from public.visits v where v.id = pg_temp.vid('j1');
select pg_temp.check('J5c', 'status history: first_save, confirm_resolution, manual_close (append-only)',
  array(select event_kind from public.visit_status_events where visit_id = pg_temp.vid('j1') order by event_kind)
  = array['confirm_resolution', 'first_save', 'manual_close']);

-- ===========================================================================
-- Path 3: administrative closure (BR-237, BR-245)
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('C1', 'Closure Reason is mandatory (missing)',
  $q$ select public.administrative_close(pg_temp.vid('j2'), null) $q$, 'VALIDATION:Closure Reason is required');
select pg_temp.must_fail('C2', 'Closure Reason is mandatory (blank)',
  $q$ select public.administrative_close(pg_temp.vid('j2'), '   ') $q$, 'VALIDATION:Closure Reason is required');
select pg_temp.must_fail('C3', 'administrative closure only from Monitoring',
  $q$ select public.administrative_close(pg_temp.vid('j1'), 'already closed') $q$, 'VALIDATION:Administrative closure applies');
select pg_temp.must_fail('C4', 'administrative closure is not for Normal visits',
  $q$ select public.administrative_close(pg_temp.vid('n1'), 'normal') $q$, 'VALIDATION:Administrative closure applies');
select pg_temp.must_pass('C5', 'Admin closes administratively with a reason',
  $q$ select public.administrative_close(pg_temp.vid('j2'), '  Customer withdrew the device  ') $q$);
reset role;
select pg_temp.check('C5b', 'closure, not a resolution: Closed By / At / Reason, no Resolved timestamp',
  v.status = 'closed' and v.closure_type = 'administrative' and v.closure_reason = 'Customer withdrew the device'
  and v.closed_by = (select admin from fx) and v.closed_at is not null and v.resolved_at is null)
from public.visits v where v.id = pg_temp.vid('j2');
select pg_temp.check('C5c', 'the reason is in the status history',
  exists (select 1 from public.visit_status_events where visit_id = pg_temp.vid('j2') and event_kind = 'administrative_close'
          and reason = 'Customer withdrew the device' and actor_id = (select admin from fx)));

-- ===========================================================================
-- Reopening (BR-232, BR-238, BR-243)
-- ===========================================================================
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('R1', 'Admin reopens an administratively closed report',
  $q$ select public.reopen_jordan_report(pg_temp.vid('j2')) $q$);
select pg_temp.must_pass('R2', 'Admin reopens a manually closed report',
  $q$ select public.reopen_jordan_report(pg_temp.vid('j1')) $q$);
select pg_temp.must_fail('R3', 'a report in Monitoring cannot be reopened',
  $q$ select public.reopen_jordan_report(pg_temp.vid('j3')) $q$, 'VALIDATION:Only a Closed');
reset role;
update public.visits set status = 'closed', closed_at = now(), closure_type = 'auto_edit_window' where id = pg_temp.vid('n3');
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('R4', 'a Closed Normal Visit cannot be reopened (BR-243)',
  $q$ select public.reopen_jordan_report(pg_temp.vid('n3')) $q$, 'VALIDATION:A Closed Normal Visit cannot be reopened');
reset role;
select pg_temp.check('R1b', 'reopened: same visit, Monitoring, new 30-day period from now, closure cleared',
  v.status = 'monitoring' and v.monitoring_started_at = now() and v.monitoring_ends_at = now() + interval '30 days'
  and v.closed_at is null and v.closure_type is null and v.closure_reason is null and v.resolved_at is null
  and (select count(*) from public.jordan_reports where visit_id = v.id) = 1)
from public.visits v where v.id = pg_temp.vid('j2');
select pg_temp.check('R1c', 'earlier closure kept in the history and audit log',
  (select count(*) from public.visit_status_events where visit_id = pg_temp.vid('j2')) = 3
  and exists (select 1 from public.audit_log where table_name = 'visits' and record_id = pg_temp.vid('j2')
              and old_values ->> 'closure_reason' = 'Customer withdrew the device' and actor_id = (select admin from fx)));

-- ===========================================================================
-- Timers (BR-208, BR-226)
-- ===========================================================================
alter table public.visits disable trigger visits_immutable_fields;
update public.visits set first_saved_at = now() - interval '25 hours', edit_window_ends_at = now() - interval '1 hour'
where id = pg_temp.vid('n1');
alter table public.visits enable trigger visits_immutable_fields;
update public.visits set monitoring_started_at = now() - interval '31 days', monitoring_ends_at = now() - interval '1 day'
where id = pg_temp.vid('j3');

select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('T1', 'cannot confirm a report whose 30 days have ended',
  $q$ select public.confirm_jordan_resolution(pg_temp.vid('j3')) $q$, 'VALIDATION:The 30-day Monitoring period has ended');
select pg_temp.must_fail('T2', 'cannot close administratively after the 30 days',
  $q$ select public.administrative_close(pg_temp.vid('j3'), 'late') $q$, 'VALIDATION:The 30-day Monitoring period has ended');
reset role;

insert into t_var select 'job', to_jsonb(public.close_expired_visits());
select pg_temp.check('T3', 'timer job closed exactly the two expired visits', (pg_temp.v('job'))::int = 2, pg_temp.v('job')::text);
select pg_temp.check('T4', 'Normal past 24 h: Closed (auto_edit_window) at the deadline',
  v.status = 'closed' and v.closure_type = 'auto_edit_window' and v.closed_at = v.edit_window_ends_at and v.closed_by is null)
from public.visits v where v.id = pg_temp.vid('n1');
select pg_temp.check('T5', 'Jordan past 30 days: Closed (auto_monitoring), not Resolved',
  v.status = 'closed' and v.closure_type = 'auto_monitoring' and v.closed_at = v.monitoring_ends_at and v.resolved_at is null)
from public.visits v where v.id = pg_temp.vid('j3');
select pg_temp.check('T6', 'visits still within their timers were not touched',
  (select status from public.visits where id = pg_temp.vid('n2')) = 'resolved'
  and (select status from public.visits where id = pg_temp.vid('j4')) = 'monitoring'
  and (select status from public.visits where id = pg_temp.vid('j2')) = 'monitoring');
select pg_temp.check('T7', 'running the job again changes nothing', public.close_expired_visits() = 0);

-- ===========================================================================
-- Recycle bin (BR-94, BR-246)
-- ===========================================================================
select pg_temp.check('B0', 'before delete the profile follows the latest visit n2',
  source_visit_id = pg_temp.vid('n2') and motherboard_serial = 'MB-NEW')
from public.device_profiles where device_id = (pg_temp.v('n1') ->> 'device_id')::uuid;

select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('B1', 'Admin moves the latest visit and a Jordan visit to the recycle bin',
  $q$ select public.soft_delete_visits(array[pg_temp.vid('n2'), pg_temp.vid('j4')]) $q$);
select pg_temp.must_fail('B2', 'deleting an already deleted visit is refused (nothing half-done)',
  $q$ select public.soft_delete_visits(array[pg_temp.vid('n2'), pg_temp.vid('n3')]) $q$, 'VALIDATION:Some visits');
select pg_temp.must_fail('B3', 'no lifecycle step on a visit in the recycle bin',
  $q$ select public.administrative_close(pg_temp.vid('j4'), 'in bin') $q$, 'FORBIDDEN:A visit in the recycle bin');
reset role;
select pg_temp.check('B2b', 'the refused batch left n3 untouched', deleted_at is null) from public.visits where id = pg_temp.vid('n3');
select pg_temp.check('B4', 'deleted visit keeps its status and timestamps; Deleted By / At recorded',
  v.status = 'resolved' and v.deleted_by = (select admin from fx) and v.deleted_at = now()
  and v.edit_window_ends_at = v.first_saved_at + interval '24 hours')
from public.visits v where v.id = pg_temp.vid('n2');
select pg_temp.check('B5', 'profile rebuilt from the remaining visit n1 when the latest went to the bin',
  source_visit_id = pg_temp.vid('n1') and motherboard_serial = 'MB-OLD')
from public.device_profiles where device_id = (pg_temp.v('n1') ->> 'device_id')::uuid;
select pg_temp.check('B6', 'timer job leaves deleted visits alone',
  (select count(*) from public.visits where id in (pg_temp.vid('n2'), pg_temp.vid('j4')) and status <> 'closed') = 2);

-- Timers keep running while deleted: both expire in the bin
alter table public.visits disable trigger visits_immutable_fields;
update public.visits set first_saved_at = now() - interval '24 hours 30 minutes', edit_window_ends_at = now() - interval '30 minutes'
where id = pg_temp.vid('n2');
alter table public.visits enable trigger visits_immutable_fields;
update public.visits set monitoring_started_at = now() - interval '35 days', monitoring_ends_at = now() - interval '5 days',
  deleted_at = now() - interval '10 days' where id = pg_temp.vid('j4');
select public.close_expired_visits();

select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'rs', public.restore_visits(array[pg_temp.vid('n2'), pg_temp.vid('j4')]);
reset role;
select pg_temp.check('B7', 'restore returned both, both closed because their timers ran out',
  (pg_temp.v('rs') ->> 'restored')::int = 2 and (pg_temp.v('rs') ->> 'closed_on_restore')::int = 2, pg_temp.v('rs')::text);
select pg_temp.check('B8', 'restored Normal past 24 h is Closed; window not restarted (scenario 17)',
  v.status = 'closed' and v.closure_type = 'auto_edit_window' and v.closed_at = v.edit_window_ends_at
  and v.edit_window_ends_at = v.first_saved_at + interval '24 hours' and v.deleted_at is null and v.deleted_by is null)
from public.visits v where v.id = pg_temp.vid('n2');
select pg_temp.check('B9', 'restored Jordan past 30 days is Closed (auto_monitoring); period not restarted',
  v.status = 'closed' and v.closure_type = 'auto_monitoring' and v.closed_at = v.monitoring_ends_at
  and v.monitoring_ends_at < now())
from public.visits v where v.id = pg_temp.vid('j4');
select pg_temp.check('B10', 'restore recorded as restore_expired with the Admin',
  (select count(*) from public.visit_status_events where visit_id in (pg_temp.vid('n2'), pg_temp.vid('j4'))
     and event_kind = 'restore_expired' and actor_id = (select admin from fx)) = 2);
select pg_temp.check('B11', 'profile follows n2 again after restore',
  source_visit_id = pg_temp.vid('n2') and motherboard_serial = 'MB-NEW')
from public.device_profiles where device_id = (pg_temp.v('n1') ->> 'device_id')::uuid;

-- Restore of a visit whose timer has not run out keeps it as it was
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select public.soft_delete_visits(array[pg_temp.vid('j2')]);
insert into t_var select 'rs2', public.restore_visits(array[pg_temp.vid('j2')]);
reset role;
select pg_temp.check('B12', 'restore within the timer: still Monitoring, same deadline',
  v.status = 'monitoring' and v.monitoring_ends_at = now() + interval '30 days'
  and (pg_temp.v('rs2') ->> 'closed_on_restore')::int = 0)
from public.visits v where v.id = pg_temp.vid('j2');

-- Restore is refused after 30 days in the bin
update public.visits set deleted_at = now() - interval '30 days', deleted_by = (select admin from fx) where id = pg_temp.vid('n3');
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('B13', 'restore refused after 30 days in the recycle bin',
  $q$ select public.restore_visits(array[pg_temp.vid('n3')]) $q$, 'VALIDATION:Visit');
reset role;

-- ===========================================================================
-- Purge (BR-94 item 5)
-- ===========================================================================
-- n1's issue is referenced by a later visit; n1 goes to the bin for 31 days
insert into public.visit_component_issues (visit_id, component_id, issue)
select pg_temp.vid('n1'), id, 'old issue' from public.components where code = 'pmm';
insert into public.visit_component_issues (visit_id, component_id, issue, previous_issue_id)
select pg_temp.vid('n2'), c.id, 'again', i.id from public.components c, public.visit_component_issues i
where c.code = 'pmm' and i.visit_id = pg_temp.vid('n1');
update public.visits set deleted_at = now() - interval '31 days', deleted_by = (select admin from fx) where id = pg_temp.vid('n1');
insert into public.edit_exceptions (visit_id, technician_id, granted_by, granted_at, expires_at)
select pg_temp.vid('n1'), tech1, admin, now(), now() + interval '24 hours' from fx;

select pg_temp.must_fail('P0', 'append-only history cannot be deleted outside the purge, even by the owner',
  $q$ delete from public.visit_status_events where visit_id = pg_temp.vid('n1') $q$, 'FORBIDDEN:');
insert into t_var select 'purge', to_jsonb(public.purge_expired_visits());
select pg_temp.check('P1', 'purge deleted the two visits older than 30 days in the bin (n1, n3)',
  (pg_temp.v('purge'))::int = 2 and not exists (select 1 from public.visits where id in (pg_temp.vid('n1'), pg_temp.vid('n3'))),
  pg_temp.v('purge')::text);
select pg_temp.check('P2', 'their snapshot, issues, status history and exceptions went with them',
  not exists (select 1 from public.visit_snapshots where visit_id = pg_temp.vid('n1'))
  and not exists (select 1 from public.visit_status_events where visit_id = pg_temp.vid('n1'))
  and not exists (select 1 from public.edit_exceptions where visit_id = pg_temp.vid('n1')));
select pg_temp.check('P3', 'the audit log keeps the purged visit''s history',
  exists (select 1 from public.audit_log where table_name = 'visits' and record_id = pg_temp.vid('n1') and action = 'DELETE')
  and exists (select 1 from public.audit_log where table_name = 'visits' and record_id = pg_temp.vid('n1') and action = 'INSERT'));
select pg_temp.check('P4', 'the later visit keeps its issue; only the dangling link was cleared',
  i.issue = 'again' and i.previous_issue_id is null)
from public.visit_component_issues i join public.components c on c.id = i.component_id
where i.visit_id = pg_temp.vid('n2') and c.code = 'pmm';
select pg_temp.check('P5', 'other visits untouched by the purge',
  (select count(*) from public.visits where id in (pg_temp.vid('n2'), pg_temp.vid('j1'), pg_temp.vid('j2'),
                                                   pg_temp.vid('j3'), pg_temp.vid('j4'))) = 5);
select pg_temp.check('P6', 'after the purge, deleting history is refused again',
  (select current_setting('app.vc_purge', true)) = 'off');

-- ===========================================================================
-- Privileges and jobs
-- ===========================================================================
select pg_temp.check('G1', 'six lifecycle functions: authenticated only; timer/purge: no client role',
  (select bool_and(has_function_privilege('authenticated', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE')
                   and not has_function_privilege('service_role', f, 'EXECUTE'))
   from unnest(array['public.confirm_jordan_resolution(uuid)', 'public.close_jordan_report(uuid)',
                     'public.administrative_close(uuid, text)', 'public.reopen_jordan_report(uuid)',
                     'public.soft_delete_visits(uuid[])', 'public.restore_visits(uuid[])']) f)
  and (select bool_and(not has_function_privilege(r, f, 'EXECUTE'))
       from unnest(array['public.close_expired_visits()', 'public.purge_expired_visits()',
                         'public.vc_apply_device_profile(uuid)', 'public.vc_rebuild_device_profile(uuid)',
                         'public.vc_lock_visit_for_admin(uuid)', 'public.tg_vc_append_only()']) f,
            unnest(array['anon', 'authenticated', 'service_role']) r));
select pg_temp.check('G2', 'timer job every minute and daily purge are scheduled',
  exists (select 1 from cron.job where jobname = 'vc-close-expired-visits' and schedule = '* * * * *')
  and exists (select 1 from cron.job where jobname = 'vc-purge-expired-visits' and schedule = '15 3 * * *'));
select pg_temp.check('G3', 'client lifecycle functions are SECURITY DEFINER with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""']) from pg_proc p
   where p.proname in ('confirm_jordan_resolution', 'close_jordan_report', 'administrative_close', 'reopen_jordan_report',
                       'soft_delete_visits', 'restore_visits', 'close_expired_visits', 'purge_expired_visits')
     and p.pronamespace = 'public'::regnamespace));

select case when pass then 'PASS' else 'FAIL' end || '  ' || rpad(id, 4) || ' ' || description || coalesce('  [' || detail || ']', '')
from t_result order by left(id, 1), length(id), id;
select (count(*) filter (where pass))::text || '/' || count(*)::text || ' passed' from t_result;

rollback;
