/** Shared native tooltip text for Jordan-reported issues. Returns undefined when not reported. */

export type JordanTooltipFields = {
  jordanReported?: boolean | null;
  jordanReviewedBy?: string | null;
  jordanReportedAt?: string | null;
  jordanReportNote?: string | null;
};

function formatTooltipDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatJordanTooltip(fields: JordanTooltipFields): string | undefined {
  if (!fields.jordanReported) return undefined;
  const by = fields.jordanReviewedBy?.trim() || "—";
  const when = formatTooltipDate(fields.jordanReportedAt);
  const note = fields.jordanReportNote?.trim() || "—";
  return [
    "🇯🇴 Jordan Reported",
    `Reported By: ${by}`,
    `Report Date: ${when}`,
    `Jordan Report Note: ${note}`,
  ].join("\n");
}
