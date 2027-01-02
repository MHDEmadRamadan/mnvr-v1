-- The visit lifecycle inside Issues, so that one screen records and follows a visit.
--
-- Source of truth: BUSINESS_RULES.md section 2. Normal visit: first save = Resolved, the technician edits for
-- 24 hours, then it closes by itself (BR-208, BR-240, BR-243). "Reported to Jordan": Monitoring for 30 days
-- (BR-225, BR-226, BR-228); an Admin confirms, closes, closes with a reason, or reopens (BR-220, BR-224, BR-232,
-- BR-237, BR-238, BR-245). Admin editing exceptions: BR-235, BR-242. Recycle Bin timers: BR-246.
--
-- Additive. Records saved before this migration keep visit_status null: their status was never recorded, so it is
-- not invented, and they stay editable exactly as before. issues.status / resolved_by / resolved_at are older
-- columns with other meanings (the app shows resolved_by as "Edited by"), so they are not reused.
--
-- Rollback: supabase/rollbacks/20270102110000_issue_lifecycle.rollback.sql
begin;

alter table public.issues
  add column visit_status text,
  add column visit_resolved_at timestamptz,
  add column edit_window_ends_at timestamptz,
  add column monitoring_ends_at timestamptz,
  add column closed_at timestamptz,
  add column closure_type text,
  add column closure_reason text,
  add column edit_exception_ends_at timestamptz,
  -- Not valid only skips the scan of existing rows, whose new columns are all empty. Every later write is checked.
  add constraint issues_visit_status_check check (
    case visit_status
      when 'monitoring' then jordan_reported and monitoring_ends_at is not null and closed_at is null
      when 'resolved' then visit_resolved_at is not null and closed_at is null and (jordan_reported or edit_window_ends_at is not null)
      when 'closed' then closed_at is not null and closure_type is not null
        and closure_type in ('auto_edit_window', 'auto_monitoring', 'manual', 'administrative')
        and (closure_type <> 'administrative' or btrim(coalesce(closure_reason, '')) <> '')
      else visit_status is null
    end
  ) not valid;

comment on column public.issues.visit_status is
  'monitoring, resolved or closed. Null: saved before statuses were recorded. Written only by the database.';

create index issues_edit_window_due on public.issues (edit_window_ends_at) where visit_status = 'resolved' and not jordan_reported;
create index issues_monitoring_due on public.issues (monitoring_ends_at) where visit_status = 'monitoring';

-- What happened to a visit, and who did it. Also holds the updates and Jordan Team responses (BR-217).
create table public.issue_events (
  id bigint generated always as identity primary key,
  issue_id uuid not null references public.issues (id) on delete cascade,
  event_kind text not null check (event_kind in ('first_save', 'confirm_resolution', 'manual_close', 'administrative_close',
    'reopen', 'auto_close_edit_window', 'auto_close_monitoring', 'grant_exception', 'update')),
  from_status text,
  to_status text,
  note text,
  actor_id uuid references public.profiles (id) on delete set null,
  occurred_at timestamptz not null default now()
);
create index issue_events_issue on public.issue_events (issue_id, occurred_at);
create index issue_events_actor on public.issue_events (actor_id);

alter table public.issue_events enable row level security;
revoke all on public.issue_events from public, anon, authenticated;
grant select on public.issue_events to authenticated;
-- Follows the record: whoever may read the issue may read its history.
create policy issue_events_select on public.issue_events for select to authenticated
  using (exists (select 1 from public.issues i where i.id = issue_events.issue_id));

-- May the record's own technician edit it now? Checks the time itself, so nobody gains the minute until the job runs.
create function public.issue_edit_open(i public.issues)
returns boolean language sql stable set search_path to '' as $$
  select i.visit_status is null
    or coalesce(i.visit_status = 'resolved' and not i.jordan_reported and i.edit_window_ends_at > now(), false)
    or coalesce(i.visit_status = 'monitoring' and i.monitoring_ends_at > now(), false)
    or coalesce(i.edit_exception_ends_at > now(), false);
$$;

-- First save. Only records a signed-in person saves get a status; imports and maintenance scripts do not.
create function public.tg_issue_lifecycle_start()
returns trigger language plpgsql set search_path to '' as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.jordan_reported then
    new.visit_status := 'monitoring';
    new.monitoring_ends_at := now() + interval '30 days';
  else
    new.visit_status := 'resolved';
    new.visit_resolved_at := now();
    new.edit_window_ends_at := now() + interval '24 hours';
  end if;
  return new;
end;
$$;

create function public.tg_issue_lifecycle_started()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  insert into public.issue_events (issue_id, event_kind, to_status, actor_id)
  values (new.id, 'first_save', new.visit_status, new.created_by);
  return new;
end;
$$;

