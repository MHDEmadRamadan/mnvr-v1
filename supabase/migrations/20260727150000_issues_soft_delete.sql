-- Soft delete: deleted_at / deleted_by metadata, recycle bin RPCs, active-only list filters.

alter table public.issues
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles (id);

comment on column public.issues.deleted_at is 'When set, issue is in the recycle bin (soft deleted).';
comment on column public.issues.deleted_by is 'Admin who moved the issue to the recycle bin.';

create index if not exists issues_deleted_at_idx on public.issues (deleted_at) where deleted_at is not null;
create index if not exists issues_active_created_at_idx on public.issues (created_at desc) where deleted_at is null;

-- Skip edited_at / resolved_by updates for soft-delete metadata changes only.
create or replace function public.tg_issues_touch_edited_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if old.deleted_at is distinct from new.deleted_at then
    return new;
  end if;
  if auth.uid() is not null then
    new.resolved_by := auth.uid();
  end if;
  new.edited_at := now();
  return new;
end;
$$;

-- Repeat counts exclude soft-deleted issues.
create or replace function public.refresh_issue_repeat_count_for_pair(
  p_vehicle_id uuid,
  p_imei text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_imei text := nullif(btrim(coalesce(p_imei, '')), '');
  v_total integer;
begin
  if p_vehicle_id is null or v_imei is null then
    return;
  end if;

  select count(*)::integer
  into v_total
  from public.issues i
  join public.device d on d.id = i.device_id
  where i.deleted_at is null
    and nullif(btrim(d.imei), '') = v_imei
    and public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id) = p_vehicle_id;

  update public.issues i
  set repeat_count = greatest(coalesce(v_total, 0), 0)
  from public.device d
  where d.id = i.device_id
    and nullif(btrim(d.imei), '') = v_imei
    and public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id) = p_vehicle_id;
end;
$$;

create or replace function public.set_issue_repeat_count_after_soft_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vehicle_id uuid;
  v_imei text;
begin
  if old.deleted_at is not distinct from new.deleted_at then
    return new;
  end if;

  select k.vehicle_id, k.imei
  into v_vehicle_id, v_imei
  from public.issue_pair_keys_from_issue(old.device_id, old.created_at) k;

  if v_vehicle_id is null or v_imei is null then
    return new;
  end if;

  perform public.refresh_issue_repeat_count_for_pair(v_vehicle_id, v_imei);
  return new;
end;
$$;

drop trigger if exists trg_issues_repeat_count_soft_delete on public.issues;
create trigger trg_issues_repeat_count_soft_delete
  after update of deleted_at on public.issues
  for each row
  execute function public.set_issue_repeat_count_after_soft_delete();

