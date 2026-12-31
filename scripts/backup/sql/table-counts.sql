-- Row counts per table for the schemas a restore must reproduce. Output: "schema.table count", one per line.
-- Contains table names and numbers only, no row data.
select table_schema||'.'||table_name||' '||(xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
from information_schema.tables
where table_type = 'BASE TABLE' and table_schema in ('public','auth','storage','supabase_migrations')
order by 1;
