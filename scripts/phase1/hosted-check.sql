-- Phase 1 checks for the hosted TEST database, run as one statement. It always ends with an error on purpose:
-- the error text carries the results, and the error undoes every row the checks wrote.
do $check$
declare
  t1 uuid; t2 uuid; ad uuid; res text := ''; n int := 0; ok int := 0; r jsonb; e text; d text;
  i1 uuid; i2 uuid; i3 uuid; dev uuid; va uuid; vb uuid; before text; k text := 'P1CHECK-' || substr(md5(random()::text), 1, 8);
  c record; b boolean;
begin
  if to_regclass('public.visits') is null then raise exception 'STOPPED: not the Test project'; end if;
  select id into t1 from profiles where role = 'user' and disabled_at is null order by email limit 1;
  select id into t2 from profiles where role = 'user' and disabled_at is null order by email offset 1 limit 1;
  select id into ad from profiles where role = 'admin' and disabled_at is null order by email limit 1;

  create function pg_temp.call(who uuid, fn text, p jsonb) returns jsonb language plpgsql as $f$
  declare o jsonb; m text; x text;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      execute format('select public.%I($1)', fn) into o using p;
    exception when others then
      get stacked diagnostics m = message_text, x = pg_exception_detail;
      o := jsonb_build_object('error', m, 'detail', x);
    end;
    reset role;
    return o;
  end $f$;
  create temp table chk (name text, ok boolean, note text) on commit drop;

  r := pg_temp.call(t1, 'create_maintenance_record', jsonb_build_object('vehicle_number', k||'-A', 'imei', k, 'issue_type', 'SSD', 'records_missing_readings', true));
  insert into chk values ('new vehicle asks first', r->>'error' like 'CONFIRM:%' and r->>'detail' like '%new_vehicle%' and not exists (select 1 from vehicles where vehicle_number = k||'-A'), r->>'error');
  r := pg_temp.call(t1, 'create_maintenance_record', jsonb_build_object('vehicle_number', k||'-A', 'imei', k, 'issue_type', 'SSD', 'power_on_hours', 100, 'disk_health', true, 'software_version', '1.0', 'device_tickets', '7001', 'confirm_new_vehicle', true, 'records_missing_readings', true));
  dev := (r->>'device_id')::uuid; i1 := (r->'issues'->0->>'id')::uuid;
  insert into chk values ('visit 1 saved after confirming', i1 is not null, r->>'error');
  update issues set created_at = created_at - interval '2 days' where id = i1;
  r := pg_temp.call(t1, 'create_maintenance_record', jsonb_build_object('vehicle_number', k||'-A', 'imei', k, 'issue_type', 'PMM', 'records_missing_readings', true));
  i2 := (r->'issues'->0->>'id')::uuid;
  insert into chk select 'visit 2 keeps visit 1 readings', s.power_on_hours = 100 and s.disk_health, s.power_on_hours::text from storage s where s.issue_id = i1;
  insert into chk select 'visit 2 empty readings stay empty', s.power_on_hours is null and s.disk_health is null, null from storage s where s.issue_id = i2;
  insert into chk select 'repeat count is 2 on both', bool_and(repeat_count = 2), string_agg(repeat_count::text, ',') from issues where device_id = dev;
  insert into chk select 'visit 1 not marked edited by visit 2', bool_and(edited_at is null or edited_at <= created_at + interval '2 days 1 minute'), null from issues where id = i1;
  insert into chk select 'empty ticket still clears the ticket (unchanged)', tickets is null, tickets from device where id = dev;
  select md5(to_jsonb(s)::text) into before from storage s where s.issue_id = i1;
  r := pg_temp.call(t1, 'update_maintenance_record', jsonb_build_object('issue_id', i2, 'device_id', dev, 'vehicle_number', k||'-A', 'imei', k, 'issue_type', 'PMM', 'power_on_hours', 222, 'records_missing_readings', true));
  insert into chk select 'editing visit 2 changes only visit 2', r->>'error' is null and (select power_on_hours from storage where issue_id = i2) = 222 and (select md5(to_jsonb(s)::text) from storage s where s.issue_id = i1) = before, r->>'error';

  r := pg_temp.call(t1, 'update_maintenance_record', jsonb_build_object('issue_id', i2, 'device_id', dev, 'vehicle_number', k||'-B', 'imei', k, 'issue_type', 'PMM', 'power_on_hours', 222, 'confirm_new_vehicle', true, 'records_missing_readings', true));
  insert into chk values ('device move asks first', r->>'detail' like '%move_device%', r->>'error');
  select id into va from vehicles where vehicle_number = k||'-A';
  r := pg_temp.call(t1, 'update_maintenance_record', jsonb_build_object('issue_id', i2, 'device_id', dev, 'vehicle_number', k||'-B', 'imei', k, 'issue_type', 'PMM', 'power_on_hours', 222, 'confirm_new_vehicle', true, 'confirm_move_from', va, 'records_missing_readings', true));
  select id into vb from vehicles where vehicle_number = k||'-B';
  insert into chk select 'confirmed move: device moves, visit 1 keeps its vehicle, no rename', d2.vehicle_id = vb and (select vehicle_id from issues where id = i1) = va and exists (select 1 from vehicles where id = va and vehicle_number = k||'-A'), r->>'error' from device d2 where d2.id = dev;
  insert into chk select 'repeat counts split by vehicle', bool_and(repeat_count = 1), string_agg(repeat_count::text, ',') from issues where device_id = dev;
  r := pg_temp.call(t1, 'update_maintenance_record', jsonb_build_object('issue_id', i1, 'device_id', dev, 'vehicle_number', k||'-B', 'imei', k, 'issue_type', 'SSD', 'power_on_hours', 100, 'records_missing_readings', true));
  insert into chk values ('older visit: record-only confirmation', r->>'detail' like '%record_only%', r->>'error');

  r := pg_temp.call(t2, 'update_maintenance_record', jsonb_build_object('issue_id', i2, 'device_id', dev, 'vehicle_number', k||'-B', 'imei', k, 'issue_type', 'X'));
  insert into chk values ('technician cannot edit a colleague''s record', r->>'error' like 'FORBIDDEN:%', r->>'error');
  update issues set created_by = null where id = i2;
  r := pg_temp.call(t1, 'update_maintenance_record', jsonb_build_object('issue_id', i2, 'device_id', dev, 'vehicle_number', k||'-B', 'imei', k, 'issue_type', 'X'));
  insert into chk values ('no creator: technician refused', r->>'error' like 'FORBIDDEN:Only an Admin%', r->>'error');
  r := pg_temp.call(ad, 'update_maintenance_record', jsonb_build_object('issue_id', i2, 'device_id', dev, 'vehicle_number', k||'-B', 'imei', k, 'issue_type', 'PMM', 'power_on_hours', 222, 'records_missing_readings', true));
  insert into chk values ('no creator: Admin allowed, creator stays empty', r->>'error' is null and (select created_by from issues where id = i2) is null, r->>'error');

  perform set_config('request.jwt.claims', jsonb_build_object('sub', t1, 'role', 'authenticated')::text, true);
  insert into chk select 'filter by vehicle at the visit', array_agg(id) = array[i1], count(*)::text from page_filtered_issues(jsonb_build_object('vehicleNumber', k||'-A'));
  insert into chk select 'filter: disk health Not recorded', i2 = any(array_agg(id)) and not i1 = any(array_agg(id)), count(*)::text from page_filtered_issues(jsonb_build_object('diskHealth', 'notRecorded'), 100000);

  for c in select * from (values
    ('technician cannot make themselves Admin', format('update public.profiles set role=''admin'' where id=%L', t1)),
    ('technician cannot write readings directly', format('update public.storage set power_on_hours=1 where issue_id=%L', i1)),
    ('technician cannot rename a vehicle directly', format('update public.vehicles set vehicle_number=''X'' where id=%L', va)),
    ('technician cannot call internal functions', format('select public.phase1_create_vehicle(%L)', k||'-Z')),
    ('technician cannot change the audit log', 'delete from public.audit_log')) x(name, q)
  loop
    b := false; e := null;
    set local role authenticated;
    begin execute c.q; get diagnostics n = row_count; b := n = 0; e := n || ' rows'; exception when others then b := true; e := sqlerrm; end;
    reset role;
    insert into chk values (c.name, b, e);
  end loop;
  begin update storage set power_on_hours = 1 where issue_id = i1; b := false; exception when others then b := sqlerrm like 'PROTECTED:%'; end;
  insert into chk values ('guard: owner cannot change a saved reading by accident', b, null);
  begin execute 'create or replace function public.update_maintenance_record(p jsonb) returns jsonb language sql as ''select p'''; b := false; exception when others then b := sqlerrm like 'PROTECTED:%'; e := sqlerrm; end;
  insert into chk values ('guard: an old save function is refused', b, left(e, 60));
  begin execute 'alter table public.storage drop column issue_id'; b := false; exception when others then b := sqlerrm like 'PROTECTED:%'; e := sqlerrm; end;
  insert into chk values ('guard: removing a link column is refused', b, left(e, 60));

  select string_agg(case when chk.ok then 'PASS ' else 'FAIL ' end || chk.name || case when chk.ok then '' else ' [' || coalesce(chk.note, '') || ']' end, E'\n'), count(*), count(*) filter (where chk.ok) into res, n, ok from chk;
  raise exception E'RESULTS (everything undone)\n%\n%/% passed', res, ok, n;
end
$check$;
