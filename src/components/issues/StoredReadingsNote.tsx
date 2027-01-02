import type { Issue, SharedReadings } from "@/types/issue";
import { ISSUE_EXPORT_HEADERS } from "@/lib/issues/export-headers";
import { formatExportCell, NOT_RECORDED } from "@/lib/issues/export-pipeline";

const NOTES = [
  { key: "deviceStatusDescription", label: "Device status note" },
  { key: "hardwareDescription", label: "Hardware note" },
  { key: "storageDescription", label: "Storage note" },
  { key: "replacementsDescription", label: "Replacements note" },
] as const;

/** Notes that were typed with readings of an unknown visit. */
export function storedNotes(readings: SharedReadings): { label: string; value: string }[] {
  return NOTES.flatMap(({ key, label }) => (readings[key] ? [{ label, value: readings[key] }] : []));
}

/** Edit form: stored readings of an unknown visit, for reference. They are never copied into the fields. */
export function StoredReadingsNote({ issue }: { issue: Issue }) {
  if (!issue.unknownSections?.length || !issue.sharedReadings) return null;
  const stored = { ...issue, ...issue.sharedReadings, unknownSections: [] };
  const readings = Object.keys(issue.sharedReadings)
    .filter((key) => !NOTES.some((note) => note.key === key))
    .map((key) => ({ label: ISSUE_EXPORT_HEADERS[key] ?? key, value: String(formatExportCell(stored, key)) }))
    .filter(({ value }) => value !== "" && value !== NOT_RECORDED);
  const values = [...readings, ...storedNotes(issue.sharedReadings)];
  return (
    <section
      aria-label="Stored readings, visit unknown"
      className="mb-4 rounded-lg border border-warn-line bg-warn-soft p-4"
    >
      <h3 className="text-sm font-semibold text-warn">Stored readings, visit unknown</h3>
      <p className="mt-1 text-sm text-ink-soft">
        These values belong to one of this device&apos;s older visits, but we cannot tell which one. Enter a
        reading below only if you know it was taken on this visit.
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        {values.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="break-words font-medium text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
