-- Stage 2 SQL privilege tests (local only). Run as the database owner:
--   psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f scripts/security/stage2-privilege-test.sql
-- Everything runs in one transaction that is ROLLED BACK at the end, so the
-- throwaway objects created by P1/P2 never persist. Output: one PASS/FAIL line per test.
begin;

create temp table t_result(id text, description text, pass boolean, detail text) on commit drop;

-- P1: a new function created by postgres in public is not executable by PUBLIC or anon
create function public.zz_stage2_probe() returns int language sql as 'select 1';
insert into t_result select 'P1', 'new function in public: PUBLIC/anon no EXECUTE; authenticated/service_role EXECUTE (schema default)',
  not has_function_privilege('anon', 'public.zz_stage2_probe()', 'EXECUTE')
  and not exists (select 1 from aclexplode((select proacl from pg_proc where oid = 'public.zz_stage2_probe()'::regprocedure)) a where a.grantee = 0)
  and has_function_privilege('authenticated', 'public.zz_stage2_probe()', 'EXECUTE')
  and has_function_privilege('service_role', 'public.zz_stage2_probe()', 'EXECUTE'),
  (select proacl::text from pg_proc where oid = 'public.zz_stage2_probe()'::regprocedure);

-- P2: same in another schema (global default applies everywhere)
create schema zz_stage2_probe_schema;
create function zz_stage2_probe_schema.f() returns int language sql as 'select 1';
insert into t_result select 'P2', 'new function in another schema: no PUBLIC EXECUTE',
  not exists (select 1 from aclexplode((select proacl from pg_proc where oid = 'zz_stage2_probe_schema.f()'::regprocedure)) a where a.grantee = 0),
  (select coalesce(proacl::text, 'NULL (built-in default incl. PUBLIC)') from pg_proc where oid = 'zz_stage2_probe_schema.f()'::regprocedure);

-- P3: RLS helpers and app RPCs still executable by authenticated
insert into t_result select 'P3', 'authenticated keeps EXECUTE on RLS helpers and app RPCs',
  bool_and(has_function_privilege('authenticated', f, 'EXECUTE')), string_agg(f, ', ')
from unnest(array['public.is_admin()', 'public.is_active_user()', 'public.page_filtered_issues(jsonb,integer,integer,text,boolean)',
  'public.count_filtered_issues(jsonb)', 'public.issue_dashboard_kpis(jsonb)', 'public.get_field_suggestion_values(text,jsonb)',
  'public.create_maintenance_record(jsonb)', 'public.update_maintenance_record(jsonb)', 'public.delete_maintenance_records(uuid[])',
  'public.restore_maintenance_records(uuid[])', 'public.permanently_delete_maintenance_records(uuid[])']) f;

-- P4: audit functions not executable by PUBLIC, anon, authenticated or service_role
insert into t_result select 'P4', 'audit trigger functions: no EXECUTE for PUBLIC/anon/authenticated/service_role',
  not has_function_privilege('anon', 'public.tg_audit_row()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.tg_audit_row()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.tg_audit_log_immutable()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.tg_audit_log_immutable()', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.tg_audit_row()', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.tg_audit_log_immutable()', 'EXECUTE')
  and not exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.proname in ('tg_audit_row', 'tg_audit_log_immutable') and a.grantee = 0),
  null;

-- P5: audit_log table privileges exactly: authenticated SELECT (RLS: admins only); nobody else
insert into t_result select 'P5', 'audit_log grants: authenticated SELECT only; anon and service_role none',
  (select string_agg(coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type, ',' order by 1)
     from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.audit_log'::regclass and a.grantee <> 'postgres'::regrole)
  = 'authenticated:SELECT',
  (select string_agg(coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type, ',' order by 1)
     from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.audit_log'::regclass and a.grantee <> 'postgres'::regrole);

-- P6: RLS enabled on audit_log with an admin-only SELECT policy and nothing else
insert into t_result select 'P6', 'audit_log RLS on; only policy = admin SELECT',
  (select relrowsecurity from pg_class where oid = 'public.audit_log'::regclass)
  and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'audit_log') = 1
  and exists (select 1 from pg_policies where tablename = 'audit_log' and policyname = 'audit_log_select_admin' and cmd = 'SELECT' and qual = 'is_admin()'),
  null;

-- P7..P9: append-only even for the table owner
do $$
declare v text;
begin
  insert into public.audit_log (action, table_name) values ('UPDATE', 'zz_probe');
  begin update public.audit_log set table_name = 'x' where table_name = 'zz_probe'; v := 'not blocked';
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  insert into t_result values ('P7', 'owner UPDATE on audit_log is blocked', v like '42501%', v);
  begin delete from public.audit_log where table_name = 'zz_probe'; v := 'not blocked';
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  insert into t_result values ('P8', 'owner DELETE on audit_log is blocked', v like '42501%', v);
  begin truncate public.audit_log; v := 'not blocked';
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  insert into t_result values ('P9', 'owner TRUNCATE on audit_log is blocked', v like '42501%', v);
end $$;

-- P10: every audited legacy table has the audit trigger (later stages add
-- the trigger to their own tables, so this checks the 9 Stage 2 tables).
insert into t_result select 'P10', 'audit trigger present on all 9 Stage 2 audited tables',
  count(*) = 9, string_agg(t, ', ' order by t)
from unnest(array['issues', 'device', 'vehicles', 'device_vehicle_history', 'device_status',
                  'hardware', 'storage', 'replacements', 'profiles']) t
where exists (select 1 from pg_trigger g where g.tgname = 'audit_row' and not g.tgisinternal
              and g.tgrelid = ('public.' || t)::regclass);

-- P11: audit_log is not published to Realtime
insert into t_result select 'P11', 'audit_log is not in the realtime publication',
  not exists (select 1 from pg_publication_tables where tablename = 'audit_log'), null;

-- P12: global default privileges contain no PUBLIC EXECUTE for postgres
insert into t_result select 'P12', 'global default for postgres functions has no PUBLIC entry',
  exists (select 1 from pg_default_acl where defaclrole = 'postgres'::regrole and defaclnamespace = 0 and defaclobjtype = 'f')
  and not exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) a where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f' and a.grantee = 0),
  (select defaclacl::text from pg_default_acl where defaclrole = 'postgres'::regrole and defaclnamespace = 0 and defaclobjtype = 'f');

