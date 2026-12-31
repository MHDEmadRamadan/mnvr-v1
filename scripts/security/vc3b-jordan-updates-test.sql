-- VC-3b tests: add_jordan_report_update (BR-217, BR-228, BR-235, BR-242, decision C).
-- Runs as the real client role inside one transaction that is rolled back.
-- Deadlines are moved into the past with the guard trigger switched off for
-- that statement only (test harness, rolled back).
-- Needs test.tech1 (user), test.admin (admin) and one disabled admin is created here.
-- Usage: psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f scripts/security/vc3b-jordan-updates-test.sql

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


create temp table fx as
select
  (select id from public.profiles where email = 'test.tech1@example.invalid') as tech1,
  (select id from public.profiles where email = 'test.tech2@example.invalid') as tech2,
  (select id from public.profiles where email = 'test.admin@example.invalid') as admin;
grant select on fx to public;
select pg_temp.check('F0', 'fixtures present', tech1 is not null and tech2 is not null and admin is not null) from fx;

select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'j', public.create_visit('{"imei": "TEST-VC3B-IMEI-1", "is_jordan": true}'::jsonb, true);
insert into t_var select 'n', public.create_visit('{"imei": "TEST-VC3B-IMEI-2", "is_jordan": false}'::jsonb, true);
select pg_temp.must_pass('U1', 'technician adds an update to own report in Monitoring',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j'), '  Jordan asked for logs  ') $q$);
select pg_temp.must_fail('U2', 'empty update text is refused',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j'), '   ') $q$, 'VALIDATION:The update text is required');
select pg_temp.must_fail('U3', 'updates only for Jordan Reports',
  $q$ select public.add_jordan_report_update(pg_temp.vid('n'), 'x') $q$, 'VALIDATION:Updates belong');
select pg_temp.must_fail('U4', 'updates cannot be edited directly',
  $q$ update public.jordan_report_updates set body = 'changed' where visit_id = pg_temp.vid('j') $q$);
select pg_temp.must_fail('U5', 'updates cannot be inserted directly',
  $q$ insert into public.jordan_report_updates (visit_id, author_id, body) select pg_temp.vid('j'), tech1, 'direct' from fx $q$);
reset role;
select pg_temp.check('U1b', 'update stored trimmed, with the technician as author',
  body = 'Jordan asked for logs' and author_id = (select tech1 from fx))
from public.jordan_report_updates where visit_id = pg_temp.vid('j');

select set_config('request.jwt.claims', json_build_object('sub', tech2, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('U6', 'another technician cannot add updates',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j'), 'tech2') $q$, 'FORBIDDEN:Only the visit''s own technician');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select public.confirm_jordan_resolution(pg_temp.vid('j'));
reset role;
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_fail('U7', 'technician cannot add updates after Resolved without an exception',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j'), 'late') $q$, 'FORBIDDEN:The report is no longer in Monitoring');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select pg_temp.must_pass('U8', 'Admin adds an update to a Resolved report',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j'), 'Admin note') $q$);
insert into t_var select 'x', public.grant_edit_exception(pg_temp.vid('j'));
reset role;
select set_config('request.jwt.claims', json_build_object('sub', tech1, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
insert into t_var select 'u9', public.add_jordan_report_update(pg_temp.vid('j'), 'With exception');
reset role;
select pg_temp.check('U9', 'technician adds an update under an Admin exception; first use recorded; not extended',
  pg_temp.v('u9') ->> 'added_via' = 'exception' and e.first_used_at is not null and e.expires_at = e.granted_at + interval '24 hours')
from public.edit_exceptions e where e.id = (pg_temp.v('x') ->> 'exception_id')::uuid;
select pg_temp.check('U10', 'adding updates changed no status or timer',
  v.status = 'resolved' and v.monitoring_ends_at = v.monitoring_started_at + interval '30 days')
from public.visits v where v.id = pg_temp.vid('j');

select set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true) from fx;
set local role authenticated;
select public.soft_delete_visits(array[pg_temp.vid('j')]);
select pg_temp.must_fail('U11', 'no updates on a visit in the recycle bin',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j'), 'deleted') $q$, 'FORBIDDEN:A visit in the recycle bin');
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select pg_temp.must_fail('U12', 'anonymous cannot add updates',
  $q$ select public.add_jordan_report_update(pg_temp.vid('j'), 'anon') $q$, 'permission denied');
reset role;
select pg_temp.check('U13', 'EXECUTE: authenticated only; SECURITY DEFINER with empty search_path',
  has_function_privilege('authenticated', 'public.add_jordan_report_update(uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.add_jordan_report_update(uuid, text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.add_jordan_report_update(uuid, text)', 'EXECUTE')
  and (select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.add_jordan_report_update(uuid, text)'::regprocedure));
select pg_temp.check('U14', 'audit: updates recorded with their authors',
  (select count(*) from public.audit_log where table_name = 'jordan_report_updates' and action = 'INSERT'
     and visit_id = pg_temp.vid('j')) = 3);

select case when pass then 'PASS' else 'FAIL' end || '  ' || rpad(id, 4) || ' ' || description || coalesce('  [' || detail || ']', '')
from t_result order by left(id, 1), length(id), id;
select (count(*) filter (where pass))::text || '/' || count(*)::text || ' passed' from t_result;

rollback;
