import type { Issue, ReadingSection } from "@/types/issue";
import type { DataTableColumnGroup } from "@/components/data-table/types";
import { coerceDbBoolean } from "@/lib/coerce-db-boolean";
import { formatReplacementDbValueForDisplay } from "@/lib/replacements-value-mapper";
import {
  BoolPill,
  CellWrap,
  EmptyCell,
  formatCount,
  formatDisplayDate,
  ImeiWithJordanIndicator,
  JordanReportedBadge,
  NotRecorded,
  ReplacementPill,
  RepeatCountBadge,
  RowIndexCell,
  sanitizeText,
  StatusPill,
  VisitUnknown,
} from "@/components/data-table/cells";
import { DeviceTicketsDisplay } from "@/components/issues/DeviceTicketsDisplay";
import { JordanReportLink } from "@/components/issues/JordanReportLink";

const text = (v: string | null | undefined) => <CellWrap>{sanitizeText(v)}</CellWrap>;
const flespi = (v: string | null | undefined) => {
  const t = sanitizeText(v);
  return t === "—" ? <NotRecorded /> : <StatusPill value={t} variant="flespi" />;
};
const screen = (v: string | null | undefined) => {
  const t = sanitizeText(v);
  return t === "—" ? <NotRecorded /> : <StatusPill value={t} variant="screen" />;
};
const dotmatrix = (v: string | null | undefined) => {
  const t = sanitizeText(v);
  return t === "—" ? <NotRecorded /> : <StatusPill value={t} variant="dotmatrix" />;
};
const issueType = (v: string) => {
  const t = sanitizeText(v);
  return t === "—" ? <CellWrap>—</CellWrap> : <StatusPill value={t} variant="issue" />;
};
const bool = (v: boolean | null | undefined) =>
  v === null || v === undefined ? (
    <NotRecorded />
  ) : (
    <BoolPill value={coerceDbBoolean(v)} />
  );
const diskHealth = (v: boolean | null | undefined) =>
  v === null || v === undefined ? (
    <NotRecorded />
  ) : (
    <BoolPill value={coerceDbBoolean(v)} dangerWhenFalse />
  );
const reading = (v: string | null | undefined) =>
  sanitizeText(v) === "—" ? <NotRecorded /> : text(v);
const count = (v: number | null | undefined) =>
  v === null || v === undefined ? <NotRecorded /> : <CellWrap>{formatCount(v)}</CellWrap>;
const replacement = (v: string | null | undefined) =>
  v === null || v === undefined ? <NotRecorded /> : <ReplacementPill value={v} />;

const replacementDbValue = (v: boolean | string | number | null | undefined) =>
  v === null || v === undefined ? (
    <NotRecorded />
  ) : (
    <CellWrap>{formatReplacementDbValueForDisplay(v)}</CellWrap>
  );

/** Columns of a reading section say "Visit unknown" when the stored values fit no single visit. */
function forSection(
  section: ReadingSection,
  group: DataTableColumnGroup<Issue>,
): DataTableColumnGroup<Issue> {
  return {
    ...group,
    columns: group.columns.map((column) => ({
      ...column,
      render: (row, ctx) =>
        row.unknownSections?.includes(section) ? <VisitUnknown /> : column.render(row, ctx),
    })),
  };
}

