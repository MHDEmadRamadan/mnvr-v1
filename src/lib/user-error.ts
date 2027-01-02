import { reportBrowserError } from "@/lib/monitoring/report-browser";

/**
 * Turns whatever was thrown into a sentence a technician can act on.
 * Messages the database wrote for people (validation, permission reasons) pass through unchanged.
 */
const RULES: [RegExp, string][] = [
  [/failed to fetch|networkerror|network request failed|load failed|fetch failed/i, "Could not reach the server. Check your connection, then try again."],
  [/jwt expired|invalid jwt|jwserror|refresh token/i, "Your session has ended. Sign in again to continue."],
  [/row-level security|permission denied for|insufficient_privilege/i, "Your account is not allowed to do this."],
  [/statement timeout|canceling statement/i, "The server took too long. Narrow the filters, then try again."],
  [/^request failed \(5\d\d\)$|internal server error/i, "The server had a problem. Try again in a moment."],
  [/^failed to load [a-z ]+$/i, "Try again in a moment."],
  [/duplicate key value/i, "A record with these details already exists."],
];

/** A person cannot fix these: they mean a mistake in the app or a slow database. */
const WORTH_REPORTING = /row-level security|permission denied for|statement timeout|canceling statement/i;

const TECHNICAL =
  /violates .*constraint|syntax error|(relation|column|function) .* does not exist|schema cache|invalid input syntax|unexpected token|cannot read propert|is not a function|supabase/i;

export function toUserMessage(error: unknown, fallback = "Something went wrong. Try again."): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const message = raw.trim();
  if (!message) return fallback;
  if (WORTH_REPORTING.test(message) || TECHNICAL.test(message)) reportBrowserError("browser.handled", error);
  for (const [pattern, text] of RULES) if (pattern.test(message)) return text;
  return TECHNICAL.test(message) ? fallback : message;
}
