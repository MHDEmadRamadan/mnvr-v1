import { z } from "zod";
import type { MaintenanceRecordFormValues } from "@/types/maintenance-record";
import { coerceDbBoolean } from "@/lib/coerce-db-boolean";
import { normalizeJiraTicketId, isValidJiraTicketInput } from "@/lib/jira-ticket";
import { isValidJordanReportUrlInput } from "@/lib/jordan-report-url";
import { validateReplacementValueFields } from "@/lib/maintenance-form-patch";
import {
  REPLACEMENT_MOTHERBOARD_OPTIONS,
  REPLACEMENT_SATA_CABLE_OPTIONS,
  REPLACEMENT_SSD_OPTIONS,
} from "@/types/replacements";

const optionalText = z.preprocess((value) => {
  if (value === null || value === undefined) return "";
  return String(value);
}, z.string());

/** Empty stays empty ("Not recorded"); a typed 0 is a real 0. */
const nullableNonNegativeInt = z.preprocess((value) => {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.trunc(n));
}, z.number().int().min(0).nullable());

const nullableBoolean = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? null : coerceDbBoolean(value)),
  z.boolean().nullable(),
);

const strictBoolean = z.preprocess((value) => coerceDbBoolean(value), z.boolean());

export const maintenanceRecordFormSchema = z.object({
  vehicleNumber: z.string().trim().min(1, "Vehicle number is required"),
  vehicleDescription: z.string(),
  imei: z.string().trim().min(1, "Device IMEI is required"),
  deviceDescription: z.string(),
  deviceTickets: z
    .string()
    .transform((s) => s.trim())
    .refine((s) => isValidJiraTicketInput(s), {
      message: "Enter a ticket number, IHD-12345, or a full Jira URL",
    })
    .transform((s) => normalizeJiraTicketId(s)),
  softwareVersion: z.string(),
  flespiStatus: z.string(),
  screenStatus: z.string(),
  dotmatrixStatus: z.string(),
  sshStatus: nullableBoolean,
  pmmSoftware: optionalText,
  deviceStatusDescription: z.string(),
  motherboardType: z.string(),
  pmmType: z.string(),
  hardwareDescription: z.string(),
  ssdType: z.string(),
  diskHealth: nullableBoolean,
  powerOnHours: nullableNonNegativeInt,
  powerCycles: nullableNonNegativeInt,
  powerOff: nullableNonNegativeInt,
  lifetime: nullableNonNegativeInt,
  summarySsd: z.string(),
  storageDescription: z.string(),
  ssd: z.enum(REPLACEMENT_SSD_OPTIONS),
  motherboard: z.enum(REPLACEMENT_MOTHERBOARD_OPTIONS),
  sataCable: z.enum(REPLACEMENT_SATA_CABLE_OPTIONS),
  imeiChanged: z.string().nullable(),
  simChanged: z.string().nullable(),
  deviceChanged: strictBoolean,
  pmmReplaced: strictBoolean,
  replacementsDescription: z.string(),
  issueType: z.string().trim().min(1, "Issue type is required"),
  motherboardIssue: z.string(),
  pmmIssue: z.string(),
  ssdIssue: z.string(),
  otherIssue: z.string(),
  issueDescription: z.string(),
  jordanReported: strictBoolean,
  jordanReviewedBy: z.string(),
  jordanReportNote: z.string(),
  jordanReportUrl: z.preprocess(
    (value) => (value === null || value === undefined ? "" : String(value)),
    z
      .string()
      .transform((s) => s.trim())
      .refine((s) => isValidJordanReportUrlInput(s), {
        message: "Enter a valid http(s) URL",
      }),
  ),
});

export type MaintenanceRecordFormParsed = z.infer<typeof maintenanceRecordFormSchema>;

function collectMaintenanceRecordErrors(values: MaintenanceRecordFormValues): Record<string, string> {
  const result = maintenanceRecordFormSchema.safeParse(values);
  const replacementErrors = validateReplacementValueFields(values);
  const errors: Record<string, string> = { ...replacementErrors };

  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !errors[key]) {
        errors[key] = issue.message;
      }
    }
  }

  return errors;
}

export function validateMaintenanceRecordForm(
  values: MaintenanceRecordFormValues,
): { success: true; data: MaintenanceRecordFormParsed } | { success: false; errors: Record<string, string> } {
  const errors = collectMaintenanceRecordErrors(values);
  const result = maintenanceRecordFormSchema.safeParse(values);

  if (result.success && Object.keys(errors).length === 0) {
    return { success: true, data: result.data };
  }

  return { success: false, errors };
}

/** Revalidate only the fields the user changed. */
export function validateMaintenanceRecordFields(
  values: MaintenanceRecordFormValues,
  changedKeys: (keyof MaintenanceRecordFormValues)[],
): Record<string, string> {
  const allErrors = collectMaintenanceRecordErrors(values);
  const errors: Record<string, string> = {};
  for (const key of changedKeys) {
    if (allErrors[key]) errors[key] = allErrors[key];
  }
  return errors;
}
