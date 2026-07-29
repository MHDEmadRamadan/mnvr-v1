-- Cross-field OR for all active non-date filters; date range ANDs as the only exception.
-- Within-field multi-values remain OR via text_filter_matches / exact_text_filter_matches.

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
              or cast(ds.pmm_software as text) ilike v_search_pat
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

-- Distinct suggestion values from live issue context (latest related rows, non-deleted issues).
create or replace function public.get_field_suggestion_values(p_field text)
returns setof text
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  case p_field
    when 'vehicle_number' then
      return query
        select distinct btrim(v.vehicle_number)
        from public.vehicles v
        where nullif(btrim(v.vehicle_number), '') is not null
        order by 1;
    when 'imei' then
      return query
        select distinct btrim(d.imei)
        from public.device d
        where nullif(btrim(d.imei), '') is not null
        order by 1;
    when 'device_tickets' then
      return query
        select distinct btrim(d.tickets)
        from public.issues i
        join public.device d on d.id = i.device_id
        where i.deleted_at is null and nullif(btrim(d.tickets), '') is not null
        order by 1;
    when 'issue_type' then
      return query
        select distinct btrim(i.issue_type)
        from public.issues i
        where i.deleted_at is null and nullif(btrim(i.issue_type), '') is not null
        order by 1;
    when 'motherboard_issue' then
      return query
        select distinct btrim(i.motherboard_issue)
        from public.issues i
        where i.deleted_at is null and nullif(btrim(i.motherboard_issue), '') is not null
        order by 1;
    when 'pmm_issue' then
      return query
        select distinct btrim(i.pmm_issue)
        from public.issues i
        where i.deleted_at is null and nullif(btrim(i.pmm_issue), '') is not null
        order by 1;
    when 'ssd_issue' then
      return query
        select distinct btrim(i.ssd_issue)
        from public.issues i
        where i.deleted_at is null and nullif(btrim(i.ssd_issue), '') is not null
        order by 1;
    when 'other_issue' then
      return query
        select distinct btrim(i.other_issue)
        from public.issues i
        where i.deleted_at is null and nullif(btrim(i.other_issue), '') is not null
        order by 1;
    when 'software_version' then
      return query
        select distinct btrim(ds.software_version)
        from public.issues i
        join public.device d on d.id = i.device_id
        join lateral (
          select ds0.software_version
          from public.device_status ds0
          where ds0.device_id = d.id
          order by ds0.created_at desc nulls last
          limit 1
        ) ds on true
        where i.deleted_at is null and nullif(btrim(ds.software_version), '') is not null
        order by 1;
    when 'flespi_status' then
      return query
        select distinct btrim(ds.flespi_status)
        from public.issues i
        join public.device d on d.id = i.device_id
        join lateral (
          select ds0.flespi_status
          from public.device_status ds0
          where ds0.device_id = d.id
          order by ds0.created_at desc nulls last
          limit 1
        ) ds on true
        where i.deleted_at is null and nullif(btrim(ds.flespi_status), '') is not null
        order by 1;
    when 'screen_status' then
      return query
        select distinct btrim(ds.screen_status)
        from public.issues i
        join public.device d on d.id = i.device_id
        join lateral (
          select ds0.screen_status
          from public.device_status ds0
          where ds0.device_id = d.id
          order by ds0.created_at desc nulls last
          limit 1
        ) ds on true
        where i.deleted_at is null and nullif(btrim(ds.screen_status), '') is not null
        order by 1;
    when 'dotmatrix_status' then
      return query
        select distinct btrim(ds.dotmatrix_status)
        from public.issues i
        join public.device d on d.id = i.device_id
        join lateral (
          select ds0.dotmatrix_status
          from public.device_status ds0
          where ds0.device_id = d.id
          order by ds0.created_at desc nulls last
          limit 1
        ) ds on true
        where i.deleted_at is null and nullif(btrim(ds.dotmatrix_status), '') is not null
        order by 1;
    when 'motherboard_type' then
      return query
        select distinct btrim(h.motherboard_type)
        from public.issues i
        join public.device d on d.id = i.device_id
        join lateral (
          select h0.motherboard_type
          from public.hardware h0
          where h0.device_id = d.id
          order by h0.created_at desc nulls last
          limit 1
        ) h on true
        where i.deleted_at is null and nullif(btrim(h.motherboard_type), '') is not null
        order by 1;
    when 'pmm_type' then
      return query
        select distinct btrim(h.pmm_type)
        from public.issues i
        join public.device d on d.id = i.device_id
        join lateral (
          select h0.pmm_type
          from public.hardware h0
          where h0.device_id = d.id
          order by h0.created_at desc nulls last
          limit 1
        ) h on true
        where i.deleted_at is null and nullif(btrim(h.pmm_type), '') is not null
        order by 1;
    when 'ssd_type' then
      return query
        select distinct btrim(s.ssd_type)
        from public.issues i
        join public.device d on d.id = i.device_id
        join lateral (
          select s0.ssd_type
          from public.storage s0
          where s0.device_id = d.id
          order by s0.created_at desc nulls last
          limit 1
        ) s on true
        where i.deleted_at is null and nullif(btrim(s.ssd_type), '') is not null
        order by 1;
    else
      return;
  end case;
end;
$$;

grant execute on function public.get_field_suggestion_values(text) to anon, authenticated;

notify pgrst, 'reload schema';
