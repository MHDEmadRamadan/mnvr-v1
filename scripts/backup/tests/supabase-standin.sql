-- Local stand-in for the parts of a hosted Supabase project that a backup and a disaster restore touch.
-- Run as the bootstrap superuser "supabase_admin" on a throwaway cluster. Mirrors what was read from the real
-- projects on 2 Jan 2027: postgres is NOT a superuser, owns the database (so pg_database_owner owns public) and the
-- supabase_realtime publication, has all table privileges (incl. TRIGGER) on auth.* and storage.*, may set
-- session_replication_role (supautils on hosted; GRANT SET ON PARAMETER here); cron.job belongs to supabase_admin.
-- No real names, users or data.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_auth_admin nologin noinherit createrole;
create role supabase_storage_admin nologin noinherit createrole;
create role postgres login createrole bypassrls;
grant anon, authenticated, service_role to postgres with admin option;
create role supabase_read_only_user login bypassrls;
grant pg_read_all_data to supabase_read_only_user;
alter role supabase_read_only_user set default_transaction_read_only = on;
grant set on parameter session_replication_role to postgres;
alter database postgres owner to postgres;
grant usage, create on schema public to anon, authenticated, service_role;

create schema extensions;
create extension pgcrypto schema extensions;
create extension "uuid-ossp" schema extensions;
grant usage on schema extensions to postgres, anon, authenticated, service_role;

create schema auth authorization supabase_auth_admin;
create table auth.users (instance_id uuid, id uuid primary key, aud varchar(255), role varchar(255), email varchar(255),
  encrypted_password varchar(255), email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
  created_at timestamptz, updated_at timestamptz, is_sso_user boolean not null default false, deleted_at timestamptz);
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null, provider_id text not null, identity_data jsonb not null, created_at timestamptz, unique (provider_id, provider));
create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz);
create table auth.refresh_tokens (id bigserial primary key, token varchar(255), user_id varchar(255), revoked boolean,
  session_id uuid references auth.sessions(id) on delete cascade, created_at timestamptz);
create table auth.mfa_amr_claims (id uuid primary key, session_id uuid not null references auth.sessions(id) on delete cascade, authentication_method text not null);
create table auth.schema_migrations (version varchar(255) primary key);
insert into auth.schema_migrations select '2026' || lpad(g::text, 10, '0') from generate_series(1, 9) g;
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'auth' loop execute format('alter table auth.%I owner to supabase_auth_admin', t); end loop;
end $$;
alter function auth.uid() owner to supabase_auth_admin;
grant usage on schema auth to postgres, anon, authenticated, service_role;
grant all on all tables in schema auth to postgres;
grant all on all sequences in schema auth to postgres;
grant execute on function auth.uid() to postgres, anon, authenticated, service_role;

create schema storage authorization supabase_storage_admin;
create table storage.buckets (id text primary key, name text not null, public boolean default false, created_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text, owner uuid, metadata jsonb, created_at timestamptz default now());
create table storage.migrations (id int primary key, name varchar(100) unique not null, hash varchar(40), executed_at timestamp default now());
insert into storage.migrations (id, name, hash) select g, 'migration-' || g, md5(g::text) from generate_series(0, 83) g;
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
alter table storage.buckets owner to supabase_storage_admin;
alter table storage.objects owner to supabase_storage_admin;
alter table storage.migrations owner to supabase_storage_admin;
grant usage on schema storage to postgres, anon, authenticated, service_role;
grant all on all tables in schema storage to postgres;

-- pg_cron stand-in (stock PostgreSQL has no pg_cron): same table shape, job table owned by supabase_admin
create schema cron;
create table cron.job (jobid bigserial primary key, schedule text not null, command text not null, nodename text not null default 'localhost',
  nodeport int not null default 5432, database text not null default current_database(), username text not null default current_user,
  active boolean not null default true, jobname text unique);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql security definer set search_path = ''
  as $$ insert into cron.job (jobname, schedule, command, username) values (job_name, schedule, command, session_user)
        on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
grant usage on schema cron to postgres;
grant select on cron.job to postgres;
grant execute on function cron.schedule(text, text, text) to postgres;

create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text, secret text not null);
grant usage on schema vault to postgres;

create publication supabase_realtime;
alter publication supabase_realtime owner to postgres;

alter default privileges for role supabase_admin in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
