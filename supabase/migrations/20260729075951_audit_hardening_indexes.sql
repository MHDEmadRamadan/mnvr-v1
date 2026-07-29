-- Audit hardening: revoke anon execute on internal trigger helpers, fix search_path,
-- add indexes for common page_filtered_issues lateral joins and deleted_by FK.

-- search_path hardening (Supabase security advisor) — bodies unchanged from 20260728140000 / 20260728180000
create or replace function public.exact_text_filter_matches(p_haystack text, p_filter jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case
    when p_filter is null or p_filter = 'null'::jsonb then true
    when jsonb_typeof(p_filter) = 'array' then
      case
        when jsonb_array_length(p_filter) = 0 then true
        else exists (
          select 1
          from jsonb_array_elements_text(p_filter) as t(val)
          where nullif(trim(t.val), '') is not null
            and lower(trim(coalesce(p_haystack, ''))) = lower(trim(t.val))
        )
      end
    when jsonb_typeof(p_filter) = 'string' then
      case
        when nullif(trim(p_filter #>> '{}'), '') is null then true
        else lower(trim(coalesce(p_haystack, ''))) = lower(trim(p_filter #>> '{}'))
      end
    else true
  end;
$$;

create or replace function public.jsonb_filter_present(p jsonb)
returns boolean
language sql
immutable
set search_path = public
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

grant execute on function public.exact_text_filter_matches(text, jsonb) to anon, authenticated;
grant execute on function public.jsonb_filter_present(jsonb) to anon, authenticated;

-- Internal trigger/helper functions should not be callable via anon REST RPC
revoke execute on function public.issue_pair_keys_from_issue(uuid, timestamptz) from anon, public;
revoke execute on function public.refresh_issue_repeat_count_for_pair(uuid, text) from anon, public;
revoke execute on function public.set_issue_repeat_count_after_delete() from anon, public;
revoke execute on function public.set_issue_repeat_count_after_insert() from anon, public;
revoke execute on function public.set_issue_repeat_count_after_soft_delete() from anon, public;

-- Performance: lateral join pattern in page_filtered_issues (latest row per device_id)
create index if not exists device_status_device_id_created_at_idx
  on public.device_status (device_id, created_at desc);

create index if not exists hardware_device_id_created_at_idx
  on public.hardware (device_id, created_at desc);

create index if not exists storage_device_id_created_at_idx
  on public.storage (device_id, created_at desc);

create index if not exists replacements_device_id_created_at_idx
  on public.replacements (device_id, created_at desc);

-- Performance: FK cover for soft-delete audit column
create index if not exists issues_deleted_by_idx on public.issues (deleted_by);

-- Performance: exact-match filters on identifiers
create index if not exists device_imei_btrim_lower_idx
  on public.device (lower(btrim(imei)))
  where nullif(btrim(imei), '') is not null;

create index if not exists vehicles_number_btrim_lower_idx
  on public.vehicles (lower(btrim(vehicle_number)))
  where nullif(btrim(vehicle_number), '') is not null;
