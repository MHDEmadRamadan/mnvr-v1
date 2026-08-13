import type { Issue } from "@/types/issue";
import type { DataTableColumnGroup } from "@/components/data-table/types";
import {
  CellWrap,
  formatDisplayDate,
  RowIndexCell,
  sanitizeText,
  StatusPill,
} from "@/components/data-table/cells";
import {
  describeRecycleBinDaysRemaining,
  recycleBinDaysRemaining,
  recycleBinExpiresAt,
} from "@/lib/issues/recycle-bin-retention";

const text = (v: string | null | undefined) => <CellWrap>{sanitizeText(v)}</CellWrap>;
const issueType = (v: string) => {
  const t = sanitizeText(v);
  return t === "—" ? <CellWrap>—</CellWrap> : <StatusPill value={t} variant="issue" />;
};
const status = (v: string | null | undefined) => {
  const t = sanitizeText(v);
  return t === "—" ? <CellWrap>—</CellWrap> : <StatusPill value={t} />;
};

export const RECYCLE_BIN_TABLE_GROUPS: DataTableColumnGroup<Issue>[] = [
  {
    id: "recycle",
    label: "Deleted issues",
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
          <span className="font-mono text-xs font-medium text-zinc-800 dark:text-zinc-200">
            {sanitizeText(r.deviceImei)}
          </span>
        ),
      },
      {
        id: "issueType",
        label: "Issue type",
        className: "min-w-[8rem]",
        sortValue: (r) => r.issueType,
        render: (r) => issueType(r.issueType),
      },
      {
        id: "status",
        label: "Status",
        className: "min-w-[6rem]",
        sortValue: (r) => r.status ?? "",
        render: (r) => status(r.status === "resolved" ? "Resolved" : "Open"),
      },
      {
        id: "createdAt",
        label: "Created",
        className: "min-w-[9rem]",
        sortValue: (r) => r.createdAt,
        render: (r) => <CellWrap>{formatDisplayDate(r.createdAt)}</CellWrap>,
      },
      {
        id: "deletedAt",
        label: "Deleted",
        className: "min-w-[9rem]",
        sortValue: (r) => r.deletedAt ?? "",
        render: (r) => <CellWrap>{formatDisplayDate(r.deletedAt)}</CellWrap>,
      },
      {
        id: "deletedByName",
        label: "Deleted by",
        className: "min-w-[8rem]",
        sortable: false,
        render: (r) => text(r.deletedByName),
      },
      {
        id: "expiresAt",
        label: "Expires",
        className: "min-w-[9rem]",
        sortValue: (r) => (r.deletedAt ? recycleBinExpiresAt(r.deletedAt).toISOString() : ""),
        render: (r) => (
          <CellWrap>
            {r.deletedAt ? formatDisplayDate(recycleBinExpiresAt(r.deletedAt).toISOString()) : "—"}
          </CellWrap>
        ),
      },
      {
        id: "daysRemaining",
        label: "Retention",
        className: "min-w-[9rem]",
        sortValue: (r) => (r.deletedAt ? recycleBinDaysRemaining(r.deletedAt, new Date()) : -999),
        render: (r) => {
          if (!r.deletedAt) return <CellWrap>—</CellWrap>;
          const days = recycleBinDaysRemaining(r.deletedAt, new Date());
          const label = describeRecycleBinDaysRemaining(days);
          return <StatusPill value={label} />;
        },
      },
    ],
  },
];
