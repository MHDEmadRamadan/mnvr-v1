-- Reconciliation placeholder (added 2026-12-19).
--
-- The hosted database records migration version 20260801085639 ("jordan_report_note"),
-- but no file with this version existed in the repository. It was an earlier apply of
-- the same change that 20260801140000_jordan_report_note.sql makes:
--   1. adds the optional column public.issues.jordan_report_note;
--   2. redefines create_maintenance_record / update_maintenance_record to write it.
-- Both function bodies were replaced again by 20260801140000 and 20260813200137, so only
-- the idempotent column change is repeated here. The full original statements remain in
-- the hosted table supabase_migrations.schema_migrations (version 20260801085639).

ALTER TABLE public.issues
  ADD COLUMN IF NOT EXISTS jordan_report_note text;