-- Every later save. update_maintenance_record marks the record it is saving in app.saving_issue; other changes of the
-- row (repeat count, Recycle Bin, lifecycle steps) are not edits.
create function public.tg_issue_lifecycle_guard()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_kind text;
begin
  if old.visit_status is null then
    return new;
  end if;
  if new.jordan_reported is distinct from old.jordan_reported then
    raise exception 'VALIDATION:"Reported to Jordan" is fixed after the first save. Add a new issue for a new visit.' using errcode = 'P0001';
  end if;
  if current_setting('app.saving_issue', true) = old.id::text and auth.uid() is not null
     and not public.is_admin() and not public.issue_edit_open(old) then
    raise exception 'FORBIDDEN:The editing time for this visit has ended. An Admin can allow editing for 24 hours.' using errcode = 'P0001';
  end if;
  -- Timers keep running in the Recycle Bin: one that ran out returns the visit as Closed (BR-246).
  if old.deleted_at is not null and new.deleted_at is null then
    if old.visit_status = 'resolved' and not old.jordan_reported and old.edit_window_ends_at <= now() then
      new.visit_status := 'closed'; new.closed_at := old.edit_window_ends_at; new.closure_type := 'auto_edit_window';
      v_kind := 'auto_close_edit_window';
    elsif old.visit_status = 'monitoring' and old.monitoring_ends_at <= now() then
      new.visit_status := 'closed'; new.closed_at := old.monitoring_ends_at; new.closure_type := 'auto_monitoring';
      v_kind := 'auto_close_monitoring';
    end if;
    if v_kind is not null then
      insert into public.issue_events (issue_id, event_kind, from_status, to_status, occurred_at)
      values (old.id, v_kind, old.visit_status, 'closed', new.closed_at);
    end if;
  end if;
  return new;
end;
$$;

create trigger issue_lifecycle_start before insert on public.issues
  for each row execute function public.tg_issue_lifecycle_start();
create trigger issue_lifecycle_started after insert on public.issues
  for each row when (new.visit_status is not null) execute function public.tg_issue_lifecycle_started();
create trigger issue_lifecycle_guard before update on public.issues
  for each row execute function public.tg_issue_lifecycle_guard();

-- A lifecycle step is not an edit: "Edited by" and "Edited at" stay as they were.
create or replace function public.tg_issues_touch_edited_at()
returns trigger language plpgsql set search_path to 'public' as $$
declare
  v_system text[] := array['repeat_count', 'visit_status', 'visit_resolved_at', 'edit_window_ends_at', 'monitoring_ends_at',
    'closed_at', 'closure_type', 'closure_reason', 'edit_exception_ends_at'];
begin
  if old.deleted_at is distinct from new.deleted_at then
    return new;
  end if;
  if to_jsonb(new) is distinct from to_jsonb(old) and to_jsonb(new) - v_system = to_jsonb(old) - v_system then
    return new;
  end if;
  if auth.uid() is not null then
    new.resolved_by := auth.uid();
  end if;
  new.edited_at := now();
  return new;
end;
$$;

