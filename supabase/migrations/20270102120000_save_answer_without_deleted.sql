-- Saving a record returned every record of the device, also the ones in the Recycle Bin, which only Admins may see.
-- Both save functions now leave those out of their answer.
--
-- Each function is changed in place, and only if it is the expected version. No record is changed.
-- Rollback: supabase/rollbacks/20270102120000_save_answer_without_deleted.rollback.sql
begin;

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.create_maintenance_record(jsonb)', 'from public.issues i where i.device_id = v_device_id' || E'\n',
      'from public.issues i where i.device_id = v_device_id and i.deleted_at is null' || E'\n'),
    ('public.update_maintenance_record(jsonb)', 'from public.issues i where i.device_id = v_target.id' || E'\n',
      'from public.issues i where i.device_id = v_target.id and i.deleted_at is null' || E'\n')
  ) as t (fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text) <> 1 then
      raise exception '% is not the expected version. Nothing was applied.', r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end
$patch$;

commit;
notify pgrst, 'reload schema';
