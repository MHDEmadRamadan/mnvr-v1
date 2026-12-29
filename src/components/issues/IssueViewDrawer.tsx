"use client";

import type { Issue, ReadingSection, SharedReadings } from "@/types/issue";
import { Sheet } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  BoolPill,
  EmptyCell,
  formatCount,
  formatDisplayDate,
  NotRecorded,
  ReplacementPill,
  RepeatCountBadge,
  sanitizeText,
  StatusPill,
  type StatusPillVariant,
} from "@/components/data-table/cells";
import { DeviceTicketsDisplay } from "@/components/issues/DeviceTicketsDisplay";
import { JordanReportLink } from "@/components/issues/JordanReportLink";
import { parseSafeJordanReportUrl } from "@/lib/jordan-report-url";
import { formatJordanTooltip } from "@/lib/issues/jordan-tooltip";
import {
  formatReplacementDbValueForDisplay,
  hasReplacementChange,
} from "@/lib/replacements-value-mapper";

type IssueViewDrawerProps = {
  open: boolean;
  issue: Issue | null;
  onClose: () => void;
  onEdit?: (issue: Issue) => void;
  onCopy?: (issue: Issue) => void;
};

function Field({
  label,
  children,
  span = 1,
}: {
  label: string;
  children: React.ReactNode;
  span?: 1 | 2;
}) {
  return (
    <div className={span === 2 ? "sm:col-span-2" : undefined}>
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
        {label}
      </dt>
      <dd className="mt-1 text-sm font-medium text-zinc-900 dark:text-zinc-50">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-200/80 bg-zinc-50/40 dark:border-zinc-800 dark:bg-zinc-900/30">
      <h3 className="border-b border-zinc-200/80 px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        {title}
      </h3>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 p-4 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

function DisplayText({ value }: { value: string | null | undefined }) {
  const t = sanitizeText(value);
  if (t === "—") return <EmptyCell />;
  return <span className="break-words">{t}</span>;
}

function StatusField({
  label,
  value,
  variant = "status",
}: {
  label: string;
  value: string | null | undefined;
  variant?: StatusPillVariant;
}) {
  const t = sanitizeText(value);
  return (
    <Field label={label}>
      {t === "—" ? <NotRecorded /> : <StatusPill value={t} variant={variant} />}
    </Field>
  );
}

function BoolField({
  label,
  value,
  dangerWhenFalse = false,
}: {
  label: string;
  value: boolean | null | undefined;
  dangerWhenFalse?: boolean;
}) {
  return (
    <Field label={label}>
      {value === null || value === undefined ? (
        <NotRecorded />
      ) : (
        <BoolPill value={value} dangerWhenFalse={dangerWhenFalse} />
      )}
    </Field>
  );
}

function TextReading({ value }: { value: string | null | undefined }) {
  return sanitizeText(value) === "—" ? <NotRecorded /> : <DisplayText value={value} />;
}

function CountReading({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <NotRecorded />;
  return <span className="font-mono tabular-nums">{formatCount(value)}</span>;
}

function JordanReportedHeaderBadge({ issue }: { issue: Issue }) {
  if (!issue.jordanReported) return null;

  const tip = formatJordanTooltip({
    jordanReported: true,
    jordanReviewedBy: issue.jordanReviewedBy,
    jordanReportedAt: issue.jordanReportedAt,
    jordanReportNote: issue.jordanReportNote,
  });

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-xs font-medium text-sky-800 ring-1 ring-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/35"
      title={tip}
      aria-label={tip?.replace(/\n/g, ", ")}
    >
      <span aria-hidden>🇯🇴</span>
      JO Reported
    </span>
  );
}

function JordanTeamCard({ issue }: { issue: Issue }) {
  const reported = Boolean(issue.jordanReported);
  const by = sanitizeText(issue.jordanReviewedBy);
  const note = issue.jordanReportNote?.trim();
  return (
    <section
      className={
        reported
          ? "rounded-xl border border-sky-500/30 bg-sky-500/[0.07] shadow-sm dark:border-sky-400/25 dark:bg-sky-400/10"
          : "rounded-xl border border-zinc-200/80 bg-zinc-50/40 dark:border-zinc-800 dark:bg-zinc-900/30"
      }
      aria-label="Reported to Jordan Team"
    >
      <h3 className="flex items-center gap-2 border-b border-sky-500/20 px-4 py-3 text-xs font-bold uppercase tracking-widest text-sky-800 dark:border-sky-400/20 dark:text-sky-300">
        <span className="text-base leading-none" aria-hidden>
          🇯🇴
        </span>
        <span className="flex flex-col gap-0.5 normal-case tracking-normal">
          <span className="text-[11px] font-bold uppercase tracking-widest">Reported to Jordan Team</span>
          <span className="text-[10px] font-medium normal-case tracking-normal text-sky-700/80 dark:text-sky-400/80">
            JO report status — whether this issue was sent to the Jordan team
          </span>
        </span>
      </h3>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 p-4 sm:grid-cols-2">
        <Field label="Report status">
          {reported ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-sky-800 dark:text-sky-300">
              <span aria-hidden>✓</span>
              Sent to Jordan Team
            </span>
          ) : (
            <span className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
              Not sent to Jordan Team
            </span>
          )}
        </Field>
        <Field label="Reviewed by">
          {by === "—" ? <EmptyCell /> : <span className="break-words">{by}</span>}
        </Field>
        <Field label="Report Date">
          {issue.jordanReportedAt ? (
            <span className="text-sm text-zinc-700 dark:text-zinc-300">
              {formatDisplayDate(issue.jordanReportedAt)}
            </span>
          ) : (
            <EmptyCell />
          )}
        </Field>
        <Field label="Report Note" span={2}>
          {note ? (
            <span className="whitespace-pre-wrap break-words text-sm font-medium text-zinc-900 dark:text-zinc-50">
              {note}
            </span>
          ) : (
            <EmptyCell />
          )}
        </Field>
        {reported && parseSafeJordanReportUrl(issue.jordanReportUrl) ? (
          <Field label="Jordan Report">
            <JordanReportLink value={issue.jordanReportUrl} label="Open Report" />
          </Field>
        ) : null}
      </dl>
    </section>
  );
}

function isInactiveIssueValue(value: string | null | undefined): boolean {
  const t = sanitizeText(value);
  if (t === "—") return true;
  return t.toLowerCase() === "no issue";
}

function IssueCategoryItem({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  const inactive = isInactiveIssueValue(value);
  const display = sanitizeText(value);
  return (
    <div
      className={
        inactive
          ? "rounded-lg border border-zinc-200/60 bg-zinc-50/50 px-3 py-2.5 dark:border-zinc-800/80 dark:bg-zinc-900/20"
          : "rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5 dark:border-amber-400/20 dark:bg-amber-400/10"
      }
    >
      <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
        {label}
      </p>
      <div className="mt-1.5">
        {display === "—" ? (
          <EmptyCell />
        ) : inactive ? (
          <span className="text-sm font-normal text-zinc-400 dark:text-zinc-500">{display}</span>
        ) : (
          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{display}</span>
        )}
      </div>
    </div>
  );
}

function IssueInformationSection({ issue }: { issue: Issue }) {
  return (
    <section className="rounded-xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950/40">
      <h3 className="border-b border-zinc-200/80 px-4 py-3 text-xs font-bold uppercase tracking-widest text-zinc-700 dark:border-zinc-800 dark:text-zinc-200">
        Issue Information
      </h3>
      <div className="space-y-3 p-4">
        <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/80 px-3 py-3 dark:border-zinc-800 dark:bg-zinc-900/40">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Issue Type
          </p>
          <div className="mt-1.5">
            {issue.issueType ? (
              <StatusPill value={sanitizeText(issue.issueType)} variant="issue" />
            ) : (
              <EmptyCell />
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <IssueCategoryItem label="Motherboard Issue" value={issue.motherboardIssue} />
          <IssueCategoryItem label="PMM Issue" value={issue.pmmIssue} />
          <IssueCategoryItem label="SSD Issue" value={issue.ssdIssue} />
          <IssueCategoryItem label="Other Issue" value={issue.otherIssue} />
        </div>
      </div>
    </section>
  );
}

function ReplacementField({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <Field label={label}>
      {value === null || value === undefined ? <NotRecorded /> : <ReplacementPill value={value} />}
    </Field>
  );
}

function ReplacementChangeField({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined) {
    return (
      <Field label={label}>
        <NotRecorded />
      </Field>
    );
  }
  if (!hasReplacementChange(value)) {
    return (
      <Field label={label}>
        <span className="text-xs font-normal text-zinc-400 dark:text-zinc-500">Not changed</span>
      </Field>
    );
  }
  const display = formatReplacementDbValueForDisplay(value);
  return (
    <Field label={label}>
      {display === "—" ? <EmptyCell /> : <span className="font-mono text-sm break-all">{display}</span>}
    </Field>
  );
}

function MetaItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-medium text-zinc-800 dark:text-zinc-100">{value}</p>
    </div>
  );
}

function IssueHeroHeader({ issue }: { issue: Issue }) {
  const description = sanitizeText(issue.description);

  return (
    <header className="space-y-4 rounded-xl border border-zinc-200/90 bg-gradient-to-b from-zinc-50 to-white p-4 shadow-sm dark:border-zinc-800 dark:from-zinc-900/80 dark:to-zinc-950">
      <div className="flex flex-wrap items-center gap-2">
        {issue.flespiStatus ? (
          <StatusPill value={sanitizeText(issue.flespiStatus)} variant="flespi" />
        ) : null}
        {issue.diskHealth !== null && issue.diskHealth !== undefined ? (
          <Badge variant={issue.diskHealth ? "success" : "danger"}>
            {issue.diskHealth ? "Disk healthy" : "Disk unhealthy"}
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-200/80 bg-white/80 px-3 py-2.5 dark:border-zinc-700/80 dark:bg-zinc-900/60">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Vehicle at this visit</p>
          <p className="mt-1 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {sanitizeText(issue.vehicleNumber) === "—" ? (
              <EmptyCell />
            ) : (
              issue.vehicleNumber
            )}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200/80 bg-white/80 px-3 py-2.5 dark:border-zinc-700/80 dark:bg-zinc-900/60">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">IMEI</p>
          <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {sanitizeText(issue.deviceImei) === "—" ? <EmptyCell /> : issue.deviceImei}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200/80 bg-white/80 px-3 py-2.5 dark:border-zinc-700/80 dark:bg-zinc-900/60">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Repeat Count</p>
          <div className="mt-1.5">
            <RepeatCountBadge count={issue.repeatCount ?? 1} />
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-zinc-200/80 bg-white/90 px-3 py-3 dark:border-zinc-700/80 dark:bg-zinc-900/50">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Description</p>
        {description === "—" ? (
          <p className="mt-1.5">
            <EmptyCell />
          </p>
        ) : (
          <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
            {issue.description}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetaItem
          label="Created by"
          value={sanitizeText(issue.createdByName) === "—" ? <EmptyCell /> : issue.createdByName}
        />
        <MetaItem label="Created" value={formatDisplayDate(issue.createdAt)} />
        <MetaItem
          label="Edited by"
          value={sanitizeText(issue.editedByName) === "—" ? <EmptyCell /> : issue.editedByName}
        />
        <MetaItem
          label="Edited"
          value={issue.editedAt ? formatDisplayDate(issue.editedAt) : <EmptyCell />}
        />
      </div>
    </header>
  );
}

/** The same fields serve a record's own readings and stored readings of an unknown visit. */
function StatusFields({ readings }: { readings: Issue | SharedReadings }) {
  return (
    <>
      <StatusField label="Flespi status" value={readings.flespiStatus} variant="flespi" />
      <StatusField label="Screen status" value={readings.screenStatus} variant="screen" />
      <StatusField label="Dot matrix status" value={readings.dotMatrixStatus} variant="dotmatrix" />
      <BoolField label="SSH status" value={readings.sshStatus} />
      <Field label="PMM software version">
        <TextReading value={readings.pmmSoftware} />
      </Field>
    </>
  );
}

function HardwareFields({ readings }: { readings: Issue | SharedReadings }) {
  return (
    <>
      <Field label="Motherboard type">
        <TextReading value={readings.motherboardType} />
      </Field>
      <Field label="PMM type">
        <TextReading value={readings.pmmType} />
      </Field>
    </>
  );
}

function StorageFields({ readings }: { readings: Issue | SharedReadings }) {
  return (
    <>
      <Field label="SSD type">
        <TextReading value={readings.ssdType} />
      </Field>
      <BoolField label="Disk health" value={readings.diskHealth} dangerWhenFalse />
      <Field label="Power on hours">
        <CountReading value={readings.powerOnHours} />
      </Field>
      <Field label="Power cycles">
        <CountReading value={readings.powerCycles} />
      </Field>
      <Field label="Power off count">
        <CountReading value={readings.powerOffCount} />
      </Field>
      <Field label="Lifetime">
        <CountReading value={readings.lifetime} />
      </Field>
      <Field label="SSD summary" span={2}>
        <TextReading value={readings.summarySsd} />
      </Field>
    </>
  );
}

function ReplacementFields({ readings }: { readings: Issue | SharedReadings }) {
  return (
    <>
      <BoolField label="Device changed" value={readings.deviceChanged} />
      <ReplacementField label="SSD replacement" value={readings.ssd} />
      <ReplacementField label="Motherboard replacement" value={readings.motherboard} />
      <BoolField label="PMM replaced" value={readings.pmmReplaced} />
      <ReplacementField label="SATA cable" value={readings.sataCable} />
      <ReplacementChangeField label="IMEI changed" value={readings.imeiChanged} />
      <ReplacementChangeField label="SIM changed" value={readings.simChanged} />
    </>
  );
}

function SharedReadingsBox({ issue }: { issue: Issue }) {
  const unknown = issue.unknownSections ?? [];
  const readings = issue.sharedReadings;
  if (unknown.length === 0 || !readings) return null;
  return (
    <section
      aria-label="Stored readings, visit unknown"
      className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4"
    >
      <h3 className="text-xs font-bold uppercase tracking-widest text-amber-800 dark:text-amber-300">
        Stored readings, visit unknown
      </h3>
      <p className="mt-1.5 text-sm text-zinc-700 dark:text-zinc-300">
        This device has several older visits but only one stored set of these readings. We cannot tell which
        visit they belong to.
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        {unknown.includes("deviceStatus") ? (
          <>
            <Field label="Software version">
              <TextReading value={readings.softwareVersion} />
            </Field>
            <StatusFields readings={readings} />
          </>
        ) : null}
        {unknown.includes("hardware") ? <HardwareFields readings={readings} /> : null}
        {unknown.includes("storage") ? <StorageFields readings={readings} /> : null}
        {unknown.includes("replacements") ? <ReplacementFields readings={readings} /> : null}
      </dl>
    </section>
  );
}

export function IssueViewDrawer({ open, issue, onClose, onEdit, onCopy }: IssueViewDrawerProps) {
  if (!issue) return null;

  const known = (section: ReadingSection) => !issue.unknownSections?.includes(section);
  const subtitle = [issue.vehicleNumber, issue.deviceImei].filter(Boolean).join(" · ") || undefined;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      wide
      title="Issue details"
      description={subtitle}
      titleAccessory={<JordanReportedHeaderBadge issue={issue} />}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {onCopy ? (
            <Button variant="secondary" onClick={() => onCopy(issue)}>
              Copy
            </Button>
          ) : null}
          {onEdit ? (
            <Button
              onClick={() => {
                onEdit(issue);
                onClose();
              }}
            >
              Edit issue
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        <IssueHeroHeader issue={issue} />

        <IssueInformationSection issue={issue} />

        <SharedReadingsBox issue={issue} />

        <Section title="Device Information">
          <Field label="Tickets">
            <DeviceTicketsDisplay value={issue.deviceTickets} />
          </Field>
          {known("deviceStatus") ? (
            <Field label="Software version">
              <TextReading value={issue.softwareVersion} />
            </Field>
          ) : null}
        </Section>

        {known("deviceStatus") ? (
          <Section title="Device Status">
            <StatusFields readings={issue} />
          </Section>
        ) : null}

        {known("hardware") ? (
          <Section title="Hardware Information">
            <HardwareFields readings={issue} />
          </Section>
        ) : null}

        {known("storage") ? (
          <Section title="Storage Information">
            <StorageFields readings={issue} />
          </Section>
        ) : null}

        {known("replacements") ? (
          <Section title="Replacement Information">
            <ReplacementFields readings={issue} />
          </Section>
        ) : null}

        <JordanTeamCard issue={issue} />
      </div>
    </Sheet>
  );
}
