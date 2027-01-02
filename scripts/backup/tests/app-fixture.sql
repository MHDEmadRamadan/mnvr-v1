-- Dummy application on the "Production" stand-in, run as postgres (like migrations on hosted). It has the features
-- that make a disaster restore hard, as Production does: a signup trigger on auth.users calling a SECURITY DEFINER
-- function in public, a foreign key from public to auth.users, RLS with an admin check, tables in the realtime
-- publication, a pg_cron job, an enum type, the migration history table. All data is fake.
create type public.issue_status as enum ('open', 'in_progress', 'closed');
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text,
  role text not null default 'technician' check (role in ('technician', 'admin')), created_at timestamptz not null default now());
create table public.devices (id uuid primary key default extensions.uuid_generate_v4(), imei text unique not null, label text);
create table public.issues (id uuid primary key default gen_random_uuid(), device_id uuid references public.devices(id),
  reporter uuid references public.profiles(id), status public.issue_status not null default 'open', title text not null,
  created_at timestamptz not null default now(), deleted_at timestamptz);
create index issues_device_idx on public.issues (device_id);
alter table public.profiles enable row level security;
alter table public.devices enable row level security;
alter table public.issues enable row level security;
create function public.is_admin() returns boolean language sql stable security definer set search_path = ''
  as $$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') $$;
revoke execute on function public.is_admin() from public, anon;
create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_no_self_escalation on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid() and role = (select p.role from public.profiles p where p.id = auth.uid()));
create policy devices_read on public.devices for select to authenticated using (true);
create policy issues_read on public.issues for select to authenticated using (deleted_at is null);
create policy issues_admin on public.issues for all to authenticated using (public.is_admin()) with check (public.is_admin());
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = ''
  as $$ begin insert into public.profiles (id, full_name) values (new.id, new.raw_user_meta_data ->> 'full_name'); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
create function public.cleanup_recycle_bin() returns void language sql security definer set search_path = ''
  as $$ delete from public.issues where deleted_at < now() - interval '30 days' $$;
revoke execute on function public.cleanup_recycle_bin() from public, anon, authenticated;
select cron.schedule('cleanup-expired-recycle-bin-issues', '0 3 * * *', $$select public.cleanup_recycle_bin()$$);
alter publication supabase_realtime add table public.issues, public.profiles;
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations select to_char(date '2026-01-01' + g, 'YYYYMMDD') || '000000', array['select 1'], 'migration_' || g from generate_series(1, 39) g;

-- fake data; the trigger creates one profile per user
insert into auth.users (id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
  select gen_random_uuid(), 'authenticated', 'authenticated', 'user' || g || '@example.invalid',
         extensions.crypt('not-a-real-password', extensions.gen_salt('bf', 4)), jsonb_build_object('full_name', 'Dummy User ' || g), now(), now()
  from generate_series(1, 6) g;
update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'user1@example.invalid');
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at)
  select id, 'email', id::text, jsonb_build_object('sub', id::text), now() from auth.users;
insert into auth.sessions (id, user_id, created_at) select gen_random_uuid(), id, now() from auth.users order by email limit 2;
insert into auth.refresh_tokens (token, user_id, revoked, session_id, created_at) select md5(random()::text), user_id::text, false, id, now() from auth.sessions;
insert into auth.refresh_tokens (token, user_id, revoked, session_id, created_at) select md5(random()::text), user_id::text, true, id, now() from auth.sessions;
insert into auth.mfa_amr_claims (id, session_id, authentication_method) select gen_random_uuid(), id, 'password' from auth.sessions;
insert into public.devices (imei, label) select '35' || lpad(g::text, 13, '0'), 'Device ' || g from generate_series(1, 200) g;
insert into public.issues (device_id, reporter, title, deleted_at)
  select d.id, (select id from public.profiles order by id limit 1), 'Issue on ' || d.label, case when random() < 0.1 then now() - interval '40 days' end
  from public.devices d;