-- One entry point for every step after the first save.
create function public.issue_lifecycle_action(p_issue_id uuid, p_action text, p_note text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean := public.is_admin();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_kind text;
  i public.issues;
  n public.issues;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'AUTH:Authentication required' using errcode = 'P0001';
  end if;
  if not v_admin and p_action is distinct from 'add_update' then
    raise exception 'FORBIDDEN:Only an Admin can do this.' using errcode = 'P0001';
  end if;
  select * into i from public.issues where id = p_issue_id for update;
  if not found then
    raise exception 'NOT_FOUND:Maintenance record not found' using errcode = 'P0001';
  end if;
  if i.deleted_at is not null then
    raise exception 'FORBIDDEN:A record in the Recycle Bin cannot be changed.' using errcode = 'P0001';
  end if;
  if i.visit_status is null then
    raise exception 'VALIDATION:This record was saved before visit statuses existed, so it has none to change.' using errcode = 'P0001';
  end if;
  if length(v_note) > 4000 then
    raise exception 'VALIDATION:The text is too long. Use at most 4,000 characters.' using errcode = 'P0001';
  end if;
  n := i;

  if p_action in ('confirm_resolution', 'administrative_close') then
    if i.visit_status <> 'monitoring' then
      raise exception 'VALIDATION:Only a visit in Monitoring can be changed this way.' using errcode = 'P0001';
    elsif i.monitoring_ends_at <= now() then
      raise exception 'VALIDATION:The 30 days of Monitoring have ended, so the visit is closed.' using errcode = 'P0001';
    end if;
  end if;

  case p_action
    when 'confirm_resolution' then
      v_kind := 'confirm_resolution';
      n.visit_status := 'resolved'; n.visit_resolved_at := now();
    when 'administrative_close' then
      if v_note is null then
        raise exception 'VALIDATION:Write the reason for closing.' using errcode = 'P0001';
      end if;
      v_kind := 'administrative_close';
      n.visit_status := 'closed'; n.closed_at := now(); n.closure_type := 'administrative'; n.closure_reason := v_note;
    when 'close' then
      if not i.jordan_reported then
        raise exception 'VALIDATION:A normal visit closes by itself 24 hours after the first save.' using errcode = 'P0001';
      elsif i.visit_status <> 'resolved' then
        raise exception 'VALIDATION:Only a Resolved visit can be closed this way.' using errcode = 'P0001';
      end if;
      v_kind := 'manual_close';
      n.visit_status := 'closed'; n.closed_at := now(); n.closure_type := 'manual';
    when 'reopen' then
      if not i.jordan_reported then
        raise exception 'VALIDATION:A closed normal visit cannot be reopened. Add a new issue for a new visit.' using errcode = 'P0001';
      elsif i.visit_status <> 'closed' then
        raise exception 'VALIDATION:Only a Closed visit can be reopened.' using errcode = 'P0001';
      end if;
      v_kind := 'reopen';
      n.visit_status := 'monitoring'; n.monitoring_ends_at := now() + interval '30 days';
      n.visit_resolved_at := null; n.closed_at := null; n.closure_type := null; n.closure_reason := null;
    when 'grant_exception' then
      if i.visit_status not in ('resolved', 'closed') then
        raise exception 'VALIDATION:The technician can already edit a visit in Monitoring.' using errcode = 'P0001';
      elsif i.created_by is null then
        raise exception 'VALIDATION:This record has no technician who could edit it.' using errcode = 'P0001';
      end if;
      v_kind := 'grant_exception';
      n.edit_exception_ends_at := now() + interval '24 hours';
    when 'add_update' then
      if not i.jordan_reported then
        raise exception 'VALIDATION:Updates belong to visits reported to Jordan.' using errcode = 'P0001';
      elsif not v_admin and i.created_by is distinct from v_uid then
        raise exception 'FORBIDDEN:You can only add updates to your own visits.' using errcode = 'P0001';
      elsif not v_admin and not public.issue_edit_open(i) then
        raise exception 'FORBIDDEN:The editing time for this visit has ended. An Admin can allow editing for 24 hours.' using errcode = 'P0001';
      elsif v_note is null then
        raise exception 'VALIDATION:Write the update first.' using errcode = 'P0001';
      end if;
      v_kind := 'update';
    else
      raise exception 'VALIDATION:Unknown action' using errcode = 'P0001';
  end case;

  if v_kind <> 'update' then
    update public.issues set
      visit_status = n.visit_status, visit_resolved_at = n.visit_resolved_at, monitoring_ends_at = n.monitoring_ends_at,
      closed_at = n.closed_at, closure_type = n.closure_type, closure_reason = n.closure_reason,
      edit_exception_ends_at = n.edit_exception_ends_at
    where id = i.id;
  end if;
  insert into public.issue_events (issue_id, event_kind, from_status, to_status, note, actor_id)
  values (i.id, v_kind, i.visit_status, n.visit_status, v_note, v_uid);
  return jsonb_build_object('issue_id', i.id, 'visit_status', n.visit_status);
end;
$$;

-- Runs every minute. Records in the Recycle Bin wait until they are restored.
create function public.close_expired_issues()
returns integer language plpgsql security definer set search_path to '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select i.id, i.visit_status, case when i.visit_status = 'monitoring' then i.monitoring_ends_at else i.edit_window_ends_at end as ended
    from public.issues i
    where i.deleted_at is null
      and ((i.visit_status = 'resolved' and not i.jordan_reported and i.edit_window_ends_at <= now())
        or (i.visit_status = 'monitoring' and i.monitoring_ends_at <= now()))
    for update skip locked
  loop
    update public.issues set visit_status = 'closed', closed_at = r.ended,
      closure_type = case when r.visit_status = 'monitoring' then 'auto_monitoring' else 'auto_edit_window' end
    where id = r.id;
    insert into public.issue_events (issue_id, event_kind, from_status, to_status, occurred_at)
    values (r.id, case when r.visit_status = 'monitoring' then 'auto_close_monitoring' else 'auto_close_edit_window' end, r.visit_status, 'closed', r.ended);
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.issue_edit_open(public.issues), public.tg_issue_lifecycle_start(), public.tg_issue_lifecycle_started(),
  public.tg_issue_lifecycle_guard(), public.close_expired_issues(), public.issue_lifecycle_action(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.issue_lifecycle_action(uuid, text, text) to authenticated;

-- The list filter "Visit status". Only this line is added to the function that is already installed.
do $patch$
declare
  v_def text := pg_get_functiondef('public.page_filtered_issues(jsonb,integer,integer,text,boolean)'::regprocedure);
  v_anchor text := 'and public.text_filter_matches(i.jordan_reviewed_by, p_filters->''jordanReviewedBy'')';
begin
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'page_filtered_issues is not the expected version. Nothing was applied.';
  end if;
  execute replace(v_def, v_anchor, v_anchor || E'\n      and public.exact_text_filter_matches(coalesce(i.visit_status, ''notRecorded''), p_filters->''visitStatus'')');
end
$patch$;

select cron.schedule('close-expired-issues', '* * * * *', $cron$select public.close_expired_issues()$cron$);

commit;
notify pgrst, 'reload schema';
