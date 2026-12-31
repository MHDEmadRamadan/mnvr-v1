-- device_profiles.source_visit_id points at the visit a device's current parts came from.
-- Every permanently deleted visit makes PostgreSQL look for profiles that still point at it. Without an index it
-- reads the whole table once per visit: 94 ms against 5 ms for 500 visits and 5,000 devices on a local copy.
create index if not exists device_profiles_source_visit on public.device_profiles (source_visit_id);
