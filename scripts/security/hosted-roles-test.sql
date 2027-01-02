-- Role, ownership and sign-up checks that can run on the hosted Test project.
-- Writes nothing: the block always ends with an exception that carries the results, which
-- undoes everything it did. Needs one active admin and two active users.
do $test$
declare
  a uuid; t1 uuid; t2 uuid; rec uuid; n bigint; bad int := 0; out text := '';
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  p jsonb; r record; ok boolean; msg text; failed boolean;
begin
  select id into a from public.profiles where role = 'admin' and disabled_at is null order by created_at limit 1;
  select id into t1 from public.profiles where role = 'user' and disabled_at is null order by created_at limit 1;
  select id into t2 from public.profiles where role = 'user' and disabled_at is null and id <> t1 order by created_at limit 1;
  if a is null or t2 is null then raise exception 'needs one active admin and two active users'; end if;

  -- Sign-up
  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, confirmation_sent_at)
    values (u1, 'authenticated', 'authenticated', 'zz-self@example.invalid', '{"provider":"email"}', '{"role":"admin"}', now());
  select disabled_at is not null and role = 'user' into ok from public.profiles where id = u1;
  if ok is not true then bad := bad + 1; end if;
  out := out || E'\n' || case when ok then 'PASS ' else 'FAIL ' end || 'self-registered account starts inactive, as a technician';
  update auth.users set email_confirmed_at = now() where id = u1;
  select disabled_at is not null into ok from public.profiles where id = u1;
  if ok is not true then bad := bad + 1; end if;
  out := out || E'\n' || case when ok then 'PASS ' else 'FAIL ' end || 'still inactive after confirming the email';
  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data)
    values (u2, 'authenticated', 'authenticated', 'zz-admin-made@example.invalid', '{"provider":"email"}', '{}');
  update auth.users set email_confirmed_at = now() where id = u2;
  select disabled_at is null into ok from public.profiles where id = u2;
  if ok is not true then bad := bad + 1; end if;
  out := out || E'\n' || case when ok then 'PASS ' else 'FAIL ' end || 'account created by an admin is active';

  -- Records: t1 creates one, then everyone tries to edit it
  perform set_config('request.jwt.claims', json_build_object('sub', t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.create_maintenance_record('{"vehicle_number":"ZZ-SEC-V","imei":"ZZ-SEC-IMEI","issue_type":"ZZ","records_missing_readings":true,"confirm_new_vehicle":true}'::jsonb);
  reset role;
  select i.id into rec from public.issues i join public.device d on d.id = i.device_id where d.imei = 'ZZ-SEC-IMEI';
  select jsonb_strip_nulls(jsonb_build_object('records_missing_readings', true, 'issue_id', i.id, 'device_id', i.device_id, 'vehicle_id', i.vehicle_id,
      'vehicle_number', 'ZZ-SEC-V', 'imei', 'ZZ-SEC-IMEI', 'issue_type', i.issue_type, 'status', i.status, 'other_issue', 'ZZ edit',
      'device_status_id', (select id from public.device_status where issue_id = i.id), 'hardware_id', (select id from public.hardware where issue_id = i.id),
      'storage_id', (select id from public.storage where issue_id = i.id), 'replacements_id', (select id from public.replacements where issue_id = i.id)))
    into p from public.issues i where i.id = rec;

  for r in select * from (values
      (1, 'technician edits own record (allowed)', t1, '', false),
      (2, 'other technician edits it', t2, '', true),
      (3, 'admin edits it (allowed)', a, '', false),
      (4, 'technician edits a record without a creator', t1, 'update public.issues set created_by = null where id = %L', true),
      (5, 'admin edits a record without a creator (allowed)', a, '', false),
      (6, 'technician edits own record in the recycle bin', t1, format('update public.issues set created_by = %L, deleted_at = now() where id = %%L', t1), true),
      (7, 'disabled technician edits own record', t1, format('update public.issues set deleted_at = null where id = %%L; update public.profiles set disabled_at = now() where id = %L', t1), true)
    ) v(k, name, who, setup, refused) order by k
  loop
    if r.setup <> '' then
      perform set_config('request.jwt.claims', '', true);
      execute format(r.setup, rec);
    end if;
    failed := false; msg := '';
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', r.who, 'role', 'authenticated')::text, true);
      set local role authenticated;
      perform public.update_maintenance_record(p);
    exception when others then failed := true; msg := sqlerrm;
    end;
    reset role;
    if failed <> r.refused then bad := bad + 1; end if;
    out := out || E'\n' || case when failed = r.refused then 'PASS ' else 'FAIL ' end || r.name || case when msg <> '' then ' -> ' || left(msg, 90) else '' end;
  end loop;

  -- Recycle bin: only an admin reads a deleted record, and open lists get its id on a private channel.
  perform set_config('request.jwt.claims', '', true);
  update public.profiles set disabled_at = null where id = t1;
  update public.issues set deleted_at = now() where id = rec;
  for r in select * from (values ('its creator', t1, false), ('an admin', a, true)) v(name, who, sees) loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.who, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select (select count(*) from public.issues where id = rec) + (select count(*) from public.device_status where issue_id = rec) into n;
    reset role;
    ok := (n > 0) = r.sees;
    if not ok then bad := bad + 1; end if;
    out := out || E'\n' || case when ok then 'PASS ' else 'FAIL ' end || 'deleted record and its readings as read by ' || r.name || ': ' || n || ' rows';
  end loop;
  select count(*) into n from realtime.messages where topic = 'issues-removed' and payload = jsonb_build_object('id', rec) and private;
  if n = 0 then bad := bad + 1; end if;
  out := out || E'\n' || case when n > 0 then 'PASS ' else 'FAIL ' end || 'the deletion notice is private and holds only the record id';
  failed := false; msg := '';
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', t1, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into realtime.messages (payload, event, topic, private, extension) values ('{}', 'removed', 'issues-removed', true, 'broadcast');
  exception when others then failed := true; msg := sqlerrm;
  end;
  reset role;
  if not failed then bad := bad + 1; end if;
  out := out || E'\n' || case when failed then 'PASS ' else 'FAIL ' end || 'technician sends a false deletion notice -> ' || left(msg, 90);

  select count(*) into n from public.audit_log where actor_id in (t1, a) and transaction_id = txid_current();
  out := out || E'\n' || 'INFO audit rows written by these saves: ' || n;
  raise exception 'RESULTS failed=% %', bad, out;
end;
$test$;
