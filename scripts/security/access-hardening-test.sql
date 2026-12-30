-- Checks for 20261230100000 (last active admin, visitor access) and the direct-access rules.
-- Writes nothing: the block always ends with an exception that carries the results, which
-- undoes everything it did. Needs at least one active admin and one active user.
-- Expected: "RESULTS failed=0" followed by one PASS line per check.
do $test$
declare
  a uuid; t uuid; other uuid; n bigint; bad int := 0; out text := '';
  r record;
  admin_claims text; tech_claims text;
begin
  select id into a from public.profiles where role = 'admin' and disabled_at is null order by created_at limit 1;
  select id into t from public.profiles where role = 'user' and disabled_at is null order by created_at limit 1;
  if a is null or t is null then raise exception 'needs one active admin and one active user'; end if;
  admin_claims := json_build_object('sub', a, 'role', 'authenticated')::text;
  tech_claims  := json_build_object('sub', t, 'role', 'authenticated')::text;

  -- Leave exactly one active admin for the duration of this block.
  update public.profiles set disabled_at = now() where role = 'admin' and disabled_at is null and id <> a;

  for r in
    select * from (values
      -- name, role to run as, claims, sql, must it be refused
      ('last admin demoted by table owner',      '', '', format('update public.profiles set role = ''user'' where id = %L', a), true),
      ('last admin disabled by table owner',     '', '', format('update public.profiles set disabled_at = now() where id = %L', a), true),
      ('last admin deleted by table owner',      '', '', format('delete from public.profiles where id = %L', a), true),
      ('last admin demoted by service role',     'service_role', '', format('update public.profiles set role = ''user'' where id = %L', a), true),
      ('last admin renamed (allowed)',           '', '', format('update public.profiles set full_name = full_name where id = %L', a), false),
      ('admin demotes self as last admin',       'authenticated', admin_claims, format('select public.admin_update_user(%L::uuid, null, ''user'', null)', a), true),
      ('admin disables self as last admin',      'authenticated', admin_claims, format('select public.admin_update_user(%L::uuid, null, null, true)', a), true),
      ('technician promotes self directly',      'authenticated', tech_claims, format('update public.profiles set role = ''admin'' where id = %L', t), true),
      ('technician promotes self by function',   'authenticated', tech_claims, format('select public.admin_update_user(%L::uuid, null, ''admin'', null)', t), true),
      ('technician disables admin by function',  'authenticated', tech_claims, format('select public.admin_update_user(%L::uuid, null, null, true)', a), true),
      ('technician ends admin sessions',         'authenticated', tech_claims, format('select public.revoke_user_sessions(%L::uuid)', a), true),
      ('technician inserts profile',             'authenticated', tech_claims, 'insert into public.profiles (id, email) values (gen_random_uuid(), ''x@example.invalid'')', true),
      ('technician updates issues directly',     'authenticated', tech_claims, 'update public.issues set description = description', true),
      ('technician deletes issues directly',     'authenticated', tech_claims, 'delete from public.issues', true),
      ('technician updates audit log',           'authenticated', tech_claims, 'update public.audit_log set action = action', true),
      ('technician deletes audit log',           'authenticated', tech_claims, 'delete from public.audit_log', true),
      ('admin deletes audit log',                'authenticated', admin_claims, 'delete from public.audit_log', true),
      ('technician calls permanent delete',      'authenticated', tech_claims, 'select public.permanently_delete_maintenance_records(array[gen_random_uuid()])', true),
      ('admin promotes technician (allowed)',    'authenticated', admin_claims, format('select public.admin_update_user(%L::uuid, null, ''admin'', null)', t), false),
      ('first admin steps down once another exists (allowed)', 'authenticated', admin_claims, format('select public.admin_update_user(%L::uuid, null, ''user'', null)', a), false)
    ) v(name, run_as, claims, stmt, refused)
  loop
    declare failed boolean := false; msg text := '';
    begin
      begin
        perform set_config('request.jwt.claims', r.claims, true);
        if r.run_as <> '' then execute format('set local role %I', r.run_as); end if;
        execute r.stmt;
      exception when others then failed := true; msg := sqlerrm;
      end;
      reset role;
      if failed is distinct from r.refused then bad := bad + 1; end if;
      out := out || E'\n' || case when failed = r.refused then 'PASS ' else 'FAIL ' end || r.name || case when msg <> '' then ' -> ' || left(msg, 90) else '' end;
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- Inactive user: every table returns nothing.
  update public.profiles set role = 'admin' where id = a;
  update public.profiles set role = 'user', disabled_at = now() where id = t;
  perform set_config('request.jwt.claims', tech_claims, true);
  set local role authenticated;
  select (select count(*) from public.issues) + (select count(*) from public.device) + (select count(*) from public.audit_log)
       + (select count(*) from public.profiles where id <> t) into n;
  reset role;
  if n <> 0 then bad := bad + 1; end if;
  out := out || E'\n' || case when n = 0 then 'PASS ' else 'FAIL ' end || 'inactive user reads no records or colleagues (' || n || ' rows)';

  select count(*) into n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
    and has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate');
  if n <> 0 then bad := bad + 1; end if;
  out := out || E'\n' || case when n = 0 then 'PASS ' else 'FAIL ' end || 'tables a visitor can touch: ' || n;

  select count(*) into n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
    and has_table_privilege('authenticated', c.oid, 'insert,update,delete,truncate');
  if n <> 0 then bad := bad + 1; end if;
  out := out || E'\n' || case when n = 0 then 'PASS ' else 'FAIL ' end || 'tables a signed-in user can write directly: ' || n;

  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute');
  if n <> 0 then bad := bad + 1; end if;
  out := out || E'\n' || case when n = 0 then 'PASS ' else 'FAIL ' end || 'functions a visitor can call: ' || n;

  select count(*) into n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if n <> 0 then bad := bad + 1; end if;
  out := out || E'\n' || case when n = 0 then 'PASS ' else 'FAIL ' end || 'tables without row level security: ' || n;

  raise exception 'RESULTS failed=% %', bad, out;
end;
$test$;
