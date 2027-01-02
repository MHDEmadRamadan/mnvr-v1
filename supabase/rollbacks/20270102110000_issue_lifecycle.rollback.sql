-- Switches the visit lifecycle in Issues off. The columns and public.issue_events stay, because dropping them would
-- delete who confirmed, closed or reopened a visit. Roll the application back first: it reads these columns.
-- To switch it on again, do not run the migration again (the columns exist). Run only its three "create trigger"
-- statements, its "add constraint issues_visit_status_check", its "grant execute on function public.issue_lifecycle_action" and its "cron.schedule" line.
-- If 20261229140000 was undone and applied again in between, also run its "create or replace function tg_issues_touch_edited_at"
-- and its last "do" block, which adds the status filter to the list.
begin;
select cron.unschedule('close-expired-issues') where exists (select 1 from cron.job where jobname = 'close-expired-issues');
drop trigger if exists issue_lifecycle_start on public.issues;
drop trigger if exists issue_lifecycle_started on public.issues;
drop trigger if exists issue_lifecycle_guard on public.issues;
-- The older app can untick "Reported to Jordan" on any record, which this rule would refuse.
alter table public.issues drop constraint if exists issues_visit_status_check;
revoke execute on function public.issue_lifecycle_action(uuid, text, text) from authenticated;
commit;
notify pgrst, 'reload schema';
