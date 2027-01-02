-- Switches the visit lifecycle in Issues off. The columns and public.issue_events stay, because dropping them would
-- delete who confirmed, closed or reopened a visit. Roll the application back first: it reads these columns.
-- To switch it on again, do not run the migration again (the columns exist). Run only its three "create trigger"
-- statements, its "grant execute on function public.issue_lifecycle_action" and its "cron.schedule" line.
begin;
select cron.unschedule('close-expired-issues') where exists (select 1 from cron.job where jobname = 'close-expired-issues');
drop trigger if exists issue_lifecycle_start on public.issues;
drop trigger if exists issue_lifecycle_started on public.issues;
drop trigger if exists issue_lifecycle_guard on public.issues;
revoke execute on function public.issue_lifecycle_action(uuid, text, text) from authenticated;
commit;
notify pgrst, 'reload schema';
