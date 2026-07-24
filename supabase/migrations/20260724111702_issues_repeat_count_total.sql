-- Repeat count = TOTAL issues for the same (vehicle_id, imei), shared by every issue in that pair.
-- Replaces sequential row_number backfill / insert-only counter.

comment on column public.issues.repeat_count is
  'Total number of issues for the same (vehicle_id, imei). All issues in a pair share the same value.';

-- Recompute and write the shared total for every issue in a (vehicle, imei) pair.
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
  where nullif(btrim(d.imei), '') = v_imei
    and public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id) = p_vehicle_id;

  update public.issues i
  set repeat_count = greatest(coalesce(v_total, 0), 0)
  from public.device d
  where d.id = i.device_id
    and nullif(btrim(d.imei), '') = v_imei
    and public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id) = p_vehicle_id;
end;
$$;

create or replace function public.issue_pair_keys_from_issue(
  p_device_id uuid,
  p_created_at timestamptz
)
returns table(vehicle_id uuid, imei text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_imei text;
  v_device_vehicle_id uuid;
  v_at timestamptz := coalesce(p_created_at, now());
begin
  select nullif(btrim(d.imei), ''), d.vehicle_id
  into v_imei, v_device_vehicle_id
  from public.device d
  where d.id = p_device_id;

  return query
  select
    public.issue_vehicle_id_at(p_device_id, v_at, v_device_vehicle_id),
    v_imei;
end;
$$;

-- AFTER INSERT: bump shared total for the pair (includes the new row).
create or replace function public.set_issue_repeat_count_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vehicle_id uuid;
  v_imei text;
begin
  select k.vehicle_id, k.imei
  into v_vehicle_id, v_imei
  from public.issue_pair_keys_from_issue(NEW.device_id, NEW.created_at) k;

  if v_vehicle_id is null or v_imei is null then
    update public.issues set repeat_count = 1 where id = NEW.id;
    return NEW;
  end if;

  perform public.refresh_issue_repeat_count_for_pair(v_vehicle_id, v_imei);
  return NEW;
end;
$$;

-- AFTER DELETE: recompute remaining siblings for the deleted issue's pair.
create or replace function public.set_issue_repeat_count_after_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vehicle_id uuid;
  v_imei text;
begin
  select k.vehicle_id, k.imei
  into v_vehicle_id, v_imei
  from public.issue_pair_keys_from_issue(OLD.device_id, OLD.created_at) k;

  if v_vehicle_id is null or v_imei is null then
    return OLD;
  end if;

  perform public.refresh_issue_repeat_count_for_pair(v_vehicle_id, v_imei);
  return OLD;
end;
$$;

drop trigger if exists trg_issues_set_repeat_count on public.issues;
drop trigger if exists trg_issues_repeat_count_ai on public.issues;
drop trigger if exists trg_issues_repeat_count_ad on public.issues;
drop function if exists public.set_issue_repeat_count();

create trigger trg_issues_repeat_count_ai
  after insert on public.issues
  for each row
  execute function public.set_issue_repeat_count_after_insert();

create trigger trg_issues_repeat_count_ad
  after delete on public.issues
  for each row
  execute function public.set_issue_repeat_count_after_delete();

-- Backfill: every issue in a pair gets the pair's TOTAL count.
with issue_ctx as (
  select
    i.id,
    nullif(btrim(d.imei), '') as imei,
    public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id) as vehicle_id
  from public.issues i
  join public.device d on d.id = i.device_id
),
totals as (
  select
    id,
    count(*) over (partition by vehicle_id, imei)::integer as total
  from issue_ctx
  where vehicle_id is not null
    and imei is not null
)
update public.issues i
set repeat_count = totals.total
from totals
where i.id = totals.id;

update public.issues
set repeat_count = 1
where repeat_count is null
   or repeat_count < 1;

grant execute on function public.refresh_issue_repeat_count_for_pair(uuid, text) to anon, authenticated;
grant execute on function public.issue_pair_keys_from_issue(uuid, timestamptz) to anon, authenticated;
