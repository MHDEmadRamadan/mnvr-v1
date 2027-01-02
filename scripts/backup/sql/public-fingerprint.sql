select count(*)||'|'||md5(string_agg(l, E'\n' order by l)) from (
with fn as (select p.oid, p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' sig, p.proacl, p.proowner from pg_proc p where p.pronamespace='public'::regnamespace)
select 'fnacl '||sig||' '||coalesce((select string_agg(x.e, ',' order by x.e) from (select coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type||':'||a.grantor::regrole::text||':'||a.is_grantable e from aclexplode(coalesce(proacl, acldefault('f',proowner))) a) x),'') from fn
union all select 'fndef '||sig||' '||md5(pg_get_functiondef(oid)) from fn
union all select 'relacl '||c.relname||' '||coalesce((select string_agg(x.e, ',' order by x.e) from (select coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type||':'||a.is_grantable e from aclexplode(coalesce(c.relacl, acldefault('r',c.relowner))) a) x),'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','v','m','S','p')
union all select 'attacl '||c.relname||'.'||at.attname||' '||(select string_agg(x.e, ',' order by x.e) from (select coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type e from aclexplode(at.attacl) a) x) from pg_attribute at join pg_class c on c.oid=at.attrelid where c.relnamespace='public'::regnamespace and at.attacl is not null
union all select 'defacl '||d.defaclrole::regrole::text||' '||d.defaclobjtype::text||' '||(select string_agg(x.e, ',' order by x.e) from (select coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type e from aclexplode(d.defaclacl) a) x) from pg_default_acl d where d.defaclnamespace='public'::regnamespace
union all select 'pol '||tablename||' '||policyname||' '||cmd||' '||array_to_string(roles,',')||' '||permissive||' '||coalesce(qual,'')||'|'||coalesce(with_check,'') from pg_policies where schemaname='public'
union all select 'rls '||relname||' '||relrowsecurity||' '||relforcerowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r'
union all select 'trg '||tgrelid::regclass||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace)
union all select 'col '||table_name||'.'||column_name||' '||udt_name||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns where table_schema='public'
union all select 'con '||conrelid::regclass||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace='public'::regnamespace
) q(l);
