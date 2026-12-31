-- Rules every table and function in the public schema must follow, whatever feature adds it.
-- Reads the catalog only and writes nothing, so it is safe on any database.
-- Output: one PASS/FAIL line per rule, with the objects that break it.
with fn as (
  select p.oid, p.oid::regprocedure::text as name, p.prosecdef, p.proconfig, p.prorettype
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
), tb as (
  select c.oid, c.relname as name, c.relkind, c.relrowsecurity, c.reloptions
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
), rules(id, what, broken) as (
  select 'C1', 'every table has row level security on',
    (select string_agg(name, ', ' order by name) from tb where relkind in ('r', 'p') and not relrowsecurity)
  union all select 'C2', 'visitors (anon) have no rights on any table or view',
    (select string_agg(name, ', ' order by name) from tb where has_table_privilege('anon', oid, 'delete, truncate') or has_any_column_privilege('anon', oid, 'select, insert, update'))
  union all select 'C3', 'visitors (anon) cannot run any function',
    (select string_agg(name, ', ' order by name) from fn where prorettype <> 'trigger'::regtype and has_function_privilege('anon', oid, 'execute'))
  union all select 'C4', 'signed-in users cannot write to tables directly, except their own profile',
    (select string_agg(name, ', ' order by name) from tb where name <> 'profiles' and (has_table_privilege('authenticated', oid, 'delete, truncate') or has_any_column_privilege('authenticated', oid, 'insert, update')))
  union all select 'C5', 'every function that runs with owner rights has a fixed search_path',
    (select string_agg(name, ', ' order by name) from fn where prosecdef and not exists (select 1 from unnest(proconfig) x where x like 'search_path=%'))
  union all select 'C6', 'views run with the rights of the person asking',
    (select string_agg(name, ', ' order by name) from tb where relkind = 'v' and not coalesce(reloptions @> array['security_invoker=true'] or reloptions @> array['security_invoker=on'], false))
  union all select 'C7', 'no policy is open to visitors (anon, or everyone)',
    (select string_agg(tablename || '.' || policyname, ', ') from pg_policies where schemaname = 'public' and roles && array['anon', 'public']::name[])
)
select case when broken is null then 'PASS' else 'FAIL' end || '  ' || id || '  ' || what || coalesce('  [' || broken || ']', '') from rules order by id;
