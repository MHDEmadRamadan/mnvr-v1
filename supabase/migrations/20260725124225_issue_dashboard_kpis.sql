-- Dashboard KPIs: filtered total + global unique issue values + issues created this month.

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
        where nullif(btrim(v.val), '') is not null
      ) distinct_vals
    ) as unique_issues,
    (
      select count(*)::bigint
      from public.issues i
      where i.created_at >= v_month_start
        and i.created_at < v_month_end
    ) as issues_this_month;
end;
$$;

comment on function public.issue_dashboard_kpis(jsonb) is
  'Dashboard stats: filtered total issue rows; distinct motherboard/pmm/ssd/other values; issues created in the current calendar month.';

grant execute on function public.issue_dashboard_kpis(jsonb) to anon, authenticated;
