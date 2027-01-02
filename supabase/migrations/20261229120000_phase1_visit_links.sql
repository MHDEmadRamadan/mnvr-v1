-- Phase 1, steps 2 and 3: tie every reading and vehicle to its own maintenance record.
-- Additive only: five nullable columns. No existing value, date or count is changed.
-- Readings are linked only when the device has exactly one record. Where several records
-- share one set of readings, the readings stay unlinked and are shown as "Visit unknown".
begin;

lock table public.issues, public.device, public.device_status, public.hardware, public.storage, public.replacements in share row exclusive mode;

create temporary table _phase1_before on commit drop as
select
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.issues x) as issues,
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.device_status x) as device_status,
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.hardware x) as hardware,
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.storage x) as storage,
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) from public.replacements x) as replacements;

alter table public.issues        add column if not exists vehicle_id uuid references public.vehicles(id);
alter table public.device_status add column if not exists issue_id uuid references public.issues(id) on delete cascade;
alter table public.hardware      add column if not exists issue_id uuid references public.issues(id) on delete cascade;
alter table public.storage       add column if not exists issue_id uuid references public.issues(id) on delete cascade;
alter table public.replacements  add column if not exists issue_id uuid references public.issues(id) on delete cascade;

create index if not exists issues_vehicle_id_idx on public.issues (vehicle_id);
-- at most one row of each kind per record
create unique index if not exists device_status_issue_id_key on public.device_status (issue_id);
create unique index if not exists hardware_issue_id_key      on public.hardware (issue_id);
create unique index if not exists storage_issue_id_key       on public.storage (issue_id);
create unique index if not exists replacements_issue_id_key  on public.replacements (issue_id);

comment on column public.issues.vehicle_id        is 'Vehicle the device was on at this visit.';
comment on column public.device_status.issue_id   is 'Record these readings belong to. NULL: taken before Phase 1, visit unknown.';
comment on column public.hardware.issue_id        is 'Record these readings belong to. NULL: taken before Phase 1, visit unknown.';
comment on column public.storage.issue_id         is 'Record these readings belong to. NULL: taken before Phase 1, visit unknown.';
comment on column public.replacements.issue_id    is 'Record these replacements belong to. NULL: entered before Phase 1, visit unknown.';

-- Filling the links is not an edit: keep "Edited at" and "Edited by" as they are.
alter table public.issues disable trigger trg_issues_touch_edited_at;

update public.issues i
set vehicle_id = public.issue_vehicle_id_at(i.device_id, i.created_at, d.vehicle_id)
from public.device d
where d.id = i.device_id and i.vehicle_id is null;

alter table public.issues enable trigger trg_issues_touch_edited_at;

do $$
declare
  t text;
begin
  foreach t in array array['device_status', 'hardware', 'storage', 'replacements'] loop
    execute format($q$
      update public.%1$I r
      set issue_id = one.issue_id
      from (
        select i.device_id, (array_agg(i.id))[1] as issue_id
        from public.issues i
        where i.device_id is not null
        group by i.device_id
        having count(*) = 1
      ) one
      where r.issue_id is null
        and not exists (select 1 from public.%1$I y where y.issue_id = one.issue_id)
        and r.id = (
          select x.id from public.%1$I x
          where x.device_id = one.device_id
          order by x.created_at desc nulls last, x.id
          limit 1
        )
    $q$, t);
  end loop;
end
$$;

-- Stop and undo everything if any earlier value differs.
do $$
declare
  b record;
begin
  select * into b from _phase1_before;
  if b.issues is distinct from (select md5(coalesce(string_agg((to_jsonb(x) - 'vehicle_id')::text, '|' order by x.id), '')) from public.issues x)
     or b.device_status is distinct from (select md5(coalesce(string_agg((to_jsonb(x) - 'issue_id')::text, '|' order by x.id), '')) from public.device_status x)
     or b.hardware is distinct from (select md5(coalesce(string_agg((to_jsonb(x) - 'issue_id')::text, '|' order by x.id), '')) from public.hardware x)
     or b.storage is distinct from (select md5(coalesce(string_agg((to_jsonb(x) - 'issue_id')::text, '|' order by x.id), '')) from public.storage x)
     or b.replacements is distinct from (select md5(coalesce(string_agg((to_jsonb(x) - 'issue_id')::text, '|' order by x.id), '')) from public.replacements x)
  then
    raise exception 'Phase 1 links changed an existing value; nothing was applied';
  end if;
end
$$;

commit;
notify pgrst, 'reload schema';
