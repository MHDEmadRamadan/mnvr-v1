/**
 * Shared Issues query layer — enriched select constants.
 * Filtering / sorting / pagination run in Postgres via `page_filtered_issues`
 * (see `src/lib/issues/filter-rpc.ts`).
 */

const DEVICE_STATUS_FIELDS = `
  id,
  issue_id,
  software_version,
  flespi_status,
  screen_status,
  dotmatrix_status,
  ssh_status,
  pmm_software,
  description,
  created_at
`;

const HARDWARE_FIELDS = `
  id,
  issue_id,
  motherboard_type,
  pmm_type,
  description,
  created_at
`;

const STORAGE_FIELDS = `
  id,
  issue_id,
  ssd_type,
  disk_health,
  power_on_hours,
  power_cycles,
  power_off,
  lifetime,
  summary_ssd,
  description,
  created_at
`;

const REPLACEMENTS_FIELDS = `
  id,
  issue_id,
  ssd,
  motherboard,
  sata_cable,
  imei_changed,
  sim_changed,
  device_changed,
  pmm_replaced,
  description,
  created_at
`;

/**
 * Static enriched select for list / export / CRUD returns (joins are left).
 * Top-level readings and vehicle belong to the record itself. The readings under `device`
 * are only used to find old rows without a record ("Visit unknown").
 */
export const ISSUES_ENRICHED_SELECT = `
  *,
  created_by_profile:created_by ( full_name, email ),
  resolved_by_profile:resolved_by ( full_name, email ),
  deleted_by_profile:deleted_by ( full_name, email ),
  record_vehicle:vehicle_id (
    id,
    vehicle_number,
    description
  ),
  device_status (
    ${DEVICE_STATUS_FIELDS}
  ),
  hardware (
    ${HARDWARE_FIELDS}
  ),
  storage (
    ${STORAGE_FIELDS}
  ),
  replacements (
    ${REPLACEMENTS_FIELDS}
  ),
  device:device_id (
    id,
    imei,
    description,
    tickets,
    vehicle:vehicle_id (
      id,
      vehicle_number,
      description
    ),
    device_status (
      ${DEVICE_STATUS_FIELDS}
    ),
    hardware (
      ${HARDWARE_FIELDS}
    ),
    storage (
      ${STORAGE_FIELDS}
    ),
    replacements (
      ${REPLACEMENTS_FIELDS}
    )
  )
`;

export const ISSUES_FETCH_CHUNK = 1000;
export const ISSUES_MAX_EXPORT_ROWS = 50_000;

/**
 * Fields covered by Postgres global search (page_filtered_issues).
 * Kept for tests / documentation — search is executed in SQL, not PostgREST `.or()`.
 */
export const GLOBAL_SEARCH_FIELDS = [
  "issue_type",
  "motherboard_issue",
  "pmm_issue",
  "ssd_issue",
  "other_issue",
  "device.imei",
  "device.tickets",
  "vehicle.vehicle_number",
  "device_status.software_version",
  "device_status.flespi_status",
  "device_status.screen_status",
  "device_status.dotmatrix_status",
  "device_status.pmm_software",
  "hardware.motherboard_type",
  "hardware.pmm_type",
  "storage.ssd_type",
] as const;
