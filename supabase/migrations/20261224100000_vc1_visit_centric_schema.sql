-- Visit-centric maintenance database, stage VC-1: schema only (additive).
--
-- Source of truth: discovery-notes.md (BR-1..BR-246), MAINTENANCE_FIELD_MAPPING.md,
-- IMPLEMENTATION_ASSESSMENT.md section 4 and decisions K-1..K-8 (2026-12-19).
--
-- What this migration does:
--   * creates NEW tables only; the legacy tables (issues, device, vehicles,
--     device_status, hardware, storage, replacements, device_vehicle_history)
--     are not touched and keep serving the current app;
--   * seeds managed lists only with values written in the approved rules;
--   * enforces in the database the rules that are already decided
--     (one snapshot per visit, NULL = Not Recorded, SSD/Partition slots,
--     New/Used exceptions, closure reason, fixed timers, immutable Jordan flag);
--   * leaves every field whose Mandatory/Optional status is still NOT DECIDED
--     (FM-1..FM-26) nullable. Save validation comes with the write RPCs (VC-2)
--     after those decisions;
--   * grants no INSERT/UPDATE/DELETE to client roles: all writes will go through
--     security-definer RPCs in VC-2. Reads: active users (RLS), as for the
--     legacy tables.
--
-- Rollback: supabase/rollbacks/20261224100000_vc1_visit_centric_schema.rollback.sql

