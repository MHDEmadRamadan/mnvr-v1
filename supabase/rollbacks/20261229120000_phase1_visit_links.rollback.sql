-- ROLLBACK for 20261229120000_phase1_visit_links.sql
-- WARNING: THE LINKS ARE LOST IN THE APP. All records and all readings stay, but the database no longer knows which
-- visit a reading belongs to, or which vehicle a device was on at a visit. Applying the migration again can't work that out
-- for a device with several visits. So this script first copies the links to phase1_undo.links, which the API can't reach.
-- Keep that table. There is rarely a reason to run this: the five columns are empty-by-default and do no harm.
-- Undo 20261229150000, 20261229140000 and 20261229130000 first.
--
-- To get the links back after applying 20261229120000 again, and before 20261229130000:
--   begin;
--   alter table public.issues disable trigger trg_issues_touch_edited_at;
--   update public.issues x set vehicle_id = l.link from phase1_undo.links l where l.source = 'issues' and l.id = x.id;
--   alter table public.issues enable trigger trg_issues_touch_edited_at;
--   update public.device_status x set issue_id = l.link from phase1_undo.links l where l.source = 'device_status' and l.id = x.id;
--   (the same for hardware, storage and replacements)
--   commit;
begin;

do $$
begin
  if to_regprocedure('public.phase1_save_readings(jsonb, uuid, uuid, boolean, boolean)') is not null then
    raise exception 'Undo 20261229130000 first. Nothing was changed.';
  end if;
  if to_regclass('phase1_undo.links') is not null then
    raise exception 'phase1_undo.links already holds the links of an earlier undo. Move it away first. Nothing was changed.';
  end if;
end
$$;

lock table public.issues, public.device_status, public.hardware, public.storage, public.replacements in access exclusive mode;

create schema if not exists phase1_undo;
revoke all on schema phase1_undo from public;
create table phase1_undo.links as
  select 'issues' as source, id, vehicle_id as link, now() as saved_at from public.issues where vehicle_id is not null
  union all select 'device_status', id, issue_id, now() from public.device_status where issue_id is not null
  union all select 'hardware', id, issue_id, now() from public.hardware where issue_id is not null
  union all select 'storage', id, issue_id, now() from public.storage where issue_id is not null
  union all select 'replacements', id, issue_id, now() from public.replacements where issue_id is not null;
revoke all on phase1_undo.links from public;
alter table phase1_undo.links enable row level security;

-- Dropping a column also drops its index. There is no "cascade": if anything newer still uses a link, this stops.
alter table public.issues        drop column vehicle_id;
alter table public.device_status drop column issue_id;
alter table public.hardware      drop column issue_id;
alter table public.storage       drop column issue_id;
alter table public.replacements  drop column issue_id;

commit;
notify pgrst, 'reload schema';
