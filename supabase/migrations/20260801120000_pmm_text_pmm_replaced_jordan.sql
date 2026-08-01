-- pmm_software: double precision -> text; replacements.pmm_replaced; issues jordan_* fields.
-- Updates create/update_maintenance_record and page_filtered_issues accordingly.

-- ---------------------------------------------------------------------------
-- 1. Schema changes
-- ---------------------------------------------------------------------------

ALTER TABLE public.device_status
  ALTER COLUMN pmm_software TYPE text
  USING CASE
    WHEN pmm_software IS NULL THEN NULL
    ELSE trim(to_char(pmm_software, 'FM999999999990.##########'))
  END;

ALTER TABLE public.replacements
  ADD COLUMN IF NOT EXISTS pmm_replaced boolean NOT NULL DEFAULT false;

ALTER TABLE public.issues
  ADD COLUMN IF NOT EXISTS jordan_reported boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS jordan_reviewed_by text,
  ADD COLUMN IF NOT EXISTS jordan_reported_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. create_maintenance_record / update_maintenance_record
-- ---------------------------------------------------------------------------

create or replace function public.create_maintenance_record(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_vehicle_number text;
  v_imei text;
  v_vehicle_id uuid;
  v_device_id uuid;
  v_reuse_device boolean := false;
  v_device_status_id uuid;
  v_hardware_id uuid;
  v_storage_id uuid;
  v_replacements_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;

  v_vehicle_number := nullif(btrim(coalesce(p->>'vehicle_number', '')), '');
  v_imei := nullif(btrim(coalesce(p->>'imei', '')), '');

  if v_vehicle_number is null then
    raise exception 'VALIDATION:Vehicle number is required' using errcode = 'P0001';
  end if;
  if v_imei is null then
    raise exception 'VALIDATION:Device IMEI is required' using errcode = 'P0001';
  end if;

  insert into public.vehicles (vehicle_number, description)
  values (v_vehicle_number, coalesce(p->>'vehicle_description', ''))
  on conflict (vehicle_number) do update
    set description = coalesce(excluded.description, public.vehicles.description)
  returning id into v_vehicle_id;

  select d.id into v_device_id
  from public.device d
  where btrim(d.imei) = v_imei;

  if v_device_id is not null then
    v_reuse_device := true;
    perform public.record_device_vehicle_assignment(v_device_id, v_vehicle_id);
  end if;

  if v_reuse_device then
    update public.device
    set
      vehicle_id = v_vehicle_id,
      description = coalesce(p->>'device_description', ''),
      tickets = nullif(btrim(coalesce(p->>'device_tickets', '')), '')
    where id = v_device_id;

    select id into v_device_status_id from public.device_status where device_id = v_device_id order by created_at desc limit 1;
    if v_device_status_id is not null then
      update public.device_status set
        software_version = coalesce(p->>'software_version', ''),
        flespi_status = coalesce(p->>'flespi_status', ''),
        screen_status = coalesce(p->>'screen_status', ''),
        dotmatrix_status = coalesce(p->>'dotmatrix_status', ''),
        ssh_status = coalesce((p->>'ssh_status')::boolean, false),
        pmm_software = nullif(btrim(coalesce(p->>'pmm_software', '')), ''),
        description = coalesce(p->>'device_status_description', '')
      where id = v_device_status_id;
    else
      insert into public.device_status (device_id, software_version, flespi_status, screen_status, dotmatrix_status, ssh_status, pmm_software, description)
      values (v_device_id, coalesce(p->>'software_version', ''), coalesce(p->>'flespi_status', ''), coalesce(p->>'screen_status', ''), coalesce(p->>'dotmatrix_status', ''), coalesce((p->>'ssh_status')::boolean, false), nullif(btrim(coalesce(p->>'pmm_software', '')), ''), coalesce(p->>'device_status_description', ''));
    end if;

    select id into v_hardware_id from public.hardware where device_id = v_device_id order by created_at desc limit 1;
    if v_hardware_id is not null then
      update public.hardware set motherboard_type = coalesce(p->>'motherboard_type', ''), pmm_type = coalesce(p->>'pmm_type', ''), description = coalesce(p->>'hardware_description', '') where id = v_hardware_id;
    else
      insert into public.hardware (device_id, motherboard_type, pmm_type, description) values (v_device_id, coalesce(p->>'motherboard_type', ''), coalesce(p->>'pmm_type', ''), coalesce(p->>'hardware_description', ''));
    end if;

    select id into v_storage_id from public.storage where device_id = v_device_id order by created_at desc limit 1;
    if v_storage_id is not null then
      update public.storage set ssd_type = coalesce(p->>'ssd_type', ''), disk_health = coalesce((p->>'disk_health')::boolean, false), power_on_hours = coalesce((p->>'power_on_hours')::integer, 0), power_cycles = coalesce((p->>'power_cycles')::integer, 0), power_off = coalesce((p->>'power_off')::integer, 0), lifetime = coalesce((p->>'lifetime')::integer, 0), summary_ssd = coalesce(p->>'summary_ssd', ''), description = coalesce(p->>'storage_description', '') where id = v_storage_id;
    else
      insert into public.storage (device_id, ssd_type, disk_health, power_on_hours, power_cycles, power_off, lifetime, summary_ssd, description) values (v_device_id, coalesce(p->>'ssd_type', ''), coalesce((p->>'disk_health')::boolean, false), coalesce((p->>'power_on_hours')::integer, 0), coalesce((p->>'power_cycles')::integer, 0), coalesce((p->>'power_off')::integer, 0), coalesce((p->>'lifetime')::integer, 0), coalesce(p->>'summary_ssd', ''), coalesce(p->>'storage_description', ''));
    end if;

    select id into v_replacements_id from public.replacements where device_id = v_device_id order by created_at desc limit 1;
    if v_replacements_id is not null then
      update public.replacements set
        ssd = coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD",
        motherboard = coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD",
        sata_cable = coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable,
        imei_changed = coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false'),
        sim_changed = coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false'),
        device_changed = coalesce((p->>'device_changed')::boolean, false),
        pmm_replaced = coalesce((p->>'pmm_replaced')::boolean, false),
        description = coalesce(p->>'replacements_description', '')
      where id = v_replacements_id;
    else
      insert into public.replacements (device_id, ssd, motherboard, sata_cable, imei_changed, sim_changed, device_changed, pmm_replaced, description)
      values (v_device_id, coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD", coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD", coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable, coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false'), coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false'), coalesce((p->>'device_changed')::boolean, false), coalesce((p->>'pmm_replaced')::boolean, false), coalesce(p->>'replacements_description', ''));
    end if;
  else
    insert into public.device (vehicle_id, imei, description, tickets)
    values (v_vehicle_id, v_imei, coalesce(p->>'device_description', ''), nullif(btrim(coalesce(p->>'device_tickets', '')), ''))
    returning id into v_device_id;

    perform public.record_device_vehicle_assignment(v_device_id, v_vehicle_id);

    insert into public.device_status (device_id, software_version, flespi_status, screen_status, dotmatrix_status, ssh_status, pmm_software, description)
    values (v_device_id, coalesce(p->>'software_version', ''), coalesce(p->>'flespi_status', ''), coalesce(p->>'screen_status', ''), coalesce(p->>'dotmatrix_status', ''), coalesce((p->>'ssh_status')::boolean, false), nullif(btrim(coalesce(p->>'pmm_software', '')), ''), coalesce(p->>'device_status_description', ''));

    insert into public.hardware (device_id, motherboard_type, pmm_type, description)
    values (v_device_id, coalesce(p->>'motherboard_type', ''), coalesce(p->>'pmm_type', ''), coalesce(p->>'hardware_description', ''));

    insert into public.storage (device_id, ssd_type, disk_health, power_on_hours, power_cycles, power_off, lifetime, summary_ssd, description)
    values (v_device_id, coalesce(p->>'ssd_type', ''), coalesce((p->>'disk_health')::boolean, false), coalesce((p->>'power_on_hours')::integer, 0), coalesce((p->>'power_cycles')::integer, 0), coalesce((p->>'power_off')::integer, 0), coalesce((p->>'lifetime')::integer, 0), coalesce(p->>'summary_ssd', ''), coalesce(p->>'storage_description', ''));

    insert into public.replacements (device_id, ssd, motherboard, sata_cable, imei_changed, sim_changed, device_changed, pmm_replaced, description)
    values (v_device_id, coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD", coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD", coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable, coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false'), coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false'), coalesce((p->>'device_changed')::boolean, false), coalesce((p->>'pmm_replaced')::boolean, false), coalesce(p->>'replacements_description', ''));
  end if;

  insert into public.issues (
    device_id, issue_type, motherboard_issue, pmm_issue, ssd_issue,
    other_issue, description,
    created_by, status,
    jordan_reported, jordan_reviewed_by, jordan_reported_at
  )
  values (
    v_device_id,
    coalesce(p->>'issue_type', ''),
    coalesce(p->>'motherboard_issue', ''),
    coalesce(p->>'pmm_issue', ''),
    coalesce(p->>'ssd_issue', ''),
    coalesce(p->>'other_issue', ''),
    coalesce(p->>'issue_description', ''),
    v_user_id,
    coalesce(nullif(btrim(p->>'status'), ''), 'open')::public.issue_status,
    coalesce((p->>'jordan_reported')::boolean, false),
    case when coalesce((p->>'jordan_reported')::boolean, false)
      then nullif(btrim(coalesce(p->>'jordan_reviewed_by', '')), '') else null end,
    case when coalesce((p->>'jordan_reported')::boolean, false)
      then now() else null end
  );

  return jsonb_build_object(
    'device_id', v_device_id,
    'issues', (
      select coalesce(jsonb_agg(row_to_json(i)::jsonb order by i.created_at desc), '[]'::jsonb)
      from public.issues i
      where i.device_id = v_device_id
    )
  );