begin;

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function public.tg_vc_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'FORBIDDEN:% is append-only', tg_table_name using errcode = '42501';
end;
$$;
revoke all on function public.tg_vc_append_only() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Managed lists (extendable by Admin later; seeds only from approved rules)
-- ---------------------------------------------------------------------------
create table public.vehicle_types (            -- BR-69
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create unique index vehicle_types_name_key on public.vehicle_types (lower(btrim(name)));

create table public.customers (                -- BR-70, BR-71, BR-72
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create unique index customers_name_key on public.customers (lower(btrim(name)));

create table public.visit_locations (          -- BR-73 ("Other" = free text on the visit)
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create unique index visit_locations_name_key on public.visit_locations (lower(btrim(name)));

create table public.components (               -- BR-148 (as amended), BR-171, BR-172, BR-190
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]+$'),
  name text not null,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table public.device_condition_types (   -- general device problem: BR-156, BR-170, BR-176, BR-129
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create unique index device_condition_types_name_key on public.device_condition_types (lower(btrim(name)));

create table public.action_types (             -- BR-102, BR-103, BR-110
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]+$'),
  name text not null,
  is_corrective boolean not null default true,  -- BR-104 exclusivity input
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

insert into public.vehicle_types (name, sort_order) values ('Taxi', 1), ('Bus', 2);
insert into public.customers (name, sort_order) values
  ('DTC Taxi', 1), ('Kabi Taxi', 2), ('Sharjah Taxi', 3), ('Union Taxi', 4), ('City Taxi', 5);
insert into public.visit_locations (name, sort_order) values ('Company Premises', 1);
insert into public.components (code, name, sort_order) values
  ('motherboard', 'Motherboard', 1), ('pmm', 'PMM', 2), ('ssd_storage', 'SSD / Storage', 3),
  ('sim_modem', 'SIM / Modem', 4), ('antenna', 'Antenna', 5), ('other', 'Other', 6);
insert into public.device_condition_types (name, sort_order) values
  ('Low Voltage', 1), ('Overheat', 2), ('Wrong Connection', 3), ('Fully Disconnected', 4),
  ('Temporary Disconnected', 5), ('Recording', 6), ('Streaming', 7), ('Signal Issue', 8),
  ('Port Issue', 9), ('Wiring drop in voltage', 10), ('No Issue', 11);
insert into public.action_types (code, name, is_corrective, sort_order) values
  ('component_repaired', 'Component repaired', true, 1),
  ('component_replaced', 'Component replaced', true, 2),
  ('entire_mnvr_replaced', 'Entire MNVR replaced', true, 3),
  ('pmm_firmware_updated', 'PMM firmware updated', true, 4),
  ('platform_conversion', 'Platform conversion (swapping)', true, 5),
  ('thermal_pad_added', 'Thermal pad added', true, 6),
  ('heat_sink_added', 'Heat sink added', true, 7),
  ('wiring_repaired', 'Wiring repaired', true, 8),
  ('ssd_formatted_reused', 'SSD formatted and reused', true, 9),
  ('troubleshooting_performed', 'Troubleshooting performed', false, 10),
  ('no_corrective_action', 'No corrective action', false, 11),
  ('connector_reseated', 'Connector reconnected / reseated', true, 12),
  ('configuration_updated', 'Configuration updated', true, 13),
  ('software_reinstalled', 'Software reinstalled / restored', true, 14),
  ('antenna_replaced', 'Antenna replaced', true, 15),
  ('other', 'Other', true, 16);                  -- BR-103 "Other → free text"

-- ---------------------------------------------------------------------------
-- Identity: vehicles and MNVR devices (permanent identity only)
-- ---------------------------------------------------------------------------
create table public.fleet_vehicles (
  id uuid primary key default gen_random_uuid(),
  vehicle_number text not null check (btrim(vehicle_number) <> ''),
  vehicle_type_id uuid references public.vehicle_types (id),      -- BR-144: type belongs to the vehicle
  is_test_data boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id)
);
create unique index fleet_vehicles_number_key on public.fleet_vehicles (upper(btrim(vehicle_number)));

create table public.mnvr_devices (
  id uuid primary key default gen_random_uuid(),
  imei text not null check (btrim(imei) <> ''),                    -- BR-117
  is_test_data boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id)
);
create unique index mnvr_devices_imei_key on public.mnvr_devices (lower(btrim(imei)));  -- decision F: no duplicates

create table public.device_vehicle_assignments (                   -- K-5: changed only by an explicit operation
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.mnvr_devices (id),
  vehicle_id uuid not null references public.fleet_vehicles (id),
  assigned_at timestamptz not null default now(),
  assigned_by uuid references public.profiles (id),
  unassigned_at timestamptz,
  check (unassigned_at is null or unassigned_at >= assigned_at)
);
create unique index device_vehicle_assignments_one_open
  on public.device_vehicle_assignments (device_id) where unassigned_at is null;
create index device_vehicle_assignments_vehicle on public.device_vehicle_assignments (vehicle_id);

-- ---------------------------------------------------------------------------
-- Visits (one row per maintenance visit; decision A)
-- ---------------------------------------------------------------------------
create table public.visits (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.mnvr_devices (id),
  -- as at the visit (decision A/E; K-5)
  vehicle_id uuid references public.fleet_vehicles (id),           -- FM-1 not decided
  customer_id uuid references public.customers (id),               -- FM-3 not decided
  visit_kind text check (visit_kind in ('on_site', 'rma')),        -- BR-74; FM-4 not decided
  location_id uuid references public.visit_locations (id),         -- BR-73 optional
  location_other text,                                             -- BR-73 "Other"
  rma_removed_from_vehicle text,                                   -- BR-44, RMA only, optional
  technician_id uuid not null references public.profiles (id),     -- BR-40, BR-41
  imr_number text,                                                 -- BR-177 optional, one per visit (BR-182)
  device_condition_id uuid references public.device_condition_types (id),  -- one per visit; FM-10
  general_note text,                                               -- N-1, FM-24
  pending_actions text,                                            -- N-2, notes, not a status (BR-136, BR-236)
  -- lifecycle (section 0o; BR-208, BR-225, BR-226, BR-240..BR-246)
  is_jordan boolean not null,                                      -- BR-241: fixed after first Save
  status text not null check (status in ('monitoring', 'resolved', 'closed')),
  first_saved_at timestamptz not null default now(),               -- BR-135 official timestamp
  edit_window_ends_at timestamptz,                                 -- Normal: first Save + 24 h (BR-240)
  monitoring_started_at timestamptz,                               -- Jordan (BR-225, BR-232)
  monitoring_ends_at timestamptz,                                  -- + 30 days (BR-226)
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id),                -- Jordan: Admin who confirmed (BR-187, BR-219)
  closed_at timestamptz,
  closed_by uuid references public.profiles (id),
  closure_type text check (closure_type in ('auto_edit_window', 'manual', 'auto_monitoring', 'administrative')),
  closure_reason text,                                             -- BR-245
  -- recycle bin (BR-94, BR-246)
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id),
  is_test_data boolean not null default false,
  updated_at timestamptz not null default now(),

  constraint visits_monitoring_only_jordan check (is_jordan or status <> 'monitoring'),
  constraint visits_normal_window check (
    is_jordan
    or (edit_window_ends_at is not null and edit_window_ends_at = first_saved_at + interval '24 hours')),
  constraint visits_jordan_no_window check (not is_jordan or edit_window_ends_at is null),
  constraint visits_jordan_monitoring check (
    not is_jordan
    or (monitoring_started_at is not null and monitoring_ends_at = monitoring_started_at + interval '30 days')),
  constraint visits_normal_no_monitoring check (is_jordan or (monitoring_started_at is null and monitoring_ends_at is null)),
  constraint visits_closed_fields check ((status = 'closed') = (closed_at is not null and closure_type is not null)),
  constraint visits_closure_reason check (
    closure_type is distinct from 'administrative'
    or (closure_reason is not null and btrim(closure_reason) <> '')),                     -- BR-245
  constraint visits_closure_type_by_kind check (
    closure_type is null
    or (closure_type = 'auto_edit_window' and not is_jordan)
    or (closure_type in ('manual', 'auto_monitoring', 'administrative') and is_jordan)),
  constraint visits_admin_close_needs_actor check (closure_type is distinct from 'administrative' or closed_by is not null),
  constraint visits_jordan_resolved_by check (not is_jordan or resolved_at is null or resolved_by is not null),
  constraint visits_deleted_pair check ((deleted_at is null) = (deleted_by is null))
);
create index visits_device_latest on public.visits (device_id, first_saved_at desc) where deleted_at is null;
create index visits_vehicle on public.visits (vehicle_id);
create index visits_technician on public.visits (technician_id);
create index visits_status on public.visits (status) where deleted_at is null;
create index visits_open_deadlines on public.visits (edit_window_ends_at, monitoring_ends_at) where status <> 'closed';

