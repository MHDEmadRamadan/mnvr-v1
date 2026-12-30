import { sanitizeText } from "@/components/data-table/cells";
import { buildJiraTicketUrl, parseJiraTicketId } from "@/lib/jira-ticket";

type DeviceTicketsDisplayProps = {
  value: string | null | undefined;
  className?: string;
};

const ticketBadgeBase =
  "inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums";

const ticketBadgeLink = [
  ticketBadgeBase,
  "bg-accent-soft text-accent ring-1 ring-accent/30",
  "hover:bg-accent-soft hover:ring-accent/30",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 focus-visible:ring-offset-1",
  "no-underline",
].join(" ");

const ticketBadgePlain = [
  ticketBadgeBase,
  "bg-hover text-ink-soft ring-1 ring-line-strong",
].join(" ");

/** Renders a Jira ticket number as a compact badge link when configured, or plain badge for legacy values. */
export function DeviceTicketsDisplay({ value, className }: DeviceTicketsDisplayProps) {
  const raw = value?.trim() ?? "";
  if (!raw) {
    return <span className={["text-ink-faint", className ?? ""].join(" ")}>—</span>;
  }

  const ticketId = parseJiraTicketId(raw);
  const href = ticketId ? buildJiraTicketUrl(ticketId) : null;
  const label = ticketId ?? sanitizeText(raw);

  if (href && ticketId) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={`Open Jira ticket ${ticketId}`}
        className={[ticketBadgeLink, className ?? ""].join(" ")}
      >
        {ticketId}
      </a>
    );
  }

  return <span className={[ticketBadgePlain, className ?? ""].join(" ")}>{label}</span>;
}
