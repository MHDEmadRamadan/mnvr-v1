-- Phase 1, step 6: lists, filters, search, suggestions, repeat counts and the Recycle Bin
-- read each record's own readings and vehicle.
begin;

-- Same function as before; only the joins and the "Not recorded" choices changed.
-- Records whose readings are "Visit unknown" do not match a reading filter.
CREATE OR REPLACE FUNCTION public.page_filtered_issues(p_filters jsonb DEFAULT '{}'::jsonb, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort_key text DEFAULT 'created_at'::text, p_sort_asc boolean DEFAULT false)
 RETURNS TABLE(id uuid, total_count bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_search text := nullif(trim(coalesce(p_filters->>'globalSearch', '')), '');
  v_search_pat text := case when v_search is null then null else '%' || public.escape_ilike_pattern(v_search) || '%' end;
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100000));
  v_offset int := greatest(0, coalesce(p_offset, 0));
  v_sort text := coalesce(nullif(trim(p_sort_key), ''), 'created_at');
  v_asc boolean := coalesce(p_sort_asc, false);
  v_critical boolean := coalesce((p_filters->>'criticalOnly')::boolean, false);
  v_recycle_bin boolean := coalesce((p_filters->>'recycleBinOnly')::boolean, false);
begin
  return query
  with base as (
    select
      i.id, i.created_at, i.edited_at, i.issue_type, i.motherboard_issue, i.pmm_issue, i.ssd_issue, i.other_issue,
      i.description as issue_description, i.repeat_count, i.deleted_at, d.imei as device_imei, d.tickets as device_tickets, v.vehicle_number,
      ds.flespi_status, ds.screen_status
    from public.issues i
    left join public.device d on d.id = i.device_id
    left join public.vehicles v on v.id = coalesce(i.vehicle_id, d.vehicle_id)
    left join public.device_status ds on ds.issue_id = i.id
    left join public.hardware h on h.issue_id = i.id
    left join public.storage s on s.issue_id = i.id
    left join public.replacements r on r.issue_id = i.id
    left join public.profiles created_p on created_p.id = i.created_by
    left join public.profiles edited_p on edited_p.id = i.resolved_by
    where
      -- Field filters: absent → true (helpers); multi-value → OR within field; fields → AND
      public.exact_text_filter_matches(i.issue_type, p_filters->'issueType')
      and public.text_filter_matches(i.motherboard_issue, p_filters->'motherboardIssue')
      and public.text_filter_matches(i.pmm_issue, p_filters->'pmmIssue')
      and public.text_filter_matches(i.ssd_issue, p_filters->'ssdIssue')
      and public.text_filter_matches(i.other_issue, p_filters->'otherIssue')
      and public.exact_text_filter_matches(d.imei, p_filters->'deviceImei')
      and public.exact_text_filter_matches(d.tickets, p_filters->'deviceTickets')
      and public.exact_text_filter_matches(v.vehicle_number, p_filters->'vehicleNumber')
      and public.exact_text_filter_matches(ds.software_version, p_filters->'softwareVersion')
      and public.exact_text_filter_matches(ds.flespi_status, p_filters->'flespiStatus')
      and public.exact_text_filter_matches(ds.screen_status, p_filters->'screenStatus')
      and public.exact_text_filter_matches(ds.dotmatrix_status, p_filters->'dotmatrixStatus')
      and (coalesce(p_filters->>'sshStatus', '') = '' or ds.ssh_status::text = p_filters->>'sshStatus'
        or (p_filters->>'sshStatus' = 'notRecorded' and ds.ssh_status is null and (ds.id is not null or not exists (select 1 from public.device_status x where x.device_id = i.device_id and x.issue_id is null))))
      and public.exact_text_filter_matches(ds.pmm_software, p_filters->'pmmSoftware')
      and public.exact_text_filter_matches(h.motherboard_type, p_filters->'motherboardType')
      and public.exact_text_filter_matches(h.pmm_type, p_filters->'pmmType')
      and public.exact_text_filter_matches(s.ssd_type, p_filters->'ssdType')
      and (coalesce(p_filters->>'diskHealth', '') = '' or s.disk_health::text = p_filters->>'diskHealth'
        or (p_filters->>'diskHealth' = 'notRecorded' and s.disk_health is null and (s.id is not null or not exists (select 1 from public.storage x where x.device_id = i.device_id and x.issue_id is null))))
      and (p_filters->>'powerOnHoursMin' is null or p_filters->>'powerOnHoursMin' = '' or s.power_on_hours >= (p_filters->>'powerOnHoursMin')::integer)
      and (p_filters->>'powerOnHoursMax' is null or p_filters->>'powerOnHoursMax' = '' or s.power_on_hours <= (p_filters->>'powerOnHoursMax')::integer)
      and (p_filters->>'powerCyclesMin' is null or p_filters->>'powerCyclesMin' = '' or s.power_cycles >= (p_filters->>'powerCyclesMin')::integer)
      and (p_filters->>'powerCyclesMax' is null or p_filters->>'powerCyclesMax' = '' or s.power_cycles <= (p_filters->>'powerCyclesMax')::integer)
      and (p_filters->>'powerOffCountMin' is null or p_filters->>'powerOffCountMin' = '' or s.power_off >= (p_filters->>'powerOffCountMin')::integer)
      and (p_filters->>'powerOffCountMax' is null or p_filters->>'powerOffCountMax' = '' or s.power_off <= (p_filters->>'powerOffCountMax')::integer)
      and (p_filters->>'lifetimeMin' is null or p_filters->>'lifetimeMin' = '' or s.lifetime >= (p_filters->>'lifetimeMin')::integer)
      and (p_filters->>'lifetimeMax' is null or p_filters->>'lifetimeMax' = '' or s.lifetime <= (p_filters->>'lifetimeMax')::integer)
      and (coalesce(p_filters->>'ssd', '') = '' or r.ssd::text = p_filters->>'ssd')
      and (coalesce(p_filters->>'motherboard', '') = '' or r.motherboard::text = p_filters->>'motherboard')
      and (coalesce(p_filters->>'sataCable', '') = '' or r.sata_cable::text = p_filters->>'sataCable')
      and (p_filters->>'deviceChanged' is null or p_filters->>'deviceChanged' = '' or r.device_changed = (p_filters->>'deviceChanged')::boolean)
      and (p_filters->>'pmmReplaced' is null or p_filters->>'pmmReplaced' = '' or r.pmm_replaced = (p_filters->>'pmmReplaced')::boolean)
      and (p_filters->>'jordanReported' is null or p_filters->>'jordanReported' = '' or i.jordan_reported = (p_filters->>'jordanReported')::boolean)
      and public.text_filter_matches(i.jordan_reviewed_by, p_filters->'jordanReviewedBy')
      and (
        coalesce(p_filters->>'imeiChanged', '') = ''
        or ((r.id is not null or not exists (select 1 from public.replacements x where x.device_id = i.device_id and x.issue_id is null)) and
          case
            when lower(trim(p_filters->>'imeiChanged')) in ('false','no','no change') then lower(coalesce(r.imei_changed,'')) in ('false','no','no change','')
            when lower(trim(p_filters->>'imeiChanged')) in ('true','yes') then lower(coalesce(r.imei_changed,'')) not in ('false','no','no change','')
            else coalesce(r.imei_changed,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'imeiChanged') || '%'
          end
        )
      )
      and (
        coalesce(p_filters->>'simChanged', '') = ''
        or ((r.id is not null or not exists (select 1 from public.replacements x where x.device_id = i.device_id and x.issue_id is null)) and
          case
            when lower(trim(p_filters->>'simChanged')) in ('false','no','no change') then lower(coalesce(r.sim_changed,'')) in ('false','no','no change','')
            when lower(trim(p_filters->>'simChanged')) in ('true','yes') then lower(coalesce(r.sim_changed,'')) not in ('false','no','no change','')
            else coalesce(r.sim_changed,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'simChanged') || '%'
          end
        )
      )
      and (
        coalesce(p_filters->>'createdBy', '') = ''
        or coalesce(created_p.full_name,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'createdBy') || '%'
        or coalesce(created_p.email,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'createdBy') || '%'
      )
      and (
        coalesce(p_filters->>'editedBy', '') = ''
        or coalesce(edited_p.full_name,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'editedBy') || '%'
        or coalesce(edited_p.email,'') ilike '%' || public.escape_ilike_pattern(p_filters->>'editedBy') || '%'
      )
      -- Global search: independent AND group; OR across searchable columns only
      and (
        v_search_pat is null
        or (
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
      -- Date range: always restrictive AND
      and (coalesce(p_filters->>'createdFrom', '') = '' or i.created_at >= (p_filters->>'createdFrom')::timestamptz)
      and (coalesce(p_filters->>'createdTo', '') = '' or i.created_at <= (p_filters->>'createdTo')::timestamptz)
      and (
        not v_critical
        or i.issue_type ilike '%critical%'
        or i.issue_type ilike '%urgent%'
        or i.motherboard_issue ilike '%critical%'
        or i.motherboard_issue ilike '%fail%'
        or i.pmm_issue ilike '%critical%'
        or i.pmm_issue ilike '%fail%'
        or i.ssd_issue ilike '%critical%'
        or i.ssd_issue ilike '%fail%'
      )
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
$function$
;


CREATE OR REPLACE FUNCTION public.get_field_suggestion_values(p_field text, p_filters jsonb DEFAULT '{}'::jsonb)
 RETURNS SETOF text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_column text;
begin
  -- Strip this field's own filter so suggestions stay choosable while selected.
  case p_field
    when 'vehicle_number' then v_filters := v_filters - 'vehicleNumber';
    when 'imei' then v_filters := v_filters - 'deviceImei';
    when 'device_tickets' then v_filters := v_filters - 'deviceTickets';
    when 'issue_type' then v_filters := v_filters - 'issueType';
    when 'motherboard_issue' then v_filters := v_filters - 'motherboardIssue';
    when 'pmm_issue' then v_filters := v_filters - 'pmmIssue';
    when 'ssd_issue' then v_filters := v_filters - 'ssdIssue';
    when 'other_issue' then v_filters := v_filters - 'otherIssue';
    when 'software_version' then v_filters := v_filters - 'softwareVersion';
    when 'flespi_status' then v_filters := v_filters - 'flespiStatus';
    when 'screen_status' then v_filters := v_filters - 'screenStatus';
    when 'dotmatrix_status' then v_filters := v_filters - 'dotmatrixStatus';
    when 'motherboard_type' then v_filters := v_filters - 'motherboardType';
    when 'pmm_type' then v_filters := v_filters - 'pmmType';
    when 'ssd_type' then v_filters := v_filters - 'ssdType';
    else null;
  end case;

  case p_field
    when 'vehicle_number' then v_column := 'vehicle_number';
    when 'imei' then v_column := 'imei';
    when 'device_tickets' then v_column := 'tickets';
    when 'issue_type' then v_column := 'issue_type';
    when 'motherboard_issue' then v_column := 'motherboard_issue';
    when 'pmm_issue' then v_column := 'pmm_issue';
    when 'ssd_issue' then v_column := 'ssd_issue';
    when 'other_issue' then v_column := 'other_issue';
    when 'software_version' then v_column := 'software_version';
    when 'flespi_status' then v_column := 'flespi_status';
    when 'screen_status' then v_column := 'screen_status';
    when 'dotmatrix_status' then v_column := 'dotmatrix_status';
    when 'motherboard_type' then v_column := 'motherboard_type';
    when 'pmm_type' then v_column := 'pmm_type';
    when 'ssd_type' then v_column := 'ssd_type';
    else
      return;
  end case;

  return query
  with matched as (
    select pfi.id
    from public.page_filtered_issues(v_filters, 100000, 0, 'created_at', false) pfi
  ),
  enriched as (
    select
      i.id,
      i.issue_type,
      i.motherboard_issue,
      i.pmm_issue,
      i.ssd_issue,
      i.other_issue,
      d.imei,
      d.tickets,
      v.vehicle_number,
      ds.software_version,
      ds.flespi_status,
      ds.screen_status,
      ds.dotmatrix_status,
      h.motherboard_type,
      h.pmm_type,
      s.ssd_type
    from matched m
    join public.issues i on i.id = m.id
    left join public.device d on d.id = i.device_id
    left join public.vehicles v on v.id = coalesce(i.vehicle_id, d.vehicle_id)
    left join public.device_status ds on ds.issue_id = i.id
    left join public.hardware h on h.issue_id = i.id
    left join public.storage s on s.issue_id = i.id
  )
  select distinct btrim(val) as suggestion
  from enriched e
  cross join lateral (
    select case v_column
      when 'vehicle_number' then e.vehicle_number
      when 'imei' then e.imei
      when 'tickets' then e.tickets
      when 'issue_type' then e.issue_type
      when 'motherboard_issue' then e.motherboard_issue
      when 'pmm_issue' then e.pmm_issue
      when 'ssd_issue' then e.ssd_issue
      when 'other_issue' then e.other_issue
      when 'software_version' then e.software_version
      when 'flespi_status' then e.flespi_status
      when 'screen_status' then e.screen_status
      when 'dotmatrix_status' then e.dotmatrix_status
      when 'motherboard_type' then e.motherboard_type
      when 'pmm_type' then e.pmm_type
      when 'ssd_type' then e.ssd_type
      else null
    end as val
  ) x
  where nullif(btrim(x.val), '') is not null
  order by 1;
end;
$function$
;


-- Deleting a record permanently removes its own readings with it (foreign key).
-- A vehicle stays while any device or any record still uses it.
CREATE OR REPLACE FUNCTION public.purge_recycle_bin_issues(p_issue_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_deleted_issues integer := 0;
  v_deleted_devices integer := 0;
  v_deleted_vehicles integer := 0;
  r record;
begin
  if p_issue_ids is null or cardinality(p_issue_ids) = 0 then
    return jsonb_build_object('deleted_issues', 0, 'deleted_devices', 0, 'deleted_vehicles', 0);
  end if;

  drop table if exists _maint_del_targets;
  create temp table _maint_del_targets on commit drop as
    select distinct i.device_id, d.vehicle_id
    from public.issues i
    inner join public.device d on d.id = i.device_id
    where i.id = any (p_issue_ids)
      and i.deleted_at is not null;

  delete from public.issues
  where id = any (p_issue_ids)
    and deleted_at is not null;
  get diagnostics v_deleted_issues = row_count;

  for r in select device_id from _maint_del_targets loop
    if not exists (select 1 from public.issues where device_id = r.device_id) then
      delete from public.device where id = r.device_id;
      v_deleted_devices := v_deleted_devices + 1;
    end if;
  end loop;

  for r in select distinct vehicle_id from _maint_del_targets loop
    if not exists (select 1 from public.device where vehicle_id = r.vehicle_id)
       and not exists (select 1 from public.issues where vehicle_id = r.vehicle_id) then
      delete from public.vehicles where id = r.vehicle_id;
      v_deleted_vehicles := v_deleted_vehicles + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'deleted_issues', v_deleted_issues,
    'deleted_devices', v_deleted_devices,
    'deleted_vehicles', v_deleted_vehicles
  );
end;
$function$
;


-- Repeat counts: the vehicle stored on the record; write only when the number differs.
create or replace function public.refresh_issue_repeat_count_for_pair(p_vehicle_id uuid, p_imei text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_imei text := nullif(btrim(coalesce(p_imei, '')), '');
  v_total integer;
begin
  if p_vehicle_id is null or v_imei is null then
    return;
  end if;

  select count(*)::integer into v_total
  from public.issues i
  join public.device d on d.id = i.device_id
  where i.deleted_at is null
    and nullif(btrim(d.imei), '') = v_imei
    and coalesce(i.vehicle_id, public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id)) = p_vehicle_id;

  update public.issues i
  set repeat_count = v_total
  from public.device d
  where d.id = i.device_id
    and nullif(btrim(d.imei), '') = v_imei
    and coalesce(i.vehicle_id, public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id)) = p_vehicle_id
    and i.repeat_count is distinct from v_total;
end;
$$;

create or replace function public.phase1_refresh_repeat_count(p_device_id uuid, p_vehicle_id uuid, p_created_at timestamptz)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare
  v_vehicle_id uuid;
  v_imei text;
begin
  select coalesce(p_vehicle_id, k.vehicle_id), k.imei into v_vehicle_id, v_imei
  from public.issue_pair_keys_from_issue(p_device_id, p_created_at) k;
  if v_vehicle_id is null or v_imei is null then
    return false;
  end if;
  perform public.refresh_issue_repeat_count_for_pair(v_vehicle_id, v_imei);
  return true;
end;
$$;

create or replace function public.set_issue_repeat_count_after_insert()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.phase1_refresh_repeat_count(new.device_id, new.vehicle_id, new.created_at) then
    update public.issues set repeat_count = 1 where id = new.id and repeat_count is distinct from 1;
  end if;
  return new;
end;
$$;

create or replace function public.set_issue_repeat_count_after_delete()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  perform public.phase1_refresh_repeat_count(old.device_id, old.vehicle_id, old.created_at);
  return old;
end;
$$;

create or replace function public.set_issue_repeat_count_after_soft_delete()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if old.deleted_at is distinct from new.deleted_at then
    perform public.phase1_refresh_repeat_count(old.device_id, old.vehicle_id, old.created_at);
  end if;
  return new;
end;
$$;

-- An edit that moves a record to another vehicle or device changes two groups.
create or replace function public.set_issue_repeat_count_after_move()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.vehicle_id is distinct from old.vehicle_id or new.device_id is distinct from old.device_id then
    perform public.phase1_refresh_repeat_count(old.device_id, old.vehicle_id, old.created_at);
    perform public.phase1_refresh_repeat_count(new.device_id, new.vehicle_id, new.created_at);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_issues_repeat_count_move on public.issues;
create trigger trg_issues_repeat_count_move after update of vehicle_id, device_id on public.issues
  for each row execute function public.set_issue_repeat_count_after_move();

-- A recalculated repeat count is not an edit.
create or replace function public.tg_issues_touch_edited_at()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if old.deleted_at is distinct from new.deleted_at then
    return new;
  end if;
  if new.repeat_count is distinct from old.repeat_count
     and to_jsonb(new) - 'repeat_count' = to_jsonb(old) - 'repeat_count' then
    return new;
  end if;
  if auth.uid() is not null then
    new.resolved_by := auth.uid();
  end if;
  new.edited_at := now();
  return new;
end;
$$;

revoke all on function public.phase1_refresh_repeat_count(uuid, uuid, timestamptz), public.set_issue_repeat_count_after_move()
  from public, anon, authenticated;

commit;
notify pgrst, 'reload schema';
