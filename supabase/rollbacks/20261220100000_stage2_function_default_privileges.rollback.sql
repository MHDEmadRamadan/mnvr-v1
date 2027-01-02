-- Rollback for 20261220100000_stage2_function_default_privileges.sql
-- Restores PostgreSQL's built-in default (PUBLIC can EXECUTE new functions
-- created by postgres). Granting back the built-in default removes the global
-- pg_default_acl entry again. Functions created while the migration was in
-- place keep the ACL they were created with.
-- On hosted, also: delete from supabase_migrations.schema_migrations where version = '20261220100000';
begin;
alter default privileges for role postgres
  grant execute on functions to public;
commit;
