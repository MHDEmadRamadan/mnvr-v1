/**
 * Issue types — aligned with the `issues` table schema and related joins.
 * `Issue` is the flattened DTO used by the UI (no raw Supabase shape).
 */

import type {
  MaintenanceRecordCreateInput,
  MaintenanceRecordUpdateInput,
} from "@/types/maintenance-record";
import type {
  ReplacementMotherboard,
  ReplacementSataCable,
  ReplacementSsd,
} from "@/types/replacements";

import type { IssueWorkflowStatus } from "@/types/auth";
import type { IssueLifecycle } from "@/lib/issues/lifecycle";

/** Groups of readings that are saved together. */
export type ReadingSection = "deviceStatus" | "hardware" | "storage" | "replacements";

/** Readings stored for the device before each record kept its own; the visit is not known. */
export type SharedReadings = Partial<
  Pick<
    Issue,
    | "softwareVersion" | "flespiStatus" | "screenStatus" | "dotMatrixStatus" | "sshStatus" | "pmmSoftware"
    | "motherboardType" | "pmmType"
    | "ssdType" | "diskHealth" | "powerOnHours" | "powerCycles" | "powerOffCount" | "lifetime" | "summarySsd"
    | "ssd" | "motherboard" | "sataCable" | "imeiChanged" | "simChanged" | "deviceChanged" | "pmmReplaced"
    | "deviceStatusDescription" | "hardwareDescription" | "storageDescription" | "replacementsDescription"
  >
>;

export type Issue = Partial<IssueLifecycle> & {
  id: string;
  deviceId: string;
  issueType: string;
  motherboardIssue: string;
  pmmIssue: string;
  ssdIssue: string;
  otherIssue: string;
  /** Issue table description */
  description: string;
  createdAt: string;
  /**
   * Total issues for the same (vehicle_id, imei). Shared by every issue in that pair.
   */
  repeatCount: number;
  /** Kept for DB column compatibility; not used as a workflow in the UI. */
  status?: IssueWorkflowStatus;
  createdById?: string | null;
  createdByName?: string | null;
  /** Maps from DB `resolved_by` — displayed as Edited by. */
  editedById?: string | null;
  editedByName?: string | null;
  editedAt?: string | null;
  deletedAt?: string | null;
  deletedById?: string | null;
  deletedByName?: string | null;
  vehicleId?: string | null;
  vehicleNumber?: string | null;
  vehicleDescription?: string | null;
  deviceImei?: string | null;
  deviceDescription?: string | null;
  /** Numeric Jira ticket ID (device.tickets) — links built from NEXT_PUBLIC_JIRA_BASE_URL. */
  deviceTickets?: string | null;
  deviceStatusId?: string | null;
  softwareVersion?: string | null;
  flespiStatus?: string | null;
  screenStatus?: string | null;
  dotMatrixStatus?: string | null;
  sshStatus?: boolean | null;
  /** PMM software version identifier (text, e.g. "2.05", "1.13.1"). */
  pmmSoftware?: string | null;
  deviceStatusDescription?: string | null;
  hardwareId?: string | null;
  motherboardType?: string | null;
  pmmType?: string | null;
  hardwareDescription?: string | null;
  storageId?: string | null;
  ssdType?: string | null;
  diskHealth?: boolean | null;
  powerOnHours?: number | null;
  powerCycles?: number | null;
  powerOffCount?: number | null;
  lifetime?: number | null;
  summarySsd?: string | null;
  storageDescription?: string | null;
  replacementsId?: string | null;
  ssd?: ReplacementSsd | null;
  motherboard?: ReplacementMotherboard | null;
  sataCable?: ReplacementSataCable | null;
  /** Raw replacements.imei_changed from DB — displayed as-is in tables/exports */
  imeiChanged: boolean | string | number | null;
  /** Raw replacements.sim_changed from DB — displayed as-is in tables/exports */
  simChanged: boolean | string | number | null;
  /** null = not recorded for this visit */
  deviceChanged: boolean | null;
  /** null = not recorded for this visit */
  pmmReplaced: boolean | null;
  replacementsDescription?: string | null;
  /** Sections whose only stored readings cannot be tied to one visit. */
  unknownSections?: ReadingSection[];
  /** The stored values of those sections, for reference only. */
  sharedReadings?: SharedReadings | null;
  /** Whether this issue was reported to the Jordan engineering team. */
  jordanReported: boolean;
  /** Optional free-text name of who reviewed / handled the Jordan report. */
  jordanReviewedBy?: string | null;
  /** Timestamp set the first time jordanReported becomes true. */
  jordanReportedAt?: string | null;
  /** Optional multiline note attached to the Jordan report. */
  jordanReportNote?: string | null;
  /** Optional URL of the Teams/report message sent to the Jordan Team. */
  jordanReportUrl?: string | null;
};