-- Fixed after the first Save: Jordan flag (BR-241, K-8), technician (BR-40),
-- first Save and the 24-hour window (BR-240), device identity of the visit.
create or replace function public.tg_visits_immutable_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_jordan is distinct from old.is_jordan then
    raise exception 'FORBIDDEN:Jordan Team informed cannot change after the first Save' using errcode = '42501';
  end if;
  if new.technician_id is distinct from old.technician_id
     or new.first_saved_at is distinct from old.first_saved_at
     or new.edit_window_ends_at is distinct from old.edit_window_ends_at
     or new.device_id is distinct from old.device_id then
    raise exception 'FORBIDDEN:technician, device, first Save and edit window are fixed' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.tg_visits_immutable_fields() from public, anon, authenticated, service_role;
create trigger visits_immutable_fields before update on public.visits
  for each row execute function public.tg_visits_immutable_fields();

-- ---------------------------------------------------------------------------
-- Per-visit readings (decision A/D; BR-3; NULL = "Not Recorded", BR-55, BR-58)
-- ---------------------------------------------------------------------------
create table public.visit_snapshots (
  visit_id uuid primary key references public.visits (id) on delete cascade,
  platform text check (platform in ('V1', 'V2', 'V3')),             -- BR-51; FM-7
  v3_storage_config text check (v3_storage_config in ('emmc_ssd', 'ssd128_msata', 'emmc_msata')),  -- BR-51
  software_version text,                                            -- BR-151; FM-8
  motherboard_model text,                                           -- BR-60; FM-14
  motherboard_serial text,                                          -- BR-60, BR-111
  pmm_hw_revision text,                                             -- REQ-P2; FM-15
  pmm_serial text,                                                  -- BR-111
  sim_number text,                                                  -- BR-116
  screen_status text,                                               -- arrival observations, FM-11 (BR-67, BR-126..BR-128)
  dotmatrix_status text,
  flespi_status text,
  ssh_status text,
  created_at timestamptz not null default now(),
  check (v3_storage_config is null or platform = 'V3')
);

