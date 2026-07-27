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
  "bg-blue-500/10 text-blue-700 ring-1 ring-blue-500/20",
  "hover:bg-blue-500/15 hover:ring-blue-500/30",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1",
  "dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30",
  "dark:hover:bg-blue-500/25 dark:focus-visible:ring-offset-zinc-950",
  "no-underline",
].join(" ");

const ticketBadgePlain = [
  ticketBadgeBase,
  "bg-zinc-500/10 text-zinc-700 ring-1 ring-zinc-500/15",
  "dark:bg-zinc-500/15 dark:text-zinc-300 dark:ring-zinc-500/25",
].join(" ");

/** Renders a Jira ticket number as a compact badge link when configured, or plain badge for legacy values. */
export function DeviceTicketsDisplay({ value, className }: DeviceTicketsDisplayProps) {
  const raw = value?.trim() ?? "";
  if (!raw) {
    return <span className={["text-zinc-400", className ?? ""].join(" ")}>—</span>;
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
