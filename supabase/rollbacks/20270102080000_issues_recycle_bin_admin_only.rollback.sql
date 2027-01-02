-- Technicians can read deleted records through the API again. The app keeps working: its extra channel just stays silent.
alter policy issues_select_authenticated on public.issues using (public.is_active_user());
alter policy device_status_select_authenticated on public.device_status using (public.is_active_user());
alter policy hardware_select_authenticated on public.hardware using (public.is_active_user());
alter policy storage_select_authenticated on public.storage using (public.is_active_user());
alter policy replacements_select_authenticated on public.replacements using (public.is_active_user());
drop trigger if exists issues_removed_notice on public.issues;
drop function if exists public.tg_issue_removed_notice();
drop policy if exists issues_removed_listen on realtime.messages;