create table public.visit_storage_readings (                        -- BR-53, BR-143, BR-54..BR-58
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits (id) on delete cascade,
  drive_role text not null check (drive_role in ('os', 'recording')),
  drive_type text check (drive_type in ('ssd', 'emmc', 'msata')),
  model text,                                                       -- FM-16
  serial_number text,                                               -- BR-112, BR-118
  firmware text,                                                    -- BR-56
  bootable text,
  partition_size text,
  waf text,
  disk_health text,                                                 -- SMART (BR-54); NULL = Not Recorded
  power_on_hours numeric check (power_on_hours >= 0),
  power_cycles numeric check (power_cycles >= 0),
  power_loss numeric check (power_loss >= 0),
  lifetime_remaining text,
  smart_summary text,
  unique (visit_id, drive_role)
);

-- ---------------------------------------------------------------------------
-- Device Profile: latest known information (decision B). Kept in step only by
-- the VC-2 RPCs, and only from the device's latest visit.
-- ---------------------------------------------------------------------------
create table public.device_profiles (
  device_id uuid primary key references public.mnvr_devices (id),
  source_visit_id uuid references public.visits (id),
  platform text check (platform in ('V1', 'V2', 'V3')),
  v3_storage_config text check (v3_storage_config in ('emmc_ssd', 'ssd128_msata', 'emmc_msata')),
  software_version text,
  motherboard_model text,
  motherboard_serial text,
  pmm_hw_revision text,
  pmm_serial text,
  pmm_firmware text,
  sim_number text,
  os_drive_type text check (os_drive_type in ('ssd', 'emmc', 'msata')),
  os_drive_model text,
  os_drive_serial text,
  recording_drive_type text check (recording_drive_type in ('ssd', 'emmc', 'msata')),
  recording_drive_model text,
  recording_drive_serial text,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Components and Issues (BR-146, BR-148, BR-154, BR-164, BR-173..BR-175)
-- ---------------------------------------------------------------------------
create table public.visit_component_issues (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits (id) on delete cascade,
  component_id uuid not null references public.components (id),
  issue_slot text not null default 'general' check (issue_slot in ('general', 'ssd', 'partition')),
  issue text,                                                       -- optional per entry (FM-12 decided)
  other_component_text text,                                        -- component "Other"
  ssd_error_detail text,                                            -- C-3 structured detail (FM-13)
  affected_partition text,                                          -- C-4 (BR-125), e.g. sda6
  partition_condition text,                                         -- C-4, e.g. Full
  previous_issue_id uuid references public.visit_component_issues (id),  -- BR-164 reference only
  created_at timestamptz not null default now(),
  unique (visit_id, component_id, issue_slot),                      -- BR-154, BR-175
  check (previous_issue_id is distinct from id),
  check (issue_slot = 'partition' or (affected_partition is null and partition_condition is null)),
  check (issue_slot = 'ssd' or ssd_error_detail is null)
);
create index visit_component_issues_visit on public.visit_component_issues (visit_id);
create index visit_component_issues_previous on public.visit_component_issues (previous_issue_id);

-- ssd / partition slots only under SSD / Storage; general slot for every other component (BR-175, BR-184)
create or replace function public.tg_vc_issue_slot()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_code text;
begin
  select c.code into v_code from public.components c where c.id = new.component_id;
  if v_code = 'ssd_storage' and new.issue_slot = 'general' then
    raise exception 'VALIDATION:SSD / Storage issues use the SSD or Partition slot' using errcode = 'P0001';
  end if;
  if v_code is distinct from 'ssd_storage' and new.issue_slot <> 'general' then
    raise exception 'VALIDATION:SSD and Partition issues exist only under SSD / Storage' using errcode = 'P0001';
  end if;
  if v_code is distinct from 'other' and new.other_component_text is not null then
    raise exception 'VALIDATION:Free-text component name is only for Other' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tg_vc_issue_slot() from public, anon, authenticated, service_role;
create trigger visit_component_issues_slot before insert or update on public.visit_component_issues
  for each row execute function public.tg_vc_issue_slot();

-- ---------------------------------------------------------------------------
-- Actions Taken (visit level, BR-100; K-2) and their conditional details
-- ---------------------------------------------------------------------------
create table public.visit_actions (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits (id) on delete cascade,
  action_type_id uuid not null references public.action_types (id),
  firmware_before text,                                             -- PMM firmware updated (REQ-P1, BR-103)
  firmware_after text,
  conversion_from text check (conversion_from in ('V1', 'V2', 'V3')),     -- Platform conversion (BR-109); FM-20
  conversion_to text check (conversion_to in ('V1', 'V2', 'V3')),
  conversion_details text,
  other_text text,                                                  -- "Other" (BR-103); FM-20
  created_at timestamptz not null default now(),
  unique (visit_id, action_type_id)
);
create index visit_actions_visit on public.visit_actions (visit_id);

-- Detail columns only on their own action; BR-104 exclusivity.
create or replace function public.tg_vc_action_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_code text;
begin
  select a.code into v_code from public.action_types a where a.id = new.action_type_id;
  if v_code is distinct from 'pmm_firmware_updated' and (new.firmware_before is not null or new.firmware_after is not null) then
    raise exception 'VALIDATION:Firmware before/after belong to PMM firmware updated' using errcode = 'P0001';
  end if;
  if v_code is distinct from 'platform_conversion'
     and (new.conversion_from is not null or new.conversion_to is not null or new.conversion_details is not null) then
    raise exception 'VALIDATION:Conversion details belong to Platform conversion' using errcode = 'P0001';
  end if;
  if v_code is distinct from 'other' and new.other_text is not null then
    raise exception 'VALIDATION:Free text belongs to the Other action' using errcode = 'P0001';
  end if;
  -- BR-104: "No corrective action" cannot coexist with a corrective action.
  if exists (
    select 1
    from public.visit_actions va join public.action_types t on t.id = va.action_type_id
    where va.visit_id = new.visit_id and va.id <> new.id
      and ((v_code = 'no_corrective_action' and t.is_corrective)
        or (t.code = 'no_corrective_action'
            and (select x.is_corrective from public.action_types x where x.id = new.action_type_id)))
  ) then
    raise exception 'VALIDATION:No corrective action cannot be combined with a corrective action' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tg_vc_action_rules() from public, anon, authenticated, service_role;
create trigger visit_actions_rules before insert or update on public.visit_actions
  for each row execute function public.tg_vc_action_rules();

create table public.visit_repaired_components (                     -- BR-108
  visit_id uuid not null references public.visits (id) on delete cascade,
  component_id uuid not null references public.components (id),
  primary key (visit_id, component_id)
);

create table public.visit_replacements (                            -- BR-103, BR-105..BR-107, BR-113, BR-119..BR-121, BR-163; K-3
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits (id) on delete cascade,
  replacement_kind text not null check (replacement_kind in ('component', 'entire_mnvr')),
  component_id uuid references public.components (id),
  part_condition text check (part_condition in ('new', 'used')),   -- BR-106: no "No" option; FM-18
  new_part_model text,                                              -- BR-163; FM-19
  new_serial text,                                                  -- BR-113 optional
  new_imei text,                                                    -- Entire MNVR only (BR-107, BR-119)
  new_sim_number text,                                              -- SIM only (BR-121)
  created_at timestamptz not null default now(),
  check ((replacement_kind = 'component') = (component_id is not null)),
  check (replacement_kind = 'entire_mnvr' or new_imei is null),
  check (replacement_kind <> 'entire_mnvr' or part_condition is null)        -- BR-119
);
create unique index visit_replacements_one_per_component
  on public.visit_replacements (visit_id, component_id) where component_id is not null;
create unique index visit_replacements_one_entire_mnvr
  on public.visit_replacements (visit_id) where replacement_kind = 'entire_mnvr';

create or replace function public.tg_vc_replacement_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_code text;
begin
  select c.code into v_code from public.components c where c.id = new.component_id;
  if v_code in ('sim_modem', 'antenna') and new.part_condition is not null then
    raise exception 'VALIDATION:New/Used does not apply to SIM or Antenna' using errcode = 'P0001';   -- BR-120, BR-121
  end if;
  if v_code is distinct from 'sim_modem' and new.new_sim_number is not null then
    raise exception 'VALIDATION:New SIM number belongs to a SIM replacement' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tg_vc_replacement_rules() from public, anon, authenticated, service_role;
create trigger visit_replacements_rules before insert or update on public.visit_replacements
  for each row execute function public.tg_vc_replacement_rules();

-- ---------------------------------------------------------------------------
-- Jordan reporting (BR-16, BR-149, BR-161, BR-168, BR-217)
-- ---------------------------------------------------------------------------
create table public.jordan_reports (
  visit_id uuid primary key references public.visits (id) on delete cascade,
  report_url text,                                                  -- FM-21
  report_note text,                                                 -- FM-21
  escalation_outcome text check (escalation_outcome in
    ('resolved_via_ota', 'instructions_provided', 'part_replaced_for_inspection')),  -- BR-149; FM-22
  reviewed_by text,                                                 -- BR-161, BR-168; FM-23
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.tg_vc_jordan_visit_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.visits v where v.id = new.visit_id and v.is_jordan) then
    raise exception 'VALIDATION:Jordan details exist only for Jordan Reports' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tg_vc_jordan_visit_only() from public, anon, authenticated, service_role;
create trigger jordan_reports_visit_only before insert or update on public.jordan_reports
  for each row execute function public.tg_vc_jordan_visit_only();

create table public.jordan_report_updates (                         -- BR-217, BR-228; append-only
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits (id) on delete cascade,
  author_id uuid not null references public.profiles (id),
  body text not null check (btrim(body) <> ''),
  created_at timestamptz not null default now()
);
create index jordan_report_updates_visit on public.jordan_report_updates (visit_id, created_at);
create trigger jordan_report_updates_visit_only before insert on public.jordan_report_updates
  for each row execute function public.tg_vc_jordan_visit_only();
create trigger jordan_report_updates_append_only before update or delete on public.jordan_report_updates
  for each row execute function public.tg_vc_append_only();

-- ---------------------------------------------------------------------------
-- Lifecycle history and edit exceptions
-- ---------------------------------------------------------------------------
create table public.visit_status_events (                           -- BR-222, BR-223; append-only
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits (id) on delete cascade,
  from_status text check (from_status in ('monitoring', 'resolved', 'closed')),
  to_status text not null check (to_status in ('monitoring', 'resolved', 'closed')),
  event_kind text not null check (event_kind in
    ('first_save', 'auto_close_edit_window', 'confirm_resolution', 'manual_close',
     'auto_close_monitoring', 'administrative_close', 'reopen', 'restore_expired')),
  actor_id uuid references public.profiles (id),                    -- null for scheduled jobs
  reason text,
  occurred_at timestamptz not null default now()
);
create index visit_status_events_visit on public.visit_status_events (visit_id, occurred_at);
create trigger visit_status_events_append_only before update or delete on public.visit_status_events
  for each row execute function public.tg_vc_append_only();

create table public.edit_exceptions (                               -- BR-235, BR-242; K-1
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits (id) on delete cascade,
  technician_id uuid not null references public.profiles (id),      -- must be the visit's technician (decision C)
  granted_by uuid not null references public.profiles (id),
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  first_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id),
  check (expires_at = granted_at + interval '24 hours'),            -- K-1: 24 h from the grant
  check (first_used_at is null or (first_used_at >= granted_at and first_used_at <= expires_at)),
  check ((revoked_at is null) = (revoked_by is null))
);
create index edit_exceptions_visit on public.edit_exceptions (visit_id, expires_at);

