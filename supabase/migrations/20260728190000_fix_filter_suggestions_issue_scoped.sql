-- Filter suggestions must come only from the currently filterable issues dataset.
-- Root cause: vehicle_number / imei were read from vehicles/device tables without
-- requiring an active (or recycle-bin) issue join, so orphan entities appeared.
--
-- New contract:
--   get_field_suggestion_values(p_field, p_filters)
--   - Distinct non-empty trimmed values from issues matching p_filters
--   - The suggestion field's own filter key is ignored so opening a dropdown
--     does not hide other values for that same field
--   - Soft-delete scope follows p_filters.recycleBinOnly (same as list RPC)

create or replace function public.get_field_suggestion_values(
  p_field text,
  p_filters jsonb default '{}'::jsonb
)
returns setof text
language plpgsql
stable
security invoker
set search_path = public
as $$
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
    left join public.vehicles v on v.id = d.vehicle_id
    left join lateral (
      select ds0.software_version, ds0.flespi_status, ds0.screen_status, ds0.dotmatrix_status
      from public.device_status ds0
      where ds0.device_id = d.id
      order by ds0.created_at desc nulls last
      limit 1
    ) ds on true
    left join lateral (
      select h0.motherboard_type, h0.pmm_type
      from public.hardware h0
      where h0.device_id = d.id
      order by h0.created_at desc nulls last
      limit 1
    ) h on true
    left join lateral (
      select s0.ssd_type
      from public.storage s0
      where s0.device_id = d.id
      order by s0.created_at desc nulls last
      limit 1
    ) s on true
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
$$;

-- Drop old single-arg overload so clients cannot hit the orphan-table implementation.
drop function if exists public.get_field_suggestion_values(text);

grant execute on function public.get_field_suggestion_values(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
