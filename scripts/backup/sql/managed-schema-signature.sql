-- Shape of the Supabase-managed schemas and the extras a disaster restore must handle. Names and numbers only.
-- A restore into a new project compares the first two lines with the new project before loading data.
select 'auth_columns '||coalesce(md5(string_agg(table_name||'.'||column_name||':'||udt_name||':'||is_nullable, ',' order by table_name, column_name)),'absent')
  from information_schema.columns where table_schema = 'auth'
union all
select 'storage_columns '||coalesce(md5(string_agg(table_name||'.'||column_name||':'||udt_name||':'||is_nullable, ',' order by table_name, column_name)),'absent')
  from information_schema.columns where table_schema = 'storage'
union all
select 'cron.job '||case when to_regclass('cron.job') is null then 'absent' when not has_table_privilege('cron.job', 'SELECT') then 'unreadable'
  else (xpath('/row/c/text()', query_to_xml('select count(*) c from cron.job', false, true, '')))[1]::text end
union all
select 'vault.secrets '||case when to_regclass('vault.secrets') is null then 'absent' when not has_table_privilege('vault.secrets', 'SELECT') then 'unreadable'
  else (xpath('/row/c/text()', query_to_xml('select count(*) c from vault.secrets', false, true, '')))[1]::text end
union all
select 'storage.objects '||case when to_regclass('storage.objects') is null then 'absent' when not has_table_privilege('storage.objects', 'SELECT') then 'unreadable'
  else (xpath('/row/c/text()', query_to_xml('select count(*) c from storage.objects', false, true, '')))[1]::text end;