create or replace function public.tg_vc_edit_exception_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.visits v where v.id = new.visit_id and v.technician_id = new.technician_id) then
      raise exception 'VALIDATION:An exception can be granted only to the visit''s original technician' using errcode = 'P0001';
    end if;
  else
    if new.visit_id is distinct from old.visit_id or new.technician_id is distinct from old.technician_id
       or new.granted_by is distinct from old.granted_by or new.granted_at is distinct from old.granted_at
       or new.expires_at is distinct from old.expires_at
       or (old.first_used_at is not null and new.first_used_at is distinct from old.first_used_at) then
      raise exception 'FORBIDDEN:Exception grant details are fixed' using errcode = '42501';   -- never extended (K-1)
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tg_vc_edit_exception_rules() from public, anon, authenticated, service_role;
create trigger edit_exceptions_rules before insert or update on public.edit_exceptions
  for each row execute function public.tg_vc_edit_exception_rules();
create trigger edit_exceptions_no_delete before delete on public.edit_exceptions
  for each row execute function public.tg_vc_append_only();

-- ---------------------------------------------------------------------------
-- Audit (A-10): extend visit attribution to the new visit tables, attach triggers.
-- Identical to the Stage 2 definition except the visit_id expression.
-- ---------------------------------------------------------------------------
create or replace function public.tg_audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old     jsonb;
  v_new     jsonb;
  v_row     jsonb;
  v_fields  text[];
  v_old_out jsonb;
  v_new_out jsonb;
  v_actor   uuid;
  v_claims  jsonb;
  v_record  uuid;
  v_visit   uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  v_row := coalesce(v_new, v_old);

  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key),
           jsonb_object_agg(n.key, v_old -> n.key),
           jsonb_object_agg(n.key, n.value)
      into v_fields, v_old_out, v_new_out
    from jsonb_each(v_new) n
    where (v_old -> n.key) is distinct from n.value;

    if v_fields is null then
      return null;  -- no field changed: nothing to record
    end if;
  elsif tg_op = 'INSERT' then
    v_new_out := v_new;
  else
    v_old_out := v_old;
  end if;

  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := null;
  end;
  v_actor := auth.uid();

  begin
    v_record := (v_row ->> 'id')::uuid;
  exception when others then
    v_record := null;
  end;

  begin
    v_visit := case
      when tg_table_name in ('issues', 'visits') then v_record
      when v_row ? 'visit_id' then (v_row ->> 'visit_id')::uuid
    end;
  exception when others then
    v_visit := null;
  end;

  insert into public.audit_log (
    action, table_name, record_id, visit_id,
    actor_id, actor_role, actor_is_admin,
    request_method, request_path,
    changed_fields, old_values, new_values
  ) values (
    tg_op, tg_table_name, coalesce(v_record, v_visit), v_visit,
    v_actor,
    v_claims ->> 'role',
    coalesce((select p.role = 'admin' and p.disabled_at is null
              from public.profiles p where p.id = v_actor), false),
    nullif(current_setting('request.method', true), ''),
    nullif(current_setting('request.path', true), ''),
    v_fields, v_old_out, v_new_out
  );

  return null;  -- AFTER trigger
