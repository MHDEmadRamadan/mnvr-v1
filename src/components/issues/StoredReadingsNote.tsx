import type { Issue } from "@/types/issue";
import { formatExportCell, ISSUE_EXPORT_HEADERS, NOT_RECORDED } from "@/lib/issues/export-pipeline";

/** Edit form: stored readings of an unknown visit, for reference. They are never copied into the fields. */
export function StoredReadingsNote({ issue }: { issue: Issue }) {
  if (!issue.unknownSections?.length || !issue.sharedReadings) return null;
  const stored = { ...issue, ...issue.sharedReadings, unknownSections: [] };
  const values = Object.keys(issue.sharedReadings)
    .map((key) => ({ label: ISSUE_EXPORT_HEADERS[key] ?? key, value: String(formatExportCell(stored, key)) }))
    .filter(({ value }) => value !== "" && value !== NOT_RECORDED);
  return (
    <section
      aria-label="Stored readings, visit unknown"
      className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4"
    >
      <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">Stored readings, visit unknown</h3>
      <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
        These values belong to one of this device&apos;s older visits, but we cannot tell which one. Enter a
        reading below only if you know it was taken on this visit.
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        {values.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
            <dd className="break-words font-medium text-zinc-800 dark:text-zinc-200">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
