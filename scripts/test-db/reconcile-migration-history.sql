-- Test project (lrtwncgxqtblagfttqgo) only. Corrects the list of applied migrations, adds one index and
-- restores the active-user check on one access rule (20270102060000, branch claude/pr4-review-fixes). Changes no app record.
-- Test was built from 16 combined scripts. Its structure was proven identical to the repository's 55 migration files
-- (51 on PR 5 plus 4 on claude/visit-centric-schema), so the list now names those files,
-- plus the new index migration. The old list is kept in a copy. Stops by itself on any other database.
do $r$
begin
  if to_regclass('public.visits') is null then raise exception 'Stopped: this is not the Test project'; end if;
  if (select array_agg(version order by version) from supabase_migrations.schema_migrations) is distinct from
     array['20261225155717','20261225155826','20261225155923','20261225155957','20261225160130','20261225160237','20261225160344','20261225160454','20261225160604','20261225160725','20261225160839','20261225160859','20261225161221','20261229112142','20261230105919','20261230110039']::text[] then
    raise exception 'Stopped: the list is not the one this script was written for'; end if;
  create table supabase_migrations.schema_migrations_before_reconcile as table supabase_migrations.schema_migrations;
  delete from supabase_migrations.schema_migrations;
  insert into supabase_migrations.schema_migrations (version, name) values
  ('20260702151644','remote_schema'),
  ('20260702170000','remove_device_vehicle_history_dependency'),
  ('20260704090000','drop_issues_vehicle_id'),
  ('20260704090100','drop_orphaned_functions'),
  ('20260707060336','device_vehicle_history'),
  ('20260708053050','auth_profiles_schema'),
  ('20260708053113','auth_profiles_rls'),
  ('20260708053143','auth_profiles_rpcs_grants'),
  ('20260708074147','permissions_version'),
  ('20260708080510','revoke_user_sessions'),
  ('20260708084231','issues_edited_by_tracking'),
  ('20260708084257','update_maintenance_edited_by'),
  ('20260708105557','profiles_select_display'),
  ('20260709120027','issues_perf_indexes'),
  ('20260710120000','issues_realtime'),
  ('20260711120000','drop_issue_source'),
  ('20260715124517','filter_issue_ids'),
  ('20260715135047','multi_value_issue_filters'),
  ('20260715135150','page_filtered_issues_multi'),
  ('20260721103721','issues_edited_at_trigger'),
  ('20260721104301','production_security_hardening'),
  ('20260721124122','page_filtered_issues_or_combine'),
  ('20260722125812','issues_repeat_count'),
  ('20260724111702','issues_repeat_count_total'),
  ('20260725124225','issue_dashboard_kpis'),
  ('20260727150000','issues_soft_delete'),
  ('20260728120000','fix_page_filtered_issues_and_semantics'),
  ('20260728140000','filter_stabilization'),
  ('20260728160000','remove_description_filters'),
  ('20260728180000','or_filter_group_with_date_and'),
  ('20260728190000','fix_filter_suggestions_issue_scoped'),
  ('20260729075951','audit_hardening_indexes'),
  ('20260729130000','report_metrics_rpc'),
  ('20260801085639','jordan_report_note'),
  ('20260801120000','pmm_text_pmm_replaced_jordan'),
  ('20260801140000','jordan_report_note'),
  ('20260801150000','page_filtered_issues_and_between_fields'),
  ('20260813170805','drop_report_metrics'),
  ('20260813180710','recycle_bin_30_day_retention'),
  ('20260813200137','jordan_report_url'),
  ('20261219090000','stage1_security_hardening'),
  ('20261220100000','stage2_function_default_privileges'),
  ('20261220100100','stage2_update_rpc_ownership'),
  ('20261220100200','stage2_audit_log'),
  ('20261222090000','d1_admin_user_management_rpcs'),
  ('20261224100000','vc1_visit_centric_schema'),
  ('20261225100000','vc2_visit_write_rpcs'),
  ('20261225110000','vc3_visit_lifecycle'),
  ('20261225120000','vc3b_jordan_report_updates'),
  ('20261229110000','self_registered_accounts_inactive'),
  ('20261229120000','phase1_visit_links'),
  ('20261229130000','phase1_save_functions'),
  ('20261229140000','phase1_lists_and_counts'),
  ('20261229150000','phase1_restore_guard'),
  ('20261230100000','last_admin_and_visitor_access'),
  ('20261231100000','device_profiles_source_visit_index'),
  ('20270102060000','profiles_update_own_active_only');
  create index if not exists device_profiles_source_visit on public.device_profiles (source_visit_id);
  alter policy profiles_update_own on public.profiles
    using (id = (select auth.uid()) and public.is_active_user())
    with check (id = (select auth.uid()) and public.is_active_user());
end $r$;
select count(*) as migrations, max(version) as newest from supabase_migrations.schema_migrations;
