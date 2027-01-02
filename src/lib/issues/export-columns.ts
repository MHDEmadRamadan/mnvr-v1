/**
 * Server-safe export column list for Analytics (no React/table config imports).
 * Mirrors Issues table column order and always includes Jordan detail fields.
 */

import { ISSUE_EXPORT_HEADERS } from "@/lib/issues/export-headers";

/** Column ids in Issues Manager display order (excluding internal #). */
const ISSUES_ORDERED_EXPORT_IDS = [
  "vehicleNumber",
  "deviceImei",
  "visitStatus",
  "closureReason",
  "repeatCount",
  "deviceTickets",
  "softwareVersion",
  "flespiStatus",
  "screenStatus",
  "dotMatrixStatus",
  "sshStatus",
  "pmmSoftware",
  "issueType",
  "motherboardIssue",
  "pmmIssue",
  "ssdIssue",
  "otherIssue",
  "motherboardType",
  "pmmType",
  "ssdType",
  "diskHealth",
  "powerOnHours",
  "powerCycles",
  "powerOffCount",
  "lifetime",
  "summarySsd",
  "ssd",
  "motherboard",
  "sataCable",
  "imeiChanged",
  "simChanged",
  "deviceChanged",
  "pmmReplaced",
  "jordanReported",
  "jordanReviewedBy",
  "jordanReportedAt",
  "jordanReportNote",
  "jordanReportUrl",
  "createdByName",
  "editedByName",
  "editedAt",
  "createdAt",
  "description",
] as const;

export type AnalyticsExportColumn = { id: string; label: string };

export const ANALYTICS_EXPORT_COLUMNS: AnalyticsExportColumn[] = ISSUES_ORDERED_EXPORT_IDS.map(
  (id) => ({
    id,
    label: ISSUE_EXPORT_HEADERS[id] ?? id,
  }),
);
