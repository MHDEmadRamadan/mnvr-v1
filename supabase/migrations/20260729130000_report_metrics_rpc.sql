-- Server-side report metrics aggregation.
-- Replaces fetching up to 50k rows for client-side JS computation.
-- Reuses the same filter logic as page_filtered_issues by calling it
-- with a large limit and no pagination, then aggregating from the
-- issues table joined to related tables.

create or replace function public.report_metrics(
  p_filters jsonb default '{}'::jsonb,
  p_top_n integer default 8
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_result jsonb;
begin
  with filtered_ids as (
    select pf.id
    from public.page_filtered_issues(
      p_filters := p_filters,
      p_limit := 50000,
      p_offset := 0,
      p_sort_key := 'created_at',
      p_sort_asc := false
    ) pf
  ),
  filtered_issues as (
    select i.id, i.issue_type, i.motherboard_issue, i.pmm_issue, i.ssd_issue, i.other_issue,
           i.created_at, i.device_id
    from public.issues i
    where i.id in (select fi.id from filtered_ids fi)
  ),
  total_count as (
    select count(*) as cnt from filtered_issues
  ),
  by_issue_type as (
    select coalesce(nullif(trim(issue_type), ''), '(empty)') as label, count(*) as cnt
    from filtered_issues
    group by 1 order by cnt desc limit p_top_n
  ),
  by_mb_type as (
    select coalesce(nullif(trim(h.motherboard_type), ''), '(empty)') as label, count(*) as cnt
    from filtered_issues fi
    left join lateral (select h0.motherboard_type from public.hardware h0 where h0.device_id = fi.device_id order by h0.created_at desc nulls last limit 1) h on true
    group by 1 order by cnt desc limit p_top_n
  ),
  by_pmm_type as (
    select coalesce(nullif(trim(h.pmm_type), ''), '(empty)') as label, count(*) as cnt
    from filtered_issues fi
    left join lateral (select h0.pmm_type from public.hardware h0 where h0.device_id = fi.device_id order by h0.created_at desc nulls last limit 1) h on true
    group by 1 order by cnt desc limit p_top_n
  ),
  by_ssd_type as (
    select coalesce(nullif(trim(s.ssd_type), ''), '(empty)') as label, count(*) as cnt
    from filtered_issues fi
    left join lateral (select s0.ssd_type from public.storage s0 where s0.device_id = fi.device_id order by s0.created_at desc nulls last limit 1) s on true
    group by 1 order by cnt desc limit p_top_n
  ),
  -- top failures: union of issue fields
  failure_entries as (
    select 'Motherboard issue: ' || trim(motherboard_issue) as label from filtered_issues where nullif(trim(motherboard_issue), '') is not null
    union all
    select 'PMM issue: ' || trim(pmm_issue) from filtered_issues where nullif(trim(pmm_issue), '') is not null
    union all
    select 'SSD issue: ' || trim(ssd_issue) from filtered_issues where nullif(trim(ssd_issue), '') is not null
    union all
    select 'Other issue: ' || trim(other_issue) from filtered_issues where nullif(trim(other_issue), '') is not null
    union all
    select 'Issue type: ' || trim(issue_type) from filtered_issues where nullif(trim(issue_type), '') is not null
  ),
  top_failures as (
    select label, count(*) as cnt from failure_entries group by 1 order by cnt desc limit p_top_n
  ),
  -- top replacements
  replacement_data as (
    select
      r.ssd, r.motherboard, r.sata_cable, r.imei_changed, r.sim_changed, r.device_changed
    from filtered_issues fi
    left join lateral (select r0.* from public.replacements r0 where r0.device_id = fi.device_id order by r0.created_at desc nulls last limit 1) r on true
  ),
  top_replacements as (
    select label, cnt from (
      select 'SSD replacement' as label, count(*) filter (where ssd is not null and ssd <> 'No') as cnt from replacement_data
      union all
      select 'Motherboard replacement', count(*) filter (where motherboard is not null and motherboard <> 'No') from replacement_data
      union all
      select 'SATA cable replacement', count(*) filter (where sata_cable is not null and sata_cable <> 'No') from replacement_data
      union all
      select 'IMEI changed', count(*) filter (where imei_changed is not null and trim(imei_changed::text) not in ('', 'No', 'false', 'null')) from replacement_data
      union all
      select 'SIM changed', count(*) filter (where sim_changed is not null and trim(sim_changed::text) not in ('', 'No', 'false', 'null')) from replacement_data
      union all
      select 'Device changed', count(*) filter (where device_changed = true) from replacement_data
    ) sub
    where cnt > 0
    order by cnt desc
  ),
  -- monthly trends (last 12 months)
  monthly as (
    select to_char(date_trunc('month', created_at), 'YYYY-MM') as month_key,
           to_char(date_trunc('month', created_at), 'Mon YYYY') as label,
           count(*) as cnt
    from filtered_issues
    group by 1, 2
    order by month_key desc
    limit 12
  ),
  monthly_sorted as (
    select label, cnt from monthly order by month_key asc
  )
  select jsonb_build_object(
    'totalIssues', (select cnt from total_count),
    'byIssueType', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', cnt)) from by_issue_type), '[]'::jsonb),
    'byMotherboardType', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', cnt)) from by_mb_type), '[]'::jsonb),
    'byPmmType', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', cnt)) from by_pmm_type), '[]'::jsonb),
    'bySsdType', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', cnt)) from by_ssd_type), '[]'::jsonb),
    'topFailures', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', cnt)) from top_failures), '[]'::jsonb),
    'topReplacements', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', cnt)) from top_replacements), '[]'::jsonb),
    'monthlyTrends', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', cnt)) from monthly_sorted), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

grant execute on function public.report_metrics(jsonb, integer) to authenticated;
