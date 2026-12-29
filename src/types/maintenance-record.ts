/**
 * Full maintenance record form — maps to vehicles, device, device_status,
 * hardware, storage, replacements, and issues tables (excluding id + created_at).
 */

import type {
  ReplacementMotherboard,
  ReplacementSataCable,
  ReplacementSsd,
} from "@/types/replacements";
import {
  DEFAULT_REPLACEMENT_MOTHERBOARD,
  DEFAULT_REPLACEMENT_SATA_CABLE,
  DEFAULT_REPLACEMENT_SSD,
} from "@/types/replacements";

export type MaintenanceRecordFormValues = {
  vehicleNumber: string;
  vehicleDescription: string;
  imei: string;
  deviceDescription: string;
  /** Numeric Jira ticket ID stored in device.tickets */
  deviceTickets: string;
  softwareVersion: string;
  flespiStatus: string;
  screenStatus: string;
  dotmatrixStatus: string;
  /** null = not recorded */
  sshStatus: boolean | null;
  /** PMM software version identifier (text). */
  pmmSoftware: string;
  deviceStatusDescription: string;
  motherboardType: string;
  pmmType: string;
  hardwareDescription: string;
  ssdType: string;
  /** null = not recorded */
  diskHealth: boolean | null;
  powerOnHours: number | null;
  powerCycles: number | null;
  powerOff: number | null;
  lifetime: number | null;
  summarySsd: string;
  storageDescription: string;
  ssd: ReplacementSsd;
  motherboard: ReplacementMotherboard;
  sataCable: ReplacementSataCable;
  /** null = no change (empty field); string = new IMEI */
  imeiChanged: string | null;
  /** null = no change (empty field); string = new SIM */
  simChanged: string | null;
  deviceChanged: boolean;
  pmmReplaced: boolean;
  replacementsDescription: string;
  issueType: string;
  motherboardIssue: string;
  pmmIssue: string;
  ssdIssue: string;
  otherIssue: string;
  issueDescription: string;
  jordanReported: boolean;
  jordanReviewedBy: string;
  jordanReportNote: string;
  /** Optional URL of the Teams/report message; empty string means no link. */
  jordanReportUrl: string;
};

/** Relation IDs required for updating an existing maintenance record — UUID strings only. */
export type MaintenanceRecordRelationIds = {
  issueId: string;
  vehicleId: string;
  deviceId: string;
  deviceStatusId: string | null;
  hardwareId: string | null;
  storageId: string | null;
  replacementsId: string | null;
};

/** Answers to the questions the database asks before it changes a vehicle. */
export type VehicleConfirmations = {
  confirmNewVehicle?: boolean;
  /** Id of the vehicle the device was on when the user agreed to move it. */
  confirmMoveFrom?: string;
  confirmRecordOnly?: boolean;
};

export type MaintenanceRecordCreateInput = MaintenanceRecordFormValues & VehicleConfirmations;

export type MaintenanceRecordUpdateInput = MaintenanceRecordFormValues &
  MaintenanceRecordRelationIds &
  VehicleConfirmations;

export function emptyMaintenanceRecordForm(): MaintenanceRecordFormValues {
  return {
    vehicleNumber: "",
    vehicleDescription: "",
    imei: "",
    deviceDescription: "",
    deviceTickets: "",
    softwareVersion: "",
    flespiStatus: "",
    screenStatus: "",
    dotmatrixStatus: "",
    sshStatus: null,
    pmmSoftware: "",
    deviceStatusDescription: "",
    motherboardType: "",
    pmmType: "",
    hardwareDescription: "",
    ssdType: "",
    diskHealth: null,
    powerOnHours: null,
    powerCycles: null,
    powerOff: null,
    lifetime: null,
    summarySsd: "",
    storageDescription: "",
    ssd: DEFAULT_REPLACEMENT_SSD,
    motherboard: DEFAULT_REPLACEMENT_MOTHERBOARD,
    sataCable: DEFAULT_REPLACEMENT_SATA_CABLE,
    imeiChanged: null,
    simChanged: null,
    deviceChanged: false,
    pmmReplaced: false,
    replacementsDescription: "",
    issueType: "",
    motherboardIssue: "",
    pmmIssue: "",
    ssdIssue: "",
    otherIssue: "",
    issueDescription: "",
    jordanReported: false,
    jordanReviewedBy: "",
    jordanReportNote: "",
    jordanReportUrl: "",
  };
}