-- P13: the nightly purge (pg_cron, no API user) still works and is logged without an actor
do $$
declare v_id uuid; v_n int; v_purged jsonb;
begin
  select id into v_id from public.issues where deleted_at is null order by created_at desc limit 1;
  if v_id is null then
    insert into t_result values ('P13', 'nightly purge works and is logged (no actor)', false, 'no record available to test with');
    return;
  end if;
  update public.issues set deleted_at = now() - interval '31 days' where id = v_id;
  perform public.cleanup_expired_recycle_bin_issues();
  select count(*) into v_n from public.audit_log
   where table_name = 'issues' and record_id = v_id and action = 'DELETE' and actor_id is null and request_path is null;
  insert into t_result values ('P13', 'nightly purge works and is logged (no actor, no API path)',
    v_n = 1 and not exists (select 1 from public.issues where id = v_id), 'delete rows logged=' || v_n);
end $$;

-- P14: audit functions: owner postgres, empty search_path, only the writer is SECURITY DEFINER
insert into t_result select 'P14', 'audit functions: owner postgres, search_path empty, definer only on tg_audit_row',
  bool_and(p.proowner = 'postgres'::regrole
           and p.proconfig = array['search_path=""']
           and p.prosecdef = (p.proname = 'tg_audit_row'))
  and count(*) = 2,
  string_agg(p.proname || ' owner=' || p.proowner::regrole || ' definer=' || p.prosecdef || ' cfg=' || coalesce(array_to_string(p.proconfig, ';'), '-'), ' | ')
from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('tg_audit_row', 'tg_audit_log_immutable');

-- P15: if the audit insert fails, the business change is rolled back (no unaudited change)
do $$
declare v_id uuid; v_before text; v_after text; v_err text;
begin
  select id, issue_type into v_id, v_before from public.issues where deleted_at is null order by created_at limit 1;
  if v_id is null then
    insert into t_result values ('P15', 'audit failure aborts the business change', false, 'no record available to test with');
    return;
  end if;
  -- Make every audit insert fail, then try a business update.
  alter table public.audit_log add constraint zz_p15_reject check (false) not valid;
  begin
    update public.issues set issue_type = coalesce(issue_type, '') || '-P15' where id = v_id;
  exception when others then
    v_err := sqlstate || ' ' || sqlerrm;
  end;
  alter table public.audit_log drop constraint zz_p15_reject;
  select issue_type into v_after from public.issues where id = v_id;
  insert into t_result values ('P15', 'audit failure aborts the business change (issue unchanged)',
    v_err is not null and v_after is not distinct from v_before, coalesce(v_err, 'no error raised'));
end $$;

-- P16: client roles cannot run DDL on audit_log (cannot disable/drop its triggers)
insert into t_result select 'P16', 'anon/authenticated/service_role: not owner, no CREATE on schema public, no TRIGGER/TRUNCATE on audit_log',
  bool_and(not pg_has_role(r, 'postgres', 'MEMBER')
           and not has_schema_privilege(r, 'public', 'CREATE')
           and not has_table_privilege(r, 'public.audit_log', 'TRIGGER')
           and not has_table_privilege(r, 'public.audit_log', 'TRUNCATE')),
  null
from unnest(array['anon', 'authenticated', 'service_role']) r;

select case when pass then 'PASS' else 'FAIL' end || '  ' || rpad(id, 4) || ' ' || description || coalesce('  [' || detail || ']', '')
from t_result order by length(id), id;
select (count(*) filter (where pass))::text || '/' || count(*)::text || ' passed' from t_result;

rollback;