-- Soft delete (move to recycle bin).
create or replace function public.delete_maintenance_records(p_issue_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_soft_deleted integer;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;
  if not public.is_admin() then
    raise exception 'FORBIDDEN:Admin role required' using errcode = 'P0001';
  end if;
  if p_issue_ids is null or cardinality(p_issue_ids) = 0 then
    return jsonb_build_object('soft_deleted_issues', 0);
  end if;

  update public.issues
  set deleted_at = now(), deleted_by = auth.uid()
  where id = any (p_issue_ids)
    and deleted_at is null;

  get diagnostics v_soft_deleted = row_count;
  return jsonb_build_object('soft_deleted_issues', v_soft_deleted);
end;
$$;

-- Restore from recycle bin.
create or replace function public.restore_maintenance_records(p_issue_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_restored integer;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;
  if not public.is_admin() then
    raise exception 'FORBIDDEN:Admin role required' using errcode = 'P0001';
  end if;
  if p_issue_ids is null or cardinality(p_issue_ids) = 0 then
    return jsonb_build_object('restored_issues', 0);
  end if;

  update public.issues
  set deleted_at = null, deleted_by = null
  where id = any (p_issue_ids)
    and deleted_at is not null;

  get diagnostics v_restored = row_count;
  return jsonb_build_object('restored_issues', v_restored);
end;
$$;

-- Permanent delete (recycle bin only).
create or replace function public.permanently_delete_maintenance_records(p_issue_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted_issues integer;
  v_deleted_devices integer := 0;
  v_deleted_vehicles integer := 0;
  r record;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;
  if not public.is_admin() then
    raise exception 'FORBIDDEN:Admin role required' using errcode = 'P0001';
  end if;
  if p_issue_ids is null or cardinality(p_issue_ids) = 0 then
    return jsonb_build_object('deleted_issues', 0, 'deleted_devices', 0, 'deleted_vehicles', 0);
  end if;

  if exists (
    select 1 from public.issues
    where id = any (p_issue_ids) and deleted_at is null
  ) then
    raise exception 'FORBIDDEN:Only recycle-bin issues can be permanently deleted' using errcode = 'P0001';
  end if;

  create temp table _maint_del_targets on commit drop as
    select distinct i.device_id, d.vehicle_id
    from public.issues i
    inner join public.device d on d.id = i.device_id
    where i.id = any (p_issue_ids);

  delete from public.issues where id = any (p_issue_ids) and deleted_at is not null;
  get diagnostics v_deleted_issues = row_count;

  for r in select device_id from _maint_del_targets loop
    if not exists (select 1 from public.issues where device_id = r.device_id) then
      delete from public.device where id = r.device_id;
      v_deleted_devices := v_deleted_devices + 1;
    end if;
  end loop;

  for r in select distinct vehicle_id from _maint_del_targets loop
    if not exists (select 1 from public.device where vehicle_id = r.vehicle_id) then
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
$$;

create or replace function public.issue_dashboard_kpis(p_filters jsonb default '{}'::jsonb)
returns table (
  total bigint,
  unique_issues bigint,
  issues_this_month bigint
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_month_start timestamptz := date_trunc('month', now());
  v_month_end timestamptz := date_trunc('month', now()) + interval '1 month';
begin
  return query
  select
    public.count_filtered_issues(p_filters) as total,
    (
      select count(*)::bigint
      from (
        select distinct lower(btrim(v.val)) as norm
        from public.issues i
        cross join lateral (
          values
            (i.motherboard_issue),
            (i.pmm_issue),
            (i.ssd_issue),
            (i.other_issue)
        ) as v(val)
        where i.deleted_at is null
          and nullif(btrim(v.val), '') is not null
      ) distinct_vals
    ) as unique_issues,
    (
      select count(*)::bigint
      from public.issues i
      where i.deleted_at is null
        and i.created_at >= v_month_start
        and i.created_at < v_month_end
    ) as issues_this_month;
end;
$$;
-- Allow sorting by repeat_count in page_filtered_issues (same filter semantics as prior migration).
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
  v_has_filters boolean;
begin
  v_has_filters :=
       nullif(trim(coalesce(p_filters->>'status', '')), '') is not null
    or public.jsonb_filter_present(p_filters->'issueType')
    or public.jsonb_filter_present(p_filters->'motherboardIssue')
    or public.jsonb_filter_present(p_filters->'pmmIssue')
    or public.jsonb_filter_present(p_filters->'ssdIssue')
    or public.jsonb_filter_present(p_filters->'otherIssue')
    or public.jsonb_filter_present(p_filters->'description')
    or public.jsonb_filter_present(p_filters->'deviceImei')
    or public.jsonb_filter_present(p_filters->'deviceTickets')
    or public.jsonb_filter_present(p_filters->'deviceDescription')
    or public.jsonb_filter_present(p_filters->'vehicleNumber')
    or public.jsonb_filter_present(p_filters->'vehicleDescription')
    or public.jsonb_filter_present(p_filters->'softwareVersion')
    or public.jsonb_filter_present(p_filters->'flespiStatus')
    or public.jsonb_filter_present(p_filters->'screenStatus')
    or public.jsonb_filter_present(p_filters->'dotmatrixStatus')
    or public.jsonb_filter_present(p_filters->'deviceStatusDescription')
    or public.jsonb_filter_present(p_filters->'sshStatus')
    or public.jsonb_filter_present(p_filters->'pmmSoftware')
    or public.jsonb_filter_present(p_filters->'motherboardType')
    or public.jsonb_filter_present(p_filters->'pmmType')
    or public.jsonb_filter_present(p_filters->'hardwareDescription')
    or public.jsonb_filter_present(p_filters->'ssdType')
    or public.jsonb_filter_present(p_filters->'summarySsd')
    or public.jsonb_filter_present(p_filters->'storageDescription')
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
    or nullif(trim(coalesce(p_filters->>'imeiChanged', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'simChanged', '')), '') is not null
    or public.jsonb_filter_present(p_filters->'replacementsDescription')
    or nullif(trim(coalesce(p_filters->>'createdBy', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'editedBy', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'createdFrom', '')), '') is not null
    or nullif(trim(coalesce(p_filters->>'createdTo', '')), '') is not null
    or v_search_pat is not null;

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
        not v_has_filters
        or (
          (nullif(trim(coalesce(p_filters->>'status', '')), '') is not null and i.status::text = p_filters->>'status')
          or (public.jsonb_filter_present(p_filters->'issueType') and public.text_filter_matches(i.issue_type, p_filters->'issueType'))
          or (public.jsonb_filter_present(p_filters->'motherboardIssue') and public.text_filter_matches(i.motherboard_issue, p_filters->'motherboardIssue'))
          or (public.jsonb_filter_present(p_filters->'pmmIssue') and public.text_filter_matches(i.pmm_issue, p_filters->'pmmIssue'))
          or (public.jsonb_filter_present(p_filters->'ssdIssue') and public.text_filter_matches(i.ssd_issue, p_filters->'ssdIssue'))
          or (public.jsonb_filter_present(p_filters->'otherIssue') and public.text_filter_matches(i.other_issue, p_filters->'otherIssue'))
          or (public.jsonb_filter_present(p_filters->'description') and public.text_filter_matches(i.description, p_filters->'description'))
          or (public.jsonb_filter_present(p_filters->'deviceImei') and public.text_filter_matches(d.imei, p_filters->'deviceImei'))
          or (public.jsonb_filter_present(p_filters->'deviceTickets') and public.text_filter_matches(d.tickets, p_filters->'deviceTickets'))
          or (public.jsonb_filter_present(p_filters->'deviceDescription') and public.text_filter_matches(d.description, p_filters->'deviceDescription'))
          or (public.jsonb_filter_present(p_filters->'vehicleNumber') and public.text_filter_matches(v.vehicle_number, p_filters->'vehicleNumber'))
          or (public.jsonb_filter_present(p_filters->'vehicleDescription') and public.text_filter_matches(v.description, p_filters->'vehicleDescription'))
          or (public.jsonb_filter_present(p_filters->'softwareVersion') and public.text_filter_matches(ds.software_version, p_filters->'softwareVersion'))
          or (public.jsonb_filter_present(p_filters->'flespiStatus') and public.text_filter_matches(ds.flespi_status, p_filters->'flespiStatus'))
          or (public.jsonb_filter_present(p_filters->'screenStatus') and public.text_filter_matches(ds.screen_status, p_filters->'screenStatus'))
          or (public.jsonb_filter_present(p_filters->'dotmatrixStatus') and public.text_filter_matches(ds.dotmatrix_status, p_filters->'dotmatrixStatus'))
          or (public.jsonb_filter_present(p_filters->'deviceStatusDescription') and public.text_filter_matches(ds.description, p_filters->'deviceStatusDescription'))
          or (public.jsonb_filter_present(p_filters->'sshStatus') and ds.ssh_status = (p_filters->>'sshStatus')::boolean)
          or (
            public.jsonb_filter_present(p_filters->'pmmSoftware') and (
              case
                when jsonb_typeof(p_filters->'pmmSoftware') = 'array' then exists (
                  select 1 from jsonb_array_elements_text(p_filters->'pmmSoftware') t(val)
                  where nullif(trim(t.val), '') is not null and (
                    case when trim(t.val) ~ '^[0-9]+(\.[0-9]+)?$' then ds.pmm_software = trim(t.val)::double precision
                    else cast(ds.pmm_software as text) ilike '%' || public.escape_ilike_pattern(trim(t.val)) || '%' end))
                when p_filters->>'pmmSoftware' ~ '^[0-9]+(\.[0-9]+)?$' then ds.pmm_software = (p_filters->>'pmmSoftware')::double precision
                else cast(ds.pmm_software as text) ilike '%' || public.escape_ilike_pattern(p_filters->>'pmmSoftware') || '%'
              end
            )
          )
          or (public.jsonb_filter_present(p_filters->'motherboardType') and public.text_filter_matches(h.motherboard_type, p_filters->'motherboardType'))
          or (public.jsonb_filter_present(p_filters->'pmmType') and public.text_filter_matches(h.pmm_type, p_filters->'pmmType'))
          or (public.jsonb_filter_present(p_filters->'hardwareDescription') and public.text_filter_matches(h.description, p_filters->'hardwareDescription'))
          or (public.jsonb_filter_present(p_filters->'ssdType') and public.text_filter_matches(s.ssd_type, p_filters->'ssdType'))
          or (public.jsonb_filter_present(p_filters->'summarySsd') and public.text_filter_matches(s.summary_ssd, p_filters->'summarySsd'))
          or (public.jsonb_filter_present(p_filters->'storageDescription') and public.text_filter_matches(s.description, p_filters->'storageDescription'))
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
          or (public.jsonb_filter_present(p_filters->'replacementsDescription') and public.text_filter_matches(r.description, p_filters->'replacementsDescription'))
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
            (nullif(trim(coalesce(p_filters->>'createdFrom', '')), '') is not null
              or nullif(trim(coalesce(p_filters->>'createdTo', '')), '') is not null)
            and (coalesce(p_filters->>'createdFrom', '') = '' or i.created_at >= (p_filters->>'createdFrom')::timestamptz)
            and (coalesce(p_filters->>'createdTo', '') = '' or i.created_at <= (p_filters->>'createdTo')::timestamptz)
          )
          or (
            v_search_pat is not null and (
              i.issue_type ilike v_search_pat
              or i.motherboard_issue ilike v_search_pat
              or i.pmm_issue ilike v_search_pat
              or i.ssd_issue ilike v_search_pat
              or i.other_issue ilike v_search_pat
              or coalesce(i.description,'') ilike v_search_pat
              or coalesce(d.imei,'') ilike v_search_pat
              or coalesce(d.tickets,'') ilike v_search_pat
              or coalesce(d.description,'') ilike v_search_pat
              or coalesce(v.vehicle_number,'') ilike v_search_pat
              or coalesce(v.description,'') ilike v_search_pat
              or coalesce(ds.software_version,'') ilike v_search_pat
              or coalesce(ds.flespi_status,'') ilike v_search_pat
              or coalesce(ds.screen_status,'') ilike v_search_pat
              or coalesce(ds.dotmatrix_status,'') ilike v_search_pat
              or cast(ds.pmm_software as text) ilike v_search_pat
              or coalesce(h.motherboard_type,'') ilike v_search_pat
              or coalesce(h.pmm_type,'') ilike v_search_pat
              or coalesce(s.ssd_type,'') ilike v_search_pat
            )
          )
        )
      )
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
$$;

grant execute on function public.page_filtered_issues(jsonb, integer, integer, text, boolean) to anon, authenticated;

revoke execute on function public.restore_maintenance_records(uuid[]) from anon, public;
revoke execute on function public.permanently_delete_maintenance_records(uuid[]) from anon, public;
grant execute on function public.restore_maintenance_records(uuid[]) to authenticated;
grant execute on function public.permanently_delete_maintenance_records(uuid[]) to authenticated;

notify pgrst, 'reload schema';
