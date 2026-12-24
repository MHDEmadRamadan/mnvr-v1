-- =============================================================================
-- Stage 2 / A-3 (F-03): new functions are no longer executable by PUBLIC
-- =============================================================================
-- Problem: PostgreSQL's built-in default ACL for a new function is
--   {=X/owner, owner=X/owner}  -> PUBLIC (and therefore anon) can EXECUTE it.
-- Stage 1 revoked EXECUTE from anon in the *schema-level* default privileges
-- for public, but schema-level defaults can only ADD to the built-in default;
-- they cannot remove PUBLIC. Only a global (no IN SCHEMA) default can.
--
-- Change: global default privileges for role postgres no longer grant EXECUTE
-- on new functions to PUBLIC. Applies to functions created by postgres from
-- now on, in every schema. Existing functions are not changed (Stage 1 already
-- set their ACLs explicitly).
--
-- Effect on new functions created by postgres in schema public:
--   PUBLIC: none   anon: none
--   authenticated + service_role: EXECUTE (unchanged schema-level default for
--   public, so RLS helper functions keep working)
-- New migrations must still revoke EXECUTE from authenticated on functions
-- that clients must not call (see 20261220100200_stage2_audit_log.sql).
--
-- Rollback: supabase/rollbacks/20261220100000_stage2_function_default_privileges.rollback.sql
-- =============================================================================

begin;

alter default privileges for role postgres
  revoke execute on functions from public;

commit;
