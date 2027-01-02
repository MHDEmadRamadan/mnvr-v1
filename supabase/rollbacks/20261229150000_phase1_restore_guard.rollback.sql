-- ROLLBACK for 20261229150000_phase1_restore_guard.sql
-- No record or reading changes. This only removes the protection, so afterwards a script can bring back the save
-- functions that overwrite readings. Run it only as the first step of undoing Phase 1 on purpose, and take a backup first.
-- To undo a faulty app version, roll back the application only and leave the database as it is.
begin;
drop event trigger if exists phase1_block_old_functions;
drop event trigger if exists phase1_block_link_removal;
drop function if exists public.phase1_block_old_functions();
drop function if exists public.phase1_block_link_removal();
commit;
