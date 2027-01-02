-- =============================================================================
-- Stage 2 / A-10 (F-07): protected, field-level audit log
-- =============================================================================
-- Approved design (A-10):
--   * field-level change tracking (UPDATE stores only the changed fields,
--     old and new values; INSERT stores the new row; DELETE the old row);
--   * visit- and user-related tables: issues, device, vehicles,
--     device_vehicle_history, device_status, hardware, storage, replacements,
--     profiles;
--   * readable by active admins only (authenticated + RLS); no other role holds
--     any table privilege, including service_role (which bypasses RLS and so
--     would otherwise read everything); no client can insert, update or delete;
--   * independent of the audited rows (no foreign keys), so history survives
--     soft delete, permanent delete and the 30-day purge;
--   * written by database triggers, so every write path is covered, including
--     service-role, dashboard and pg_cron changes; the business context of API
--     calls (which RPC / endpoint) is taken from PostgREST's request.method /
--     request.path settings;
--   * no historical entries are fabricated: the log starts empty.
-- No sequence is used (uuid key), so the pending sequence decision A-4 does
-- not affect this table.
-- Rollback: supabase/rollbacks/20261220100200_stage2_audit_log.rollback.sql
-- =============================================================================

begin;

create table public.audit_log (
  id              uuid primary key default gen_random_uuid(),
  occurred_at     timestamptz not null default clock_timestamp(),
  transaction_id  bigint not null default txid_current(),
  action          text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  table_name      text not null,
  record_id       uuid,
  visit_id        uuid,         -- issues.id when the audited row is a maintenance record
  actor_id        uuid,         -- auth.uid(); null for service role, dashboard, pg_cron
  actor_role      text,         -- JWT role claim (authenticated / service_role), null outside the API
  actor_is_admin  boolean not null default false,
  db_session_user text not null default session_user,
  request_method  text,         -- PostgREST context, e.g. POST
  request_path    text,         -- PostgREST context, e.g. /rpc/update_maintenance_record
  changed_fields  text[],       -- UPDATE only
  old_values      jsonb,        -- UPDATE: changed fields only; DELETE: whole row
  new_values      jsonb         -- UPDATE: changed fields only; INSERT: whole row
);

comment on table public.audit_log is
  'Stage 2 audit log (A-10). Append-only; written only by tg_audit_row(). Readable by active admins.';

create index audit_log_visit_idx  on public.audit_log (visit_id, occurred_at) where visit_id is not null;
create index audit_log_record_idx on public.audit_log (table_name, record_id, occurred_at);
create index audit_log_time_idx   on public.audit_log (occurred_at);
create index audit_log_actor_idx  on public.audit_log (actor_id, occurred_at) where actor_id is not null;

-- ---------------------------------------------------------------------------
-- Access: admins read through RLS; nobody writes directly.
-- ---------------------------------------------------------------------------
revoke all on table public.audit_log from public, anon, authenticated, service_role;
grant select on table public.audit_log to authenticated;   -- rows limited by RLS below

alter table public.audit_log enable row level security;

create policy audit_log_select_admin
  on public.audit_log
  for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Append-only: block UPDATE, DELETE and TRUNCATE for every role that can reach
-- the table with DML, including the table owner.
-- Limits (not absolute immutability): the table owner (postgres) can still
-- DISABLE/DROP these triggers or DROP the table, and a superuser
-- (supabase_admin) can additionally bypass triggers, e.g. with
-- session_replication_role = replica. Client roles (anon, authenticated,
-- service_role) cannot run DDL on this table.
-- ---------------------------------------------------------------------------
create or replace function public.tg_audit_log_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'FORBIDDEN:The audit log is append-only' using errcode = '42501';
end;
$$;

revoke execute on function public.tg_audit_log_immutable() from public, anon, authenticated, service_role;

create trigger audit_log_immutable_row
  before update or delete on public.audit_log
  for each row execute function public.tg_audit_log_immutable();

create trigger audit_log_immutable_truncate
  before truncate on public.audit_log
  for each statement execute function public.tg_audit_log_immutable();

-- ---------------------------------------------------------------------------
-- Writer: one generic row trigger. SECURITY DEFINER (owner postgres) so it can
-- insert although no client role holds INSERT on audit_log. search_path is
-- empty and every object is schema-qualified, so callers cannot redirect name
-- resolution. If the audit insert fails, the trigger raises and the business
-- change in the same statement is rolled back (no unaudited change).
-- ---------------------------------------------------------------------------
create or replace function public.tg_audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old     jsonb;
  v_new     jsonb;
  v_row     jsonb;
  v_fields  text[];
  v_old_out jsonb;
  v_new_out jsonb;
  v_actor   uuid;
  v_claims  jsonb;
  v_record  uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  v_row := coalesce(v_new, v_old);

  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key),
           jsonb_object_agg(n.key, v_old -> n.key),
           jsonb_object_agg(n.key, n.value)
      into v_fields, v_old_out, v_new_out
    from jsonb_each(v_new) n
    where (v_old -> n.key) is distinct from n.value;

    if v_fields is null then
      return null;  -- no field changed: nothing to record
    end if;
  elsif tg_op = 'INSERT' then
    v_new_out := v_new;
  else
    v_old_out := v_old;
  end if;

  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := null;
  end;
  v_actor := auth.uid();

  begin
    v_record := (v_row ->> 'id')::uuid;
  exception when others then
    v_record := null;
  end;

  insert into public.audit_log (
    action, table_name, record_id, visit_id,
    actor_id, actor_role, actor_is_admin,
    request_method, request_path,
    changed_fields, old_values, new_values
  ) values (
    tg_op, tg_table_name, v_record,
    case when tg_table_name = 'issues' then v_record end,
    v_actor,
    v_claims ->> 'role',
    coalesce((select p.role = 'admin' and p.disabled_at is null
              from public.profiles p where p.id = v_actor), false),
    nullif(current_setting('request.method', true), ''),
    nullif(current_setting('request.path', true), ''),
    v_fields, v_old_out, v_new_out
  );

  return null;  -- AFTER trigger
end;
$$;

revoke execute on function public.tg_audit_row() from public, anon, authenticated, service_role;

create trigger audit_row after insert or update or delete on public.issues
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.device
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.vehicles
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.device_vehicle_history
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.device_status
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.hardware
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.storage
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.replacements
  for each row execute function public.tg_audit_row();
create trigger audit_row after insert or update or delete on public.profiles
  for each row execute function public.tg_audit_row();

commit;
