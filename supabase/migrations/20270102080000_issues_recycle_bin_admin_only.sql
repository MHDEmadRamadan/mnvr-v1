-- The Recycle Bin is an Admin screen, but the select rule on issues let every active user read deleted records
-- and their readings through the API. This hides them in the database as well.
-- Realtime only delivers a change to people who may read the changed row, so a deleted record would stop leaving
-- the technicians' open lists. A trigger therefore sends the record's id, and nothing else, on a private channel.
-- No data changes. Rollback: supabase/rollbacks/20270102080000_issues_recycle_bin_admin_only.rollback.sql

alter policy issues_select_authenticated on public.issues
  using (public.is_active_user() and (deleted_at is null or (select public.is_admin())));

-- Readings follow their record: the inner select applies the rule above. Without a record they stay visible ("visit unknown").
alter policy device_status_select_authenticated on public.device_status
  using (public.is_active_user() and (issue_id is null or exists (select 1 from public.issues i where i.id = issue_id)));
alter policy hardware_select_authenticated on public.hardware
  using (public.is_active_user() and (issue_id is null or exists (select 1 from public.issues i where i.id = issue_id)));
alter policy storage_select_authenticated on public.storage
  using (public.is_active_user() and (issue_id is null or exists (select 1 from public.issues i where i.id = issue_id)));
alter policy replacements_select_authenticated on public.replacements
  using (public.is_active_user() and (issue_id is null or exists (select 1 from public.issues i where i.id = issue_id)));

-- realtime.send() turns its own errors into warnings, so a Realtime problem can never stop a deletion.
create or replace function public.tg_issue_removed_notice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('id', new.id), 'removed', 'issues-removed', true);
  return null;
end $$;
revoke all on function public.tg_issue_removed_notice() from public, anon, authenticated;

drop trigger if exists issues_removed_notice on public.issues;
create trigger issues_removed_notice
  after update of deleted_at on public.issues
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function public.tg_issue_removed_notice();

-- Active users may listen on this one channel. There is no insert rule, so no client can send on it.
drop policy if exists issues_removed_listen on realtime.messages;
create policy issues_removed_listen on realtime.messages
  for select to authenticated
  using (extension = 'broadcast' and (select realtime.topic()) = 'issues-removed' and (select public.is_active_user()));
