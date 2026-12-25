-- Visit-centric maintenance database, stage VC-3b: Jordan Report updates (additive).
--
-- BR-217 / BR-228: while a Jordan Report is in Monitoring, the Technician may keep
-- adding updates and Jordan Team responses; the 24-hour windows do not apply.
-- After Resolved or Closed, only the Admin, or the technician under an active
-- Admin exception (BR-235, BR-242). Decision C: a technician only on their own
-- visit. Updates are append-only (VC-1); nothing here edits or removes one.
--
-- New client function (EXECUTE for authenticated only):
--   * add_jordan_report_update(p_visit_id, p_body)
--
-- Rollback: supabase/rollbacks/20261225120000_vc3b_jordan_report_updates.rollback.sql

begin;

create or replace function public.add_jordan_report_update(p_visit_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid;
  v_is_admin boolean;
  v          public.visits;
  v_ex       public.edit_exceptions;
  v_via      text;
  u          public.jordan_report_updates;
begin
  select o_uid, o_is_admin into v_uid, v_is_admin from public.vc_require_active_user();
  if p_body is null or btrim(p_body) = '' then
    raise exception 'VALIDATION:The update text is required' using errcode = 'P0001';
  end if;

  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'NOT_FOUND:Visit not found' using errcode = 'P0001';
  end if;
  if v.deleted_at is not null then
    raise exception 'FORBIDDEN:A visit in the recycle bin cannot be edited' using errcode = '42501';
  end if;
  if not v.is_jordan then
    raise exception 'VALIDATION:Updates belong to Jordan Reports' using errcode = 'P0001';
  end if;

  if v_is_admin then
    v_via := 'admin';
  elsif v.technician_id <> v_uid then
    raise exception 'FORBIDDEN:Only the visit''s own technician or an Admin can add updates' using errcode = '42501';
  elsif v.status = 'monitoring' then
    v_via := 'monitoring';
  else
    select * into v_ex from public.edit_exceptions e
    where e.visit_id = v.id and e.technician_id = v_uid and e.revoked_at is null and now() < e.expires_at
    order by e.expires_at desc limit 1
    for update;
    if not found then
      raise exception 'FORBIDDEN:The report is no longer in Monitoring. An Admin can grant a 24-hour exception.' using errcode = '42501';
    end if;
    v_via := 'exception';
    if v_ex.first_used_at is null then
      update public.edit_exceptions set first_used_at = now() where id = v_ex.id;
    end if;
  end if;

  insert into public.jordan_report_updates (visit_id, author_id, body)
  values (v.id, v_uid, btrim(p_body))
  returning * into u;
  return jsonb_build_object('update_id', u.id, 'visit_id', u.visit_id, 'created_at', u.created_at, 'added_via', v_via);
end $$;

revoke all on function public.add_jordan_report_update(uuid, text) from public, anon, service_role;
grant execute on function public.add_jordan_report_update(uuid, text) to authenticated;

commit;
