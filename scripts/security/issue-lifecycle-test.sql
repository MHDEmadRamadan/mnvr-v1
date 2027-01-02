-- The visit lifecycle of an issue, rule by rule. Can also run on the hosted Test project: it writes nothing, because
-- the block always ends with an exception that carries the results. Needs one active admin and two active users.
create or replace function pg_temp.act(p_who uuid, p_sql text) returns text language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return 'ok';
exception when others then
  perform set_config('request.jwt.claims', '', true);
  return sqlerrm;
end $f$;
do $test$
declare
  a uuid; t1 uuid; t2 uuid; nv uuid; jv uuid; bad int := 0; n int := 0; out text := ''; got text; x record; i public.issues; before public.issues; v bigint;
  save text; act text := 'select public.issue_lifecycle_action(%L, %L, %L)';
begin
  select id into a from public.profiles where role = 'admin' and disabled_at is null order by created_at limit 1;
  select id into t1 from public.profiles where role = 'user' and disabled_at is null order by created_at limit 1;
  select id into t2 from public.profiles where role = 'user' and disabled_at is null and id <> t1 order by created_at limit 1;
  if a is null or t2 is null then raise exception 'needs one active admin and two active users'; end if;
  create temp table res (k serial, name text, ok boolean, note text) on commit drop;

  insert into res (name, ok, note) select 'a technician saves a normal visit', g = 'ok', g from pg_temp.act(t1,
    $s$select public.create_maintenance_record('{"vehicle_number":"ZZ-LC-V","imei":"ZZ-LC-1","issue_type":"ZZ","records_missing_readings":true,"confirm_new_vehicle":true}')$s$) g;
  insert into res (name, ok, note) select 'a technician saves a visit reported to Jordan', g = 'ok', g from pg_temp.act(t1,
    $s$select public.create_maintenance_record('{"vehicle_number":"ZZ-LC-V","imei":"ZZ-LC-2","issue_type":"ZZ","jordan_reported":true,"records_missing_readings":true}')$s$) g;
  select s.id into nv from public.issues s join public.device d on d.id = s.device_id where d.imei = 'ZZ-LC-1';
  select s.id into jv from public.issues s join public.device d on d.id = s.device_id where d.imei = 'ZZ-LC-2';
  save := $s$select public.update_maintenance_record((select jsonb_strip_nulls(jsonb_build_object('records_missing_readings', true, 'issue_id', i.id, 'device_id', i.device_id,
      'vehicle_id', i.vehicle_id, 'vehicle_number', 'ZZ-LC-V', 'imei', d.imei, 'issue_type', i.issue_type, 'other_issue', %L::text, 'jordan_reported', %s,
      'device_status_id', (select id from public.device_status where issue_id = i.id), 'hardware_id', (select id from public.hardware where issue_id = i.id),
      'storage_id', (select id from public.storage where issue_id = i.id), 'replacements_id', (select id from public.replacements where issue_id = i.id)))
      from public.issues i join public.device d on d.id = i.device_id where i.id = %L))$s$;

  select * into i from public.issues where id = nv;
  insert into res (name, ok) values ('normal visit: Resolved, 24 hours to edit', i.visit_status = 'resolved' and i.edit_window_ends_at = now() + interval '24 hours' and i.monitoring_ends_at is null);
  select * into i from public.issues where id = jv;
  insert into res (name, ok) values ('Jordan visit: Monitoring for 30 days, not resolved', i.visit_status = 'monitoring' and i.monitoring_ends_at = now() + interval '30 days' and i.visit_resolved_at is null);

  insert into res (name, ok, note) select 'the technician edits inside the 24 hours', g = 'ok', g from pg_temp.act(t1, format(save, 'e1', 'false', nv)) g;
  select * into i from public.issues where id = nv;
  insert into res (name, ok) values ('a later save does not extend the 24 hours', i.edit_window_ends_at = now() + interval '24 hours' and i.other_issue = 'e1');
  insert into res (name, ok, note) select 'another technician cannot edit it', g like 'FORBIDDEN:%', g from pg_temp.act(t2, format(save, 'x', 'false', nv)) g;
  insert into res (name, ok, note) select '"Reported to Jordan" cannot be added later, even by an Admin', g like 'VALIDATION:%fixed after the first save%', g from pg_temp.act(a, format(save, 'x', 'true', nv)) g;
  insert into res (name, ok, note) select '"Reported to Jordan" cannot be removed later', g like 'VALIDATION:%fixed after the first save%', g from pg_temp.act(t1, format(save, 'x', 'false', jv)) g;
  insert into res (name, ok, note) select 'the technician edits a visit in Monitoring', g = 'ok', g from pg_temp.act(t1, format(save, 'm1', 'true', jv)) g;

  for x in select * from unnest(array['confirm_resolution','close','administrative_close','reopen','grant_exception']) k loop
    insert into res (name, ok, note) select 'a technician cannot: ' || x.k, g like 'FORBIDDEN:%', g from pg_temp.act(t1, format(act, jv, x.k, 'r')) g;
  end loop;
  insert into res (name, ok, note) select 'the technician adds a Jordan update', g = 'ok', g from pg_temp.act(t1, format(act, jv, 'add_update', 'Answer')) g;
  insert into res (name, ok, note) select 'another technician cannot add an update', g like 'FORBIDDEN:%', g from pg_temp.act(t2, format(act, jv, 'add_update', 'x')) g;
  insert into res (name, ok, note) select 'an empty update is refused', g like 'VALIDATION:%', g from pg_temp.act(t1, format(act, jv, 'add_update', ' ')) g;
  insert into res (name, ok, note) select 'a normal visit takes no confirmation', g like 'VALIDATION:%', g from pg_temp.act(a, format(act, nv, 'confirm_resolution', null)) g;
  insert into res (name, ok, note) select 'a normal visit cannot be closed by hand', g like 'VALIDATION:%', g from pg_temp.act(a, format(act, nv, 'close', null)) g;
  insert into res (name, ok, note) select 'a visit in Monitoring cannot skip to Close', g like 'VALIDATION:%', g from pg_temp.act(a, format(act, jv, 'close', null)) g;
  insert into res (name, ok, note) select 'closing without resolution needs a reason', g like 'VALIDATION:%reason%', g from pg_temp.act(a, format(act, jv, 'administrative_close', '  ')) g;

  select * into before from public.issues where id = jv;
  insert into res (name, ok, note) select 'an Admin confirms the resolution', g = 'ok', g from pg_temp.act(a, format(act, jv, 'confirm_resolution', null)) g;
  select * into i from public.issues where id = jv;
  insert into res (name, ok) values ('it is Resolved, and "Edited by" stays as it was', i.visit_status = 'resolved' and i.edited_at = before.edited_at and i.resolved_by = before.resolved_by and i.other_issue = before.other_issue);
  insert into res (name, ok, note) select 'the technician cannot edit a resolved Jordan visit', g like 'FORBIDDEN:The editing time%', g from pg_temp.act(t1, format(save, 'x', 'true', jv)) g;
  perform public.close_expired_issues();
  insert into res (name, ok) select 'a resolved Jordan visit does not close by itself', visit_status = 'resolved' from public.issues where id = jv;
  insert into res (name, ok, note) select 'an Admin closes it', g = 'ok', g from pg_temp.act(a, format(act, jv, 'close', null)) g;
  insert into res (name, ok, note) select 'an Admin allows editing of the closed Jordan visit', g = 'ok', g from pg_temp.act(a, format(act, jv, 'grant_exception', null)) g;
  insert into res (name, ok, note) select 'an Admin reopens it', g = 'ok', g from pg_temp.act(a, format(act, jv, 'reopen', null)) g;
  select * into i from public.issues where id = jv;
  insert into res (name, ok) values ('reopened: Monitoring, new 30 days, closing details cleared', i.visit_status = 'monitoring' and i.monitoring_ends_at = now() + interval '30 days' and i.closed_at is null and i.closure_type is null and i.visit_resolved_at is null);
  insert into res (name, ok) values ('an editing exception keeps its 24 hours when the visit is reopened (BR-242)', i.edit_exception_ends_at = now() + interval '24 hours');
  update public.issues set edit_exception_ends_at = now() - interval '1 second' where id = jv;
  insert into res (name, ok, note) select 'the technician edits it again', g = 'ok', g from pg_temp.act(t1, format(save, 'm2', 'true', jv)) g;
  insert into res (name, ok, note) select 'an Admin closes without resolution, with a reason', g = 'ok', g from pg_temp.act(a, format(act, jv, 'administrative_close', 'No answer')) g;
  select * into i from public.issues where id = jv;
  insert into res (name, ok) values ('closed is not resolved, and the reason is kept', i.visit_status = 'closed' and i.closure_type = 'administrative' and i.closure_reason = 'No answer' and i.visit_resolved_at is null);
  insert into res (name, ok, note) select 'it can be reopened too', g = 'ok', g from pg_temp.act(a, format(act, jv, 'reopen', null)) g;

  -- 24 hours later, before and after the minute job
  update public.issues set edit_window_ends_at = now() - interval '1 second' where id = nv;
  insert into res (name, ok, note) select 'after 24 hours the technician cannot edit, even before the job ran', g like 'FORBIDDEN:The editing time%', g from pg_temp.act(t1, format(save, 'x', 'false', nv)) g;
  perform public.close_expired_issues();
  select * into i from public.issues where id = nv;
  insert into res (name, ok) values ('it closed by itself at the end of the 24 hours', i.visit_status = 'closed' and i.closure_type = 'auto_edit_window' and i.closed_at = i.edit_window_ends_at);
  insert into res (name, ok, note) select 'an Admin still edits it', g = 'ok', g from pg_temp.act(a, format(save, 'admin', 'false', nv)) g;
  insert into res (name, ok) select 'and it stays Closed', visit_status = 'closed' and other_issue = 'admin' from public.issues where id = nv;
  insert into res (name, ok, note) select 'a closed normal visit cannot be reopened', g like 'VALIDATION:%cannot be reopened%', g from pg_temp.act(a, format(act, nv, 'reopen', null)) g;
  insert into res (name, ok, note) select 'an Admin allows editing for 24 hours', g = 'ok', g from pg_temp.act(a, format(act, nv, 'grant_exception', null)) g;
  insert into res (name, ok, note) select 'the technician edits the closed visit', g = 'ok', g from pg_temp.act(t1, format(save, 'ex', 'false', nv)) g;
  select * into i from public.issues where id = nv;
  insert into res (name, ok) values ('still Closed, and the exception was not extended', i.visit_status = 'closed' and i.edit_exception_ends_at = now() + interval '24 hours');
  insert into res (name, ok, note) select 'another technician gains nothing from it', g like 'FORBIDDEN:%', g from pg_temp.act(t2, format(save, 'x', 'false', nv)) g;
  update public.issues set edit_exception_ends_at = now() - interval '1 second' where id = nv;
  insert into res (name, ok, note) select 'the exception ends', g like 'FORBIDDEN:The editing time%', g from pg_temp.act(t1, format(save, 'x', 'false', nv)) g;

  -- 30 days later, in the Recycle Bin
  insert into res (name, ok, note) select 'an Admin moves the Jordan visit to the Recycle Bin', g = 'ok', g from pg_temp.act(a, format('select public.delete_maintenance_records(array[%L]::uuid[])', jv)) g;
  insert into res (name, ok, note) select 'no lifecycle step in the Recycle Bin', g like 'FORBIDDEN:%', g from pg_temp.act(a, format(act, jv, 'confirm_resolution', null)) g;
  insert into res (name, ok, note) select 'a technician''s save returns no deleted record of the device', g = 'ok', g from pg_temp.act(t1, format(
    $s$select 1 / (not public.create_maintenance_record('{"vehicle_number":"ZZ-LC-V","imei":"ZZ-LC-2","issue_type":"ZZ","records_missing_readings":true}')->'issues' @> '[{"id":"%s"}]')::int$s$, jv)) g;
  perform set_config('request.jwt.claims', json_build_object('sub', t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v from public.issue_events where issue_id = jv;
  reset role;
  insert into res (name, ok, note) values ('a technician cannot read a deleted visit''s history', v = 0, v::text);
  perform set_config('request.jwt.claims', '', true);
  update public.issues set monitoring_ends_at = now() - interval '1 second' where id = jv;
  perform public.close_expired_issues();
  insert into res (name, ok) select 'the job leaves deleted visits alone', visit_status = 'monitoring' from public.issues where id = jv;
  insert into res (name, ok, note) select 'a technician cannot restore it', g like 'FORBIDDEN:%', g from pg_temp.act(t1, format('select public.restore_maintenance_records(array[%L]::uuid[])', jv)) g;
  insert into res (name, ok, note) select 'an Admin restores it', g = 'ok', g from pg_temp.act(a, format('select public.restore_maintenance_records(array[%L]::uuid[])', jv)) g;
  select * into i from public.issues where id = jv;
  insert into res (name, ok) values ('its 30 days ran out meanwhile, so it returns Closed, not Resolved', i.visit_status = 'closed' and i.closure_type = 'auto_monitoring' and i.visit_resolved_at is null);

  -- Records without a status, and direct access
  insert into res (name, ok, note) select 'older records keep having no status', count(*) filter (where visit_status is not null) = 0 and count(*) > 0, count(*)::text
    from public.issues s where not exists (select 1 from public.issue_events e where e.issue_id = s.id);
  update public.issues set visit_status = null where id = nv;
  insert into res (name, ok, note) select 'a record without a status stays editable by its technician', g = 'ok', g from pg_temp.act(t1, format(save, 'old', 'false', nv)) g;
  insert into res (name, ok, note) select 'and takes no lifecycle step', g like 'VALIDATION:%', g from pg_temp.act(a, format(act, nv, 'grant_exception', null)) g;
  insert into res (name, ok, note) select 'nobody writes the status directly', g like 'permission denied%', g from pg_temp.act(a, format('update public.issues set visit_status = %L where id = %L', 'closed', jv)) g;
  insert into res (name, ok, note) select 'nobody writes history directly', g like 'permission denied%', g from pg_temp.act(a, format('insert into public.issue_events (issue_id, event_kind) values (%L, %L)', jv, 'reopen')) g;
  insert into res (name, ok, note) select 'nobody runs the job by hand', g like 'permission denied%', g from pg_temp.act(a, 'select public.close_expired_issues()') g;
  insert into res (name, ok, note) select 'visitors have no access', not has_table_privilege('anon', 'public.issue_events', 'select') and not has_function_privilege('anon', 'public.issue_lifecycle_action(uuid,text,text)', 'execute'), '';
  insert into res (name, ok, note) select 'every step is in the history, in order', string_agg(event_kind, ',' order by id) =
    'first_save,update,confirm_resolution,manual_close,grant_exception,reopen,administrative_close,reopen,auto_close_monitoring', string_agg(event_kind, ',' order by id) from public.issue_events where issue_id = jv;
  insert into res (name, ok, note) select 'the list filters by status', count(*) >= 1 and bool_and(s.visit_status = 'closed'), count(*)::text
    from public.page_filtered_issues('{"visitStatus":"closed"}', 1000) f join public.issues s on s.id = f.id;

  for x in select * from res order by k loop
    if x.ok is not true then bad := bad + 1; end if;
    out := out || E'\n' || case when x.ok then 'PASS ' else 'FAIL ' end || x.name || case when x.ok then '' else ' -> ' || coalesce(x.note, '') end;
  end loop;
  raise exception 'RESULTS failed=% %', bad, out;
end;
$test$;
