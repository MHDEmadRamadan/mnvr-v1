-- Drop the Reports-only aggregation RPC. Application code no longer calls it.
-- Historical create lives in 20260729130000_report_metrics_rpc.sql.

begin;
drop function if exists public.report_metrics(jsonb, integer);
commit;
notify pgrst, 'reload schema';