end;
$$;
revoke execute on function public.tg_audit_row() from public, anon, authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array[
    'vehicle_types', 'customers', 'visit_locations', 'components', 'device_condition_types', 'action_types',
    'fleet_vehicles', 'mnvr_devices', 'device_vehicle_assignments', 'visits', 'visit_snapshots',
    'visit_storage_readings', 'device_profiles', 'visit_component_issues', 'visit_actions',
    'visit_repaired_components', 'visit_replacements', 'jordan_reports', 'jordan_report_updates',
    'visit_status_events', 'edit_exceptions']
  loop
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function public.tg_audit_row()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Access: RLS on; reads for active users (as for the legacy tables); no client
-- writes (VC-2 RPCs will write). Edit exceptions: the Admin and the technician
-- concerned only.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'vehicle_types', 'customers', 'visit_locations', 'components', 'device_condition_types', 'action_types',
    'fleet_vehicles', 'mnvr_devices', 'device_vehicle_assignments', 'visits', 'visit_snapshots',
    'visit_storage_readings', 'device_profiles', 'visit_component_issues', 'visit_actions',
    'visit_repaired_components', 'visit_replacements', 'jordan_reports', 'jordan_report_updates',
    'visit_status_events', 'edit_exceptions']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke insert, update, delete, truncate, references, trigger, maintain on public.%I from anon, authenticated', t);
    if t <> 'edit_exceptions' then
      execute format('create policy %I on public.%I for select to authenticated using (public.is_active_user())',
                     t || '_select_active', t);
    end if;
  end loop;
end $$;

create policy edit_exceptions_select_admin_or_technician on public.edit_exceptions
  for select to authenticated
  using (public.is_admin() or (public.is_active_user() and technician_id = (select auth.uid())));

commit;
