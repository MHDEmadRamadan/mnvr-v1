"use client";

import { storedNotes } from "@/components/issues/StoredReadingsNote";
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
import { DeviceVisits, VisitLifecycle } from "@/components/issues/VisitLifecycle";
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
  /** Why this person cannot edit the record, or null. */
  refusal?: string | null;
  /** A lifecycle step was saved. */
  onChanged?: (message: string) => void;
  onOpenVisit?: (issue: Issue) => void;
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
      <dt className="text-xs text-ink-muted">
        {label}
      </dt>
      <dd className="mt-1 text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-subtle">
      <h3 className="border-b border-line px-4 py-2.5 text-sm font-semibold text-ink-muted">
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
      className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2 py-0.5 text-xs font-medium text-info ring-1 ring-info-line"
      title={tip}
      aria-label={tip?.replace(/\n/g, ", ")}
    >
      Reported to Jordan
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
          ? "rounded-lg border border-info-line bg-info-soft"
          : "rounded-lg border border-line bg-subtle"
      }
      aria-label="Reported to Jordan Team"
    >
      <h3 className="flex items-center gap-2 border-b border-info-line px-4 py-3 text-sm font-semibold text-info">
        Reported to Jordan team
      </h3>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 p-4 sm:grid-cols-2">
        <Field label="Report status">
          {reported ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-info">
              Sent to Jordan team
            </span>
          ) : (
            <span className="text-sm font-medium text-ink-muted">
              Not sent
            </span>
          )}
        </Field>
        <Field label="Reviewed by">
          {by === "—" ? <EmptyCell /> : <span className="break-words">{by}</span>}
        </Field>
        <Field label="Report date">
          {issue.jordanReportedAt ? (
            <span className="text-sm text-ink-soft">
              {formatDisplayDate(issue.jordanReportedAt)}
            </span>
          ) : (
            <EmptyCell />
          )}
        </Field>
        <Field label="Report note" span={2}>
          {note ? (
            <span className="whitespace-pre-wrap break-words text-sm font-medium text-ink">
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
          ? "rounded-lg border border-line bg-subtle px-3 py-2.5"
          : "rounded-lg border border-warn-line bg-warn-soft px-3 py-2.5"
      }
    >
      <p className="text-xs text-ink-muted">
        {label}
      </p>
      <div className="mt-1.5">
        {display === "—" ? (
          <EmptyCell />
        ) : inactive ? (
          <span className="text-sm font-normal text-ink-faint">{display}</span>
        ) : (
          <span className="text-sm font-semibold text-ink">{display}</span>
        )}
      </div>
    </div>
  );
}

function IssueInformationSection({ issue }: { issue: Issue }) {
  return (
    <section className="rounded-lg border border-line bg-surface">
      <h3 className="border-b border-line px-4 py-3 text-sm font-semibold text-ink-soft">
        Issue
      </h3>
      <div className="space-y-3 p-4">
        <div className="rounded-lg border border-line bg-subtle px-3 py-3">
          <p className="text-xs text-ink-muted">
            Issue type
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
          <IssueCategoryItem label="Motherboard" value={issue.motherboardIssue} />
          <IssueCategoryItem label="PMM" value={issue.pmmIssue} />
          <IssueCategoryItem label="SSD" value={issue.ssdIssue} />
          <IssueCategoryItem label="Other" value={issue.otherIssue} />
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
        <span className="text-xs font-normal text-ink-faint">Not changed</span>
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
      <p className="text-xs text-ink-muted">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-medium text-ink">{value}</p>
    </div>
  );
}

function IssueHeroHeader({ issue }: { issue: Issue }) {
  const description = sanitizeText(issue.description);

  return (
    <header className="space-y-4 rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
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
        <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
          <p className="text-xs text-ink-muted">Vehicle at this visit</p>
          <p className="mt-1 text-lg font-semibold tracking-tight text-ink">
            {sanitizeText(issue.vehicleNumber) === "—" ? (
              <EmptyCell />
            ) : (
              issue.vehicleNumber
            )}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
          <p className="text-xs text-ink-muted">IMEI</p>
          <p className="mt-1 break-all font-mono text-base font-semibold text-ink">
            {sanitizeText(issue.deviceImei) === "—" ? <EmptyCell /> : issue.deviceImei}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
          <p className="text-xs text-ink-muted">Repeat count</p>
          <div className="mt-1.5">
            <RepeatCountBadge count={issue.repeatCount ?? 1} />
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-surface px-3 py-3">
        <p className="text-xs text-ink-muted">Description</p>
        {description === "—" ? (
          <p className="mt-1.5">
            <EmptyCell />
          </p>
        ) : (
          <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">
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
      className="rounded-lg border border-warn-line bg-warn-soft p-4"
    >
      <h3 className="text-sm font-semibold text-warn">
        Stored readings, visit unknown
      </h3>
      <p className="mt-1.5 text-sm text-ink-soft">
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
        {storedNotes(readings).map(({ label, value }) => (
          <Field key={label} label={label} span={2}>
            <TextReading value={value} />
          </Field>
        ))}
      </dl>
    </section>
  );
}

export function IssueViewDrawer({ open, issue, onClose, onEdit, onCopy, refusal, onChanged, onOpenVisit }: IssueViewDrawerProps) {
  if (!issue) return null;

  const known = (section: ReadingSection) => !issue.unknownSections?.includes(section);
  const subtitle = [issue.vehicleNumber, issue.deviceImei].filter(Boolean).join(" · ") || undefined;

  return (
    <Sheet
      key={issue.id}
      open={open}
      onClose={onClose}
      wide
      title="Issue details"
      description={subtitle}
      titleAccessory={<JordanReportedHeaderBadge issue={issue} />}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {refusal && onEdit ? <p className="min-w-0 flex-1 basis-48 text-xs text-ink-muted">{refusal}</p> : null}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {onCopy ? (
            <Button variant="secondary" onClick={() => onCopy(issue)}>
              Copy
            </Button>
          ) : null}
          {onEdit && !refusal ? (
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
        <VisitLifecycle key={issue.id} issue={issue} onChanged={onChanged} />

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

        <DeviceVisits issue={issue} onOpen={onOpenVisit} />
      </div>
    </Sheet>
  );
}