/** Full maintenance record create payload (all related tables). */
export type IssueCreateInput = MaintenanceRecordCreateInput;

/** Full maintenance record update payload (all related tables + relation IDs). */
export type IssueUpdateInput = MaintenanceRecordUpdateInput;

/** One or more values — arrays mean OR within the field. */
export type TextFilterValue = string | string[];

/** Optional predicates for the Issues list / export / KPIs (SQL RPC). */
export type IssueQueryFilters = {
  issueType?: TextFilterValue;
  deviceImei?: TextFilterValue;
  vehicleNumber?: TextFilterValue;
  flespiStatus?: TextFilterValue;
  screenStatus?: TextFilterValue;
  /** Multi-column search (OR across searchable columns); AND'd with structured field filters. */
  globalSearch?: string;
  createdFrom?: string;
  createdTo?: string;
  deviceTickets?: TextFilterValue;
  softwareVersion?: TextFilterValue;
  pmmSoftware?: TextFilterValue;
  motherboardType?: TextFilterValue;
  pmmType?: TextFilterValue;
  ssdType?: TextFilterValue;
  motherboardIssue?: TextFilterValue;
  pmmIssue?: TextFilterValue;
  ssdIssue?: TextFilterValue;
  otherIssue?: TextFilterValue;
  deviceChanged?: boolean;
  pmmReplaced?: boolean;
  ssd?: ReplacementSsd;
  motherboard?: ReplacementMotherboard;
  sataCable?: ReplacementSataCable;
  imeiChanged?: string;
  simChanged?: string;
  jordanReported?: boolean;
  /** monitoring, resolved, closed, or notRecorded for records without a status. */
  visitStatus?: string;
  jordanReviewedBy?: TextFilterValue;
  createdBy?: string;
  /**
   * Exact `issues.created_by` UUID. Not sent to `page_filtered_issues`
   * (that RPC matches createdBy as profile name/email ILIKE). Applied as an
   * in-memory AND after the RPC so Employee analytics can distinguish
   * "Ahmed" from "Ahmed Ali".
   */
  createdById?: string;
  editedBy?: string;
  dotmatrixStatus?: TextFilterValue;
  sshStatus?: boolean | "notRecorded";
  diskHealth?: boolean | "notRecorded";
  powerOnHoursMin?: number;
  powerOnHoursMax?: number;
  powerCyclesMin?: number;
  powerCyclesMax?: number;
  powerOffCountMin?: number;
  powerOffCountMax?: number;
  lifetimeMin?: number;
  lifetimeMax?: number;
};

export type IssueSort = {
  key: string;
  direction: "asc" | "desc";
};

export type IssueListScope = "active" | "recycleBin";

export type IssueQueryParams = {
  filters: IssueQueryFilters;
  page: number;
  pageSize: number;
  sort: IssueSort;
  /** Active issues (default) or recycle bin only. */
  scope?: IssueListScope;
};

export type IssueKpis = {
  total: number;
  /** Distinct non-empty values across motherboard / PMM / SSD / other issue fields. */
  uniqueIssues: number;
  /** Issue records with created_at in the current calendar month. */
  issuesThisMonth: number;
};

export type IssueListResult = {
  items: Issue[];
  total: number;
};
