import type { ReactNode } from "react";
import { parseSafeJordanReportUrl } from "@/lib/jordan-report-url";

type JordanReportLinkProps = {
  value: string | null | undefined;
  /** Visible link text. Table uses "Open"; drawer uses "Open Report". */
  label?: string;
  className?: string;
  empty?: ReactNode;
};

const linkClass = [
  "inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-xs font-medium",
  "bg-sky-500/10 text-sky-800 ring-1 ring-sky-500/20",
  "hover:bg-sky-500/15 hover:ring-sky-500/30",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 focus-visible:ring-offset-1",
  "dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
  "dark:hover:bg-sky-500/25 dark:focus-visible:ring-offset-zinc-950",
  "no-underline",
].join(" ");

/** Clickable Jordan report URL. Renders nothing useful when the value is missing or unsafe. */
export function JordanReportLink({
  value,
  label = "Open",
  className,
  empty = null,
}: JordanReportLinkProps) {
  const href = parseSafeJordanReportUrl(value);
  if (!href) return empty ? <>{empty}</> : null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Open Jordan report"
      className={[linkClass, className ?? ""].join(" ")}
    >
      {label}
    </a>
  );
}
