-- Removes the VC-4 synthetic dataset (TEST-VC4- devices and vehicles and their
-- visits). LOCAL USE ONLY. Touches only rows marked is_test_data with TEST-VC4-
-- identifiers. The audit log keeps its entries (it is append-only by design).
-- Usage: psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f scripts/synthetic/vc4-remove-synthetic-dataset.sql

begin;

create temp table vc4_dev as
select id from public.mnvr_devices where imei like 'TEST-VC4-%' and is_test_data;

-- Same marker the 30-day purge uses: lets append-only child rows go with their visits.
select set_config('app.vc_purge', 'on', true);
delete from public.device_profiles where device_id in (select id from vc4_dev);
delete from public.visits where device_id in (select id from vc4_dev) and is_test_data;
delete from public.device_vehicle_assignments where device_id in (select id from vc4_dev);
delete from public.mnvr_devices where id in (select id from vc4_dev);
delete from public.fleet_vehicles f
where upper(f.vehicle_number) like 'TEST-VC4-%' and f.is_test_data
  and not exists (select 1 from public.visits v where v.vehicle_id = f.id);
select set_config('app.vc_purge', 'off', true);

select 'remaining VC-4 devices: ' || count(*) from public.mnvr_devices where imei like 'TEST-VC4-%';

commit;