export const ISSUES_TABLE_GROUPS: DataTableColumnGroup<Issue>[] = [
  {
    id: "identity",
    label: "Device",
    columns: [
      {
        id: "_rowNum",
        label: "#",
        className: "min-w-[3.5rem] w-14",
        sortable: false,
        hideable: false,
        render: (_, ctx) => <RowIndexCell n={ctx.rowIndex} />,
      },
      {
        id: "vehicleNumber",
        label: "Vehicle",
        className: "min-w-[7.5rem] w-[120px]",
        hideable: false,
        sortValue: (r) => r.vehicleNumber ?? "",
        render: (r) => text(r.vehicleNumber),
      },
      {
        id: "deviceImei",
        label: "IMEI",
        className: "w-[140px]",
        hideable: false,
        sortValue: (r) => r.deviceImei ?? "",
        render: (r) => (
          <ImeiWithJordanIndicator
            imei={r.deviceImei}
            jordanReported={r.jordanReported}
            jordanReviewedBy={r.jordanReviewedBy}
            jordanReportedAt={r.jordanReportedAt}
            jordanReportNote={r.jordanReportNote}
          />
        ),
      },
      {
        id: "repeatCount",
        label: "Repeat Count",
        className: "min-w-[6.5rem] w-[100px]",
        sortValue: (r) => r.repeatCount,
        render: (r) => <RepeatCountBadge count={r.repeatCount} />,
      },
      {
        id: "deviceTickets",
        label: "Tickets",
        className: "min-w-[8rem] w-[140px]",
        sortValue: (r) => r.deviceTickets ?? "",
        render: (r) => (
          <CellWrap>
            <DeviceTicketsDisplay value={r.deviceTickets} className="text-xs" />
          </CellWrap>
        ),
      },
    ],
  },
  forSection("deviceStatus", {
    id: "deviceStatus",
    label: "Status",
    columns: [
      {
        id: "softwareVersion",
        label: "software_version",
        className: "min-w-[7.5rem] w-[120px]",
        sortValue: (r) => r.softwareVersion ?? "",
        render: (r) => reading(r.softwareVersion),
      },
      {
        id: "flespiStatus",
        label: "flespi_status",
        className: "w-[100px]",
        sortValue: (r) => r.flespiStatus ?? "",
        render: (r) => flespi(r.flespiStatus),
      },
      {
        id: "screenStatus",
        label: "screen_status",
        className: "w-[100px]",
        sortValue: (r) => r.screenStatus ?? "",
        render: (r) => screen(r.screenStatus),
      },
      {
        id: "dotMatrixStatus",
        label: "dotmatrix_status",
        className: "w-[110px]",
        sortValue: (r) => r.dotMatrixStatus ?? "",
        render: (r) => dotmatrix(r.dotMatrixStatus),
      },
      {
        id: "sshStatus",
        label: "ssh_status",
        className: "w-[88px]",
        sortValue: (r) => r.sshStatus ?? null,
        render: (r) => bool(r.sshStatus),
      },
      {
        id: "pmmSoftware",
        label: "pmm_software",
        className: "w-[90px]",
        sortable: false,
        render: (r) => reading(r.pmmSoftware),
      },
    ],
  }),
  {
    id: "issues",
    label: "Issue",
    columns: [
      {
        id: "issueType",
        label: "Type",
        className: "w-[110px]",
        sortValue: (r) => r.issueType,
        render: (r) => issueType(r.issueType),
      },
      {
        id: "motherboardIssue",
        label: "Motherboard",
        className: "min-w-[7.5rem] w-[120px]",
        sortValue: (r) => r.motherboardIssue,
        render: (r) => text(r.motherboardIssue),
      },
      {
        id: "pmmIssue",
        label: "PMM",
        className: "w-[100px]",
        sortValue: (r) => r.pmmIssue,
        render: (r) => text(r.pmmIssue),
      },
      {
        id: "ssdIssue",
        label: "SSD",
        className: "w-[100px]",
        sortValue: (r) => r.ssdIssue,
        render: (r) => text(r.ssdIssue),
      },
      {
        id: "otherIssue",
        label: "Other",
        className: "w-[100px]",
        sortValue: (r) => r.otherIssue,
        render: (r) => text(r.otherIssue),
      },
    ],
  },
  forSection("hardware", {
    id: "hardware",
    label: "Hardware",
    columns: [
      {
        id: "motherboardType",
        label: "MB Type",
        className: "min-w-[7.5rem] w-[120px]",
        sortValue: (r) => r.motherboardType ?? "",
        render: (r) => reading(r.motherboardType),
      },
      {
        id: "pmmType",
        label: "PMM Type",
        className: "w-[110px]",
        sortValue: (r) => r.pmmType ?? "",
        render: (r) => reading(r.pmmType),
      },
    ],
  }),
  forSection("storage", {
    id: "storage",
    label: "Storage",
    columns: [
      {
        id: "ssdType",
        label: "SSD Type",
        className: "w-[110px]",
        sortValue: (r) => r.ssdType ?? "",
        render: (r) => reading(r.ssdType),
      },
      {
        id: "diskHealth",
        label: "Disk Health",
        className: "w-[100px]",
        sortValue: (r) => r.diskHealth ?? null,
        render: (r) => diskHealth(r.diskHealth),
      },
      {
        id: "powerOnHours",
        label: "POH",
        className: "w-[90px]",
        sortable: false,
        render: (r) => count(r.powerOnHours),
      },
      {
        id: "powerCycles",
        label: "Cycles",
        className: "w-[90px]",
        sortable: false,
        render: (r) => count(r.powerCycles),
      },
      {
        id: "powerOffCount",
        label: "Power Off",
        className: "w-[90px]",
        sortable: false,
        render: (r) => count(r.powerOffCount),
      },
      {
        id: "lifetime",
        label: "Lifetime",
        className: "w-[80px]",
        sortable: false,
        render: (r) => count(r.lifetime),
      },
      {
        id: "summarySsd",
        label: "SSD Summary",
        className: "min-w-[140px]",
        sortable: false,
        render: (r) => reading(r.summarySsd),
      },
    ],
  }),
  forSection("replacements", {
    id: "replacements",
    label: "Replacements",
    columns: [
      { id: "ssd", label: "SSD", className: "w-[88px]", sortable: false, render: (r) => replacement(r.ssd) },
      {
        id: "motherboard",
        label: "MB Repl.",
        className: "w-[88px]",
        sortable: false,
        render: (r) => replacement(r.motherboard),
      },
      {
        id: "pmmReplaced",
        label: "PMM Repl.",
        className: "w-[88px]",
        sortable: false,
        render: (r) => bool(r.pmmReplaced),
      },
      {
        id: "sataCable",
        label: "SATA",
        className: "w-[80px]",
        sortable: false,
        render: (r) => replacement(r.sataCable),
      },
      {
        id: "imeiChanged",
        label: "IMEI Δ",
        className: "w-[88px]",
        sortable: false,
        render: (r) => replacementDbValue(r.imeiChanged),
      },
      {
        id: "simChanged",
        label: "SIM Δ",
        className: "w-[80px]",
        sortable: false,
        render: (r) => replacementDbValue(r.simChanged),
      },
      {
        id: "deviceChanged",
        label: "Device Δ",
        className: "w-[88px]",
        sortable: false,
        render: (r) => bool(r.deviceChanged),
      },
    ],
  }),
  {
    id: "meta",
    label: "Meta",
    columns: [
      {
        id: "jordanReported",
        label: "Jordan",
        className: "w-[110px]",
        sortable: false,
        render: (r) => (
          <JordanReportedBadge
            reported={r.jordanReported}
            reviewedBy={r.jordanReviewedBy}
            reportedAt={r.jordanReportedAt}
            reportNote={r.jordanReportNote}
          />
        ),
      },
      {
        id: "jordanReportUrl",
        label: "Jordan Report",
        className: "w-[120px]",
        sortable: false,
        render: (r) => (
          <JordanReportLink value={r.jordanReportUrl} label="Open" empty={<EmptyCell />} />
        ),
      },
      {
        id: "createdByName",
        label: "Created by",
        className: "min-w-[120px]",
        sortValue: (r) => r.createdByName ?? "",
        render: (r) => text(r.createdByName),
      },
      {
        id: "editedByName",
        label: "Edited by",
        className: "min-w-[120px]",
        sortValue: (r) => r.editedByName ?? "",
        render: (r) => text(r.editedByName),
      },
      {
        id: "editedAt",
        label: "Edited at",
        className: "w-[150px]",
        sortValue: (r) => r.editedAt ?? "",
        render: (r) => (
          <span className="whitespace-nowrap text-xs text-zinc-600 dark:text-zinc-400">
            {r.editedAt ? formatDisplayDate(r.editedAt) : "—"}
          </span>
        ),
      },
      {
        id: "createdAt",
        label: "Created",
        className: "w-[150px]",
        sortValue: (r) => r.createdAt,
        render: (r) => (
          <span className="whitespace-nowrap text-xs text-zinc-600 dark:text-zinc-400">
            {formatDisplayDate(r.createdAt)}
          </span>
        ),
      },
      {
        id: "description",
        label: "Description",
        className: "min-w-[200px] max-w-[320px]",
        sortValue: (r) => r.description,
        render: (r) => text(r.description),
      },
    ],
  },
];

export const ISSUES_TABLE_COLUMNS = ISSUES_TABLE_GROUPS.flatMap((g) => g.columns);

/** Default column id order for Issues Manager and Analytics (single source of truth). */
export function getDefaultIssueColumnOrder(): string[] {
  return ISSUES_TABLE_COLUMNS.map((c) => c.id);
}

export const ISSUES_COLUMN_OPTIONS = ISSUES_TABLE_GROUPS.flatMap((g) =>
  g.columns.map((c) => ({
    key: c.id,
    label: c.label,
    group: g.label,
    locked: c.hideable === false,
  })),
);