end;
$$;

create or replace function public.update_maintenance_record(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_issue_id uuid;
  v_current_device_id uuid;
  v_current_vehicle_id uuid;
  v_new_vehicle_number text;
  v_new_imei text;
  v_target_vehicle_id uuid;
  v_target_device_id uuid;
  v_existing_device_id uuid;
  v_current_imei text;
  v_device_changed boolean;
  v_device_status_id uuid;
  v_hardware_id uuid;
  v_storage_id uuid;
  v_replacements_id uuid;
  v_old_status public.issue_status;
  v_new_status public.issue_status;
begin
  v_user_id := auth.uid();
  if v_user_id is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;

  v_issue_id := (p->>'issue_id')::uuid;
  v_current_device_id := (p->>'device_id')::uuid;
  v_current_vehicle_id := (p->>'vehicle_id')::uuid;

  select i.status into v_old_status
  from public.issues i
  where i.id = v_issue_id;

  v_new_status := coalesce(
    nullif(btrim(coalesce(p->>'status', '')), ''),
    v_old_status::text,
    'open'
  )::public.issue_status;

  v_new_vehicle_number := nullif(btrim(coalesce(p->>'vehicle_number', '')), '');
  v_new_imei := nullif(btrim(coalesce(p->>'imei', '')), '');

  if v_new_vehicle_number is null then
    raise exception 'VALIDATION:Vehicle number is required' using errcode = 'P0001';
  end if;
  if v_new_imei is null then
    raise exception 'VALIDATION:Device IMEI is required' using errcode = 'P0001';
  end if;

  select id into v_target_vehicle_id
  from public.vehicles
  where btrim(vehicle_number) = v_new_vehicle_number
  limit 1;

  if v_target_vehicle_id is null then
    update public.vehicles set vehicle_number = v_new_vehicle_number, description = coalesce(p->>'vehicle_description', '') where id = v_current_vehicle_id;
    v_target_vehicle_id := v_current_vehicle_id;
  else
    update public.vehicles set description = coalesce(p->>'vehicle_description', '') where id = v_target_vehicle_id;
  end if;

  select btrim(imei) into v_current_imei from public.device where id = v_current_device_id;

  select d.id into v_existing_device_id
  from public.device d where btrim(d.imei) = v_new_imei;

  if v_existing_device_id is not null then
    v_target_device_id := v_existing_device_id;
  elsif v_new_imei is distinct from v_current_imei then
    insert into public.device (vehicle_id, imei, description, tickets)
    values (v_target_vehicle_id, v_new_imei, coalesce(p->>'device_description', ''), nullif(btrim(coalesce(p->>'device_tickets', '')), ''))
    returning id into v_target_device_id;
    perform public.record_device_vehicle_assignment(v_target_device_id, v_target_vehicle_id);
  else
    v_target_device_id := v_current_device_id;
  end if;

  v_device_changed := (v_target_device_id is distinct from v_current_device_id);

  perform public.record_device_vehicle_assignment(v_target_device_id, v_target_vehicle_id);

  update public.device
  set
    vehicle_id = v_target_vehicle_id,
    imei = v_new_imei,
    description = coalesce(p->>'device_description', ''),
    tickets = nullif(btrim(coalesce(p->>'device_tickets', '')), '')
  where id = v_target_device_id;

  if v_device_changed then
    select id into v_device_status_id from public.device_status where device_id = v_target_device_id order by created_at desc limit 1;
    select id into v_hardware_id from public.hardware where device_id = v_target_device_id order by created_at desc limit 1;
    select id into v_storage_id from public.storage where device_id = v_target_device_id order by created_at desc limit 1;
    select id into v_replacements_id from public.replacements where device_id = v_target_device_id order by created_at desc limit 1;
  else
    v_device_status_id := nullif(p->>'device_status_id', '')::uuid;
    v_hardware_id := nullif(p->>'hardware_id', '')::uuid;
    v_storage_id := nullif(p->>'storage_id', '')::uuid;
    v_replacements_id := nullif(p->>'replacements_id', '')::uuid;
  end if;

  if v_device_status_id is not null then
    update public.device_status set
      software_version = coalesce(p->>'software_version', ''),
      flespi_status = coalesce(p->>'flespi_status', ''),
      screen_status = coalesce(p->>'screen_status', ''),
      dotmatrix_status = coalesce(p->>'dotmatrix_status', ''),
      ssh_status = coalesce((p->>'ssh_status')::boolean, false),
      pmm_software = nullif(btrim(coalesce(p->>'pmm_software', '')), ''),
      description = coalesce(p->>'device_status_description', '')
    where id = v_device_status_id and device_id = v_target_device_id;
  else
    insert into public.device_status (device_id, software_version, flespi_status, screen_status, dotmatrix_status, ssh_status, pmm_software, description)
    values (v_target_device_id, coalesce(p->>'software_version', ''), coalesce(p->>'flespi_status', ''), coalesce(p->>'screen_status', ''), coalesce(p->>'dotmatrix_status', ''), coalesce((p->>'ssh_status')::boolean, false), nullif(btrim(coalesce(p->>'pmm_software', '')), ''), coalesce(p->>'device_status_description', ''));
  end if;

  if v_hardware_id is not null then
    update public.hardware set motherboard_type = coalesce(p->>'motherboard_type', ''), pmm_type = coalesce(p->>'pmm_type', ''), description = coalesce(p->>'hardware_description', '') where id = v_hardware_id and device_id = v_target_device_id;
  else
    insert into public.hardware (device_id, motherboard_type, pmm_type, description) values (v_target_device_id, coalesce(p->>'motherboard_type', ''), coalesce(p->>'pmm_type', ''), coalesce(p->>'hardware_description', ''));
  end if;

  if v_storage_id is not null then
    update public.storage set ssd_type = coalesce(p->>'ssd_type', ''), disk_health = coalesce((p->>'disk_health')::boolean, false), power_on_hours = coalesce((p->>'power_on_hours')::integer, 0), power_cycles = coalesce((p->>'power_cycles')::integer, 0), power_off = coalesce((p->>'power_off')::integer, 0), lifetime = coalesce((p->>'lifetime')::integer, 0), summary_ssd = coalesce(p->>'summary_ssd', ''), description = coalesce(p->>'storage_description', '') where id = v_storage_id and device_id = v_target_device_id;
  else
    insert into public.storage (device_id, ssd_type, disk_health, power_on_hours, power_cycles, power_off, lifetime, summary_ssd, description) values (v_target_device_id, coalesce(p->>'ssd_type', ''), coalesce((p->>'disk_health')::boolean, false), coalesce((p->>'power_on_hours')::integer, 0), coalesce((p->>'power_cycles')::integer, 0), coalesce((p->>'power_off')::integer, 0), coalesce((p->>'lifetime')::integer, 0), coalesce(p->>'summary_ssd', ''), coalesce(p->>'storage_description', ''));
  end if;

  if v_replacements_id is not null then
    update public.replacements set
      ssd = coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD",
      motherboard = coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD",
      sata_cable = coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable,
      imei_changed = coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false'),
      sim_changed = coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false'),
      device_changed = coalesce((p->>'device_changed')::boolean, false),
      pmm_replaced = coalesce((p->>'pmm_replaced')::boolean, false),
      description = coalesce(p->>'replacements_description', '')
    where id = v_replacements_id and device_id = v_target_device_id;
  else
    insert into public.replacements (device_id, ssd, motherboard, sata_cable, imei_changed, sim_changed, device_changed, pmm_replaced, description)
    values (v_target_device_id, coalesce(nullif(btrim(p->>'ssd'), ''), 'No')::public."SSD", coalesce(nullif(btrim(p->>'motherboard'), ''), 'No')::public."MOTHERBOARD", coalesce(nullif(btrim(p->>'sata_cable'), ''), 'No')::public.sata_cable, coalesce(nullif(btrim(p->>'imei_changed'), ''), 'false'), coalesce(nullif(btrim(p->>'sim_changed'), ''), 'false'), coalesce((p->>'device_changed')::boolean, false), coalesce((p->>'pmm_replaced')::boolean, false), coalesce(p->>'replacements_description', ''));
  end if;

  update public.issues
  set
    device_id = v_target_device_id,
    issue_type = coalesce(p->>'issue_type', ''),
    motherboard_issue = coalesce(p->>'motherboard_issue', ''),
    pmm_issue = coalesce(p->>'pmm_issue', ''),
    ssd_issue = coalesce(p->>'ssd_issue', ''),
    other_issue = coalesce(p->>'other_issue', ''),
    description = coalesce(p->>'issue_description', ''),
    status = v_new_status,
    resolved_by = case
      when v_new_status = 'resolved'::public.issue_status
        and v_old_status is distinct from 'resolved'::public.issue_status
      then v_user_id
      else resolved_by
    end,
    resolved_at = case
      when v_new_status = 'resolved'::public.issue_status
        and v_old_status is distinct from 'resolved'::public.issue_status
      then now()
      else resolved_at
    end,
    jordan_reported = coalesce((p->>'jordan_reported')::boolean, false),
    jordan_reviewed_by = case when coalesce((p->>'jordan_reported')::boolean, false)
      then nullif(btrim(coalesce(p->>'jordan_reviewed_by', '')), '') else null end,
    jordan_reported_at = case
      when coalesce((p->>'jordan_reported')::boolean, false)
      then coalesce(jordan_reported_at, now())
      else null
    end
  where id = v_issue_id;

  return jsonb_build_object(
    'device_id', v_target_device_id,
    'issues', (
      select coalesce(jsonb_agg(row_to_json(i)::jsonb order by i.created_at desc), '[]'::jsonb)
      from public.issues i
      where i.device_id = v_target_device_id
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. page_filtered_issues (minimal filter/search changes for new fields)
-- ---------------------------------------------------------------------------

create or replace function public.jsonb_filter_present(p jsonb)
returns boolean
language sql
immutable
as $$
  select case
    when p is null or p = 'null'::jsonb then false
    when jsonb_typeof(p) = 'array' then exists (
      select 1
      from jsonb_array_elements_text(p) as t(val)
      where nullif(trim(t.val), '') is not null
    )
    when jsonb_typeof(p) = 'string' then nullif(trim(p #>> '{}'), '') is not null
    when jsonb_typeof(p) in ('number', 'boolean') then true
    else false
  end;
$$;

grant execute on function public.jsonb_filter_present(jsonb) to anon, authenticated;

create or replace function public.page_filtered_issues(
  p_filters jsonb default '{}'::jsonb,
  p_limit integer default 50,
  p_offset integer default 0,
  p_sort_key text default 'created_at',
  p_sort_asc boolean default false
)
returns table(id uuid, total_count bigint)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_search text := nullif(trim(coalesce(p_filters->>'globalSearch', '')), '');
  v_search_pat text := case when v_search is null then null else '%' || public.escape_ilike_pattern(v_search) || '%' end;
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100000));
  v_offset int := greatest(0, coalesce(p_offset, 0));
  v_sort text := coalesce(nullif(trim(p_sort_key), ''), 'created_at');
  v_asc boolean := coalesce(p_sort_asc, false);
  v_critical boolean := coalesce((p_filters->>'criticalOnly')::boolean, false);
  v_recycle_bin boolean := coalesce((p_filters->>'recycleBinOnly')::boolean, false);
  v_has_date boolean :=
       nullif(trim(coalesce(p_filters->>'createdFrom', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'createdTo', '')), '') is not null;
  v_has_or_filters boolean;
begin
  v_has_or_filters :=
       v_search_pat is not null
    or public.jsonb_filter_present(p_filters->'issueType')
    or public.jsonb_filter_present(p_filters->'motherboardIssue')
    or public.jsonb_filter_present(p_filters->'pmmIssue')
    or public.jsonb_filter_present(p_filters->'ssdIssue')
    or public.jsonb_filter_present(p_filters->'otherIssue')
    or public.jsonb_filter_present(p_filters->'deviceImei')
    or public.jsonb_filter_present(p_filters->'deviceTickets')
    or public.jsonb_filter_present(p_filters->'vehicleNumber')
    or public.jsonb_filter_present(p_filters->'softwareVersion')
    or public.jsonb_filter_present(p_filters->'flespiStatus')
    or public.jsonb_filter_present(p_filters->'screenStatus')
    or public.jsonb_filter_present(p_filters->'dotmatrixStatus')
    or public.jsonb_filter_present(p_filters->'sshStatus')
    or public.jsonb_filter_present(p_filters->'pmmSoftware')
    or public.jsonb_filter_present(p_filters->'motherboardType')
    or public.jsonb_filter_present(p_filters->'pmmType')
    or public.jsonb_filter_present(p_filters->'ssdType')
    or public.jsonb_filter_present(p_filters->'diskHealth')
    or public.jsonb_filter_present(p_filters->'powerOnHoursMin')
    or public.jsonb_filter_present(p_filters->'powerOnHoursMax')
    or public.jsonb_filter_present(p_filters->'powerCyclesMin')
    or public.jsonb_filter_present(p_filters->'powerCyclesMax')
    or public.jsonb_filter_present(p_filters->'powerOffCountMin')
    or public.jsonb_filter_present(p_filters->'powerOffCountMax')
    or public.jsonb_filter_present(p_filters->'lifetimeMin')
    or public.jsonb_filter_present(p_filters->'lifetimeMax')
    or nullif(trim(coalesce(p_filters->>'ssd', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'motherboard', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'sataCable', '')), '') is not null
    or public.jsonb_filter_present(p_filters->'deviceChanged')
    or public.jsonb_filter_present(p_filters->'pmmReplaced')
    or public.jsonb_filter_present(p_filters->'jordanReported')
    or public.jsonb_filter_present(p_filters->'jordanReviewedBy')
    or nullif(trim(coalesce(p_filters->>'imeiChanged', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'simChanged', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'createdBy', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'editedBy', '')), '') is not null;

  return query
  with base as (
    select
      i.id, i.created_at, i.edited_at, i.issue_type, i.motherboard_issue, i.pmm_issue, i.ssd_issue, i.other_issue,
      i.description as issue_description, i.repeat_count, i.deleted_at, d.imei as device_imei, d.tickets as device_tickets, v.vehicle_number,
      ds.flespi_status, ds.screen_status
    from public.issues i
    left join public.device d on d.id = i.device_id
    left join public.vehicles v on v.id = d.vehicle_id
    left join lateral (select ds0.* from public.device_status ds0 where ds0.device_id = d.id order by ds0.created_at desc nulls last limit 1) ds on true
    left join lateral (select h0.* from public.hardware h0 where h0.device_id = d.id order by h0.created_at desc nulls last limit 1) h on true
    left join lateral (select s0.* from public.storage s0 where s0.device_id = d.id order by s0.created_at desc nulls last limit 1) s on true
    left join lateral (select r0.* from public.replacements r0 where r0.device_id = d.id order by r0.created_at desc nulls last limit 1) r on true
    left join public.profiles created_p on created_p.id = i.created_by
    left join public.profiles edited_p on edited_p.id = i.resolved_by
    where
      (
        not v_has_or_filters
        or (
          (public.jsonb_filter_present(p_filters->'issueType') and public.exact_text_filter_matches(i.issue_type, p_filters->'issueType'))
          or (public.jsonb_filter_present(p_filters->'motherboardIssue') and public.text_filter_matches(i.motherboard_issue, p_filters->'motherboardIssue'))
          or (public.jsonb_filter_present(p_filters->'pmmIssue') and public.text_filter_matches(i.pmm_issue, p_filters->'pmmIssue'))
          or (public.jsonb_filter_present(p_filters->'ssdIssue') and public.text_filter_matches(i.ssd_issue, p_filters->'ssdIssue'))
          or (public.jsonb_filter_present(p_filters->'otherIssue') and public.text_filter_matches(i.other_issue, p_filters->'otherIssue'))
          or (public.jsonb_filter_present(p_filters->'deviceImei') and public.exact_text_filter_matches(d.imei, p_filters->'deviceImei'))
          or (public.jsonb_filter_present(p_filters->'deviceTickets') and public.exact_text_filter_matches(d.tickets, p_filters->'deviceTickets'))
          or (public.jsonb_filter_present(p_filters->'vehicleNumber') and public.exact_text_filter_matches(v.vehicle_number, p_filters->'vehicleNumber'))
          or (public.jsonb_filter_present(p_filters->'softwareVersion') and public.exact_text_filter_matches(ds.software_version, p_filters->'softwareVersion'))
          or (public.jsonb_filter_present(p_filters->'flespiStatus') and public.exact_text_filter_matches(ds.flespi_status, p_filters->'flespiStatus'))
          or (public.jsonb_filter_present(p_filters->'screenStatus') and public.exact_text_filter_matches(ds.screen_status, p_filters->'screenStatus'))
          or (public.jsonb_filter_present(p_filters->'dotmatrixStatus') and public.exact_text_filter_matches(ds.dotmatrix_status, p_filters->'dotmatrixStatus'))
          or (public.jsonb_filter_present(p_filters->'sshStatus') and ds.ssh_status = (p_filters->>'sshStatus')::boolean)
          or (public.jsonb_filter_present(p_filters->'pmmSoftware') and public.exact_text_filter_matches(ds.pmm_software, p_filters->'pmmSoftware'))
          or (public.jsonb_filter_present(p_filters->'motherboardType') and public.exact_text_filter_matches(h.motherboard_type, p_filters->'motherboardType'))
          or (public.jsonb_filter_present(p_filters->'pmmType') and public.exact_text_filter_matches(h.pmm_type, p_filters->'pmmType'))
          or (public.jsonb_filter_present(p_filters->'ssdType') and public.exact_text_filter_matches(s.ssd_type, p_filters->'ssdType'))
          or (public.jsonb_filter_present(p_filters->'diskHealth') and s.disk_health = (p_filters->>'diskHealth')::boolean)
          or (
            (public.jsonb_filter_present(p_filters->'powerOnHoursMin') or public.jsonb_filter_present(p_filters->'powerOnHoursMax'))
            and (p_filters->>'powerOnHoursMin' is null or p_filters->>'powerOnHoursMin' = '' or s.power_on_hours >= (p_filters->>'powerOnHoursMin')::integer)
            and (p_filters->>'powerOnHoursMax' is null or p_filters->>'powerOnHoursMax' = '' or s.power_on_hours <= (p_filters->>'powerOnHoursMax')::integer)
          )
          or (
            (public.jsonb_filter_present(p_filters->'powerCyclesMin') or public.jsonb_filter_present(p_filters->'powerCyclesMax'))
            and (p_filters->>'powerCyclesMin' is null or p_filters->>'powerCyclesMin' = '' or s.power_cycles >= (p_filters->>'powerCyclesMin')::integer)
            and (p_filters->>'powerCyclesMax' is null or p_filters->>'powerCyclesMax' = '' or s.power_cycles <= (p_filters->>'powerCyclesMax')::integer)
          )
          or (
            (public.jsonb_filter_present(p_filters->'powerOffCountMin') or public.jsonb_filter_present(p_filters->'powerOffCountMax'))
            and (p_filters->>'powerOffCountMin' is null or p_filters->>'powerOffCountMin' = '' or s.power_off >= (p_filters->>'powerOffCountMin')::integer)
            and (p_filters->>'powerOffCountMax' is null or p_filters->>'powerOffCountMax' = '' or s.power_off <= (p_filters->>'powerOffCountMax')::integer)
          )
          or (
            (public.jsonb_filter_present(p_filters->'lifetimeMin') or public.jsonb_filter_present(p_filters->'lifetimeMax'))
            and (p_filters->>'lifetimeMin' is null or p_filters->>'lifetimeMin' = '' or s.lifetime >= (p_filters->>'lifetimeMin')::integer)
            and (p_filters->>'lifetimeMax' is null or p_filters->>'lifetimeMax' = '' or s.lifetime <= (p_filters->>'lifetimeMax')::integer)
          )
          or (nullif(trim(coalesce(p_filters->>'ssd', '')), '') is not null and r.ssd::text = p_filters->>'ssd')
          or (nullif(trim(coalesce(p_filters->>'motherboard', '')), '') is not null and r.motherboard::text = p_filters->>'motherboard')
          or (nullif(trim(coalesce(p_filters->>'sataCable', '')), '') is not null and r.sata_cable::text = p_filters->>'sataCable')
          or (public.jsonb_filter_present(p_filters->'deviceChanged') and r.device_changed = (p_filters->>'deviceChanged')::boolean)
          or (public.jsonb_filter_present(p_filters->'pmmReplaced') and r.pmm_replaced = (p_filters->>'pmmReplaced')::boolean)
          or (public.jsonb_filter_present(p_filters->'jordanReported') and i.jordan_reported = (p_filters->>'jordanReported')::boolean)
          or (public.jsonb_filter_present(p_filters->'jordanReviewedBy') and public.text_filter_matches(i.jordan_reviewed_by, p_filters->'jordanReviewedBy'))
          or (nullif(trim(coalesce(p_filters->>'imeiChanged', '')), '') is not null and (
            case
              when lower(trim(p_filters->>'imeiChanged')) in ('false','no','no change') then lower(coalesce(r.imei_changed,'')) in ('false','no','no change','')
              when lower(trim(p_filters->>'imeiChanged')) in ('true','yes') then lower(coalesce(r.imei_changed,'')) not in ('false','no','no change','')
              else coalesce(r.imei_changed,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'imeiChanged') || '%'
            end
          ))
          or (nullif(trim(coalesce(p_filters->>'simChanged', '')), '') is not null and (
            case
              when lower(trim(p_filters->>'simChanged')) in ('false','no','no change') then lower(coalesce(r.sim_changed,'')) in ('false','no','no change','')
              when lower(trim(p_filters->>'simChanged')) in ('true','yes') then lower(coalesce(r.sim_changed,'')) not in ('false','no','no change','')
              else coalesce(r.sim_changed,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'simChanged') || '%'
            end
          ))
          or (
            nullif(trim(coalesce(p_filters->>'createdBy', '')), '') is not null
            and (
              coalesce(created_p.full_name,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'createdBy') || '%'
              or coalesce(created_p.email,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'createdBy') || '%'
            )
          )
          or (
            nullif(trim(coalesce(p_filters->>'editedBy', '')), '') is not null
            and (
              coalesce(edited_p.full_name,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'editedBy') || '%'
              or coalesce(edited_p.email,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'editedBy') || '%'
            )
          )
          or (
            v_search_pat is not null and (
              i.issue_type ilike v_search_pat
              or i.motherboard_issue ilike v_search_pat
              or i.pmm_issue ilike v_search_pat
              or i.ssd_issue ilike v_search_pat
              or i.other_issue ilike v_search_pat
              or coalesce(d.imei,'') ilike v_search_pat
              or coalesce(d.tickets,'') ilike v_search_pat
              or coalesce(v.vehicle_number,'') ilike v_search_pat
              or coalesce(ds.software_version,'') ilike v_search_pat
              or coalesce(ds.flespi_status,'') ilike v_search_pat
              or coalesce(ds.screen_status,'') ilike v_search_pat
              or coalesce(ds.dotmatrix_status,'') ilike v_search_pat
              or coalesce(ds.pmm_software,'') ilike v_search_pat
              or coalesce(i.jordan_reviewed_by,'') ilike v_search_pat
              or coalesce(h.motherboard_type,'') ilike v_search_pat
              or coalesce(h.pmm_type,'') ilike v_search_pat
              or coalesce(s.ssd_type,'') ilike v_search_pat
            )
          )
        )
      )
      and (
        not v_has_date
        or (
          (coalesce(p_filters->>'createdFrom', '') = '' or i.created_at >= (p_filters->>'createdFrom')::timestamptz)
          and (coalesce(p_filters->>'createdTo', '') = '' or i.created_at <= (p_filters->>'createdTo')::timestamptz)
        )
      )
      and (not v_critical or i.issue_type ilike '%critical%' or i.issue_type ilike '%urgent%' or i.motherboard_issue ilike '%critical%' or i.motherboard_issue ilike '%fail%' or i.pmm_issue ilike '%critical%' or i.pmm_issue ilike '%fail%' or i.ssd_issue ilike '%critical%' or i.ssd_issue ilike '%fail%')
      and (case when v_recycle_bin then i.deleted_at is not null else i.deleted_at is null end)
  ),
  ordered as (
    select b.id, count(*) over()::bigint as total_count from base b
    order by
      case when v_sort = 'created_at' and not v_asc then b.created_at end desc nulls last,
      case when v_sort = 'created_at' and v_asc then b.created_at end asc nulls last,
      case when v_sort = 'edited_at' and not v_asc then b.edited_at end desc nulls last,
      case when v_sort = 'edited_at' and v_asc then b.edited_at end asc nulls last,
      case when v_sort = 'issue_type' and not v_asc then b.issue_type end desc nulls last,
      case when v_sort = 'issue_type' and v_asc then b.issue_type end asc nulls last,
      case when v_sort = 'motherboard_issue' and not v_asc then b.motherboard_issue end desc nulls last,
      case when v_sort = 'motherboard_issue' and v_asc then b.motherboard_issue end asc nulls last,
      case when v_sort = 'pmm_issue' and not v_asc then b.pmm_issue end desc nulls last,
      case when v_sort = 'pmm_issue' and v_asc then b.pmm_issue end asc nulls last,
      case when v_sort = 'ssd_issue' and not v_asc then b.ssd_issue end desc nulls last,
      case when v_sort = 'ssd_issue' and v_asc then b.ssd_issue end asc nulls last,
      case when v_sort = 'other_issue' and not v_asc then b.other_issue end desc nulls last,
      case when v_sort = 'other_issue' and v_asc then b.other_issue end asc nulls last,
      case when v_sort = 'description' and not v_asc then b.issue_description end desc nulls last,
      case when v_sort = 'description' and v_asc then b.issue_description end asc nulls last,
      case when v_sort = 'imei' and not v_asc then b.device_imei end desc nulls last,
      case when v_sort = 'imei' and v_asc then b.device_imei end asc nulls last,
      case when v_sort = 'tickets' and not v_asc then b.device_tickets end desc nulls last,
      case when v_sort = 'tickets' and v_asc then b.device_tickets end asc nulls last,
      case when v_sort = 'vehicle_number' and not v_asc then b.vehicle_number end desc nulls last,
      case when v_sort = 'vehicle_number' and v_asc then b.vehicle_number end asc nulls last,
      case when v_sort = 'flespi_status' and not v_asc then b.flespi_status end desc nulls last,
      case when v_sort = 'flespi_status' and v_asc then b.flespi_status end asc nulls last,
      case when v_sort = 'screen_status' and not v_asc then b.screen_status end desc nulls last,
      case when v_sort = 'screen_status' and v_asc then b.screen_status end asc nulls last,
      case when v_sort = 'repeat_count' and not v_asc then b.repeat_count end desc nulls last,
      case when v_sort = 'repeat_count' and v_asc then b.repeat_count end asc nulls last,
      case when v_sort = 'deleted_at' and not v_asc then b.deleted_at end desc nulls last,
      case when v_sort = 'deleted_at' and v_asc then b.deleted_at end asc nulls last,
      b.created_at desc, b.id desc
    limit v_limit offset v_offset
  )
  select o.id, o.total_count from ordered o;
end;
$$;

grant execute on function public.page_filtered_issues(jsonb, integer, integer, text, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
