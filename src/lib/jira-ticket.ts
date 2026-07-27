/** Jira ticket parsing, validation, and URL building (env-driven). */

const JIRA_KEY_PATTERN = /IHD-(\d+)/i;

/** Base browse URL prefix, e.g. https://acacus.atlassian.net/browse/IHD- */
export function getJiraBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_JIRA_BASE_URL?.trim();
  return raw || null;
}

/**
 * Extract the numeric ticket ID from supported inputs:
 * - full URL (https://…/browse/IHD-25465)
 * - project key (IHD-25465)
 * - number only (25465)
 */
export function parseJiraTicketId(input: string | null | undefined): string | null {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) return trimmed;

  const keyOnly = trimmed.match(/^IHD-(\d+)$/i);
  if (keyOnly) return keyOnly[1];

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const pathMatch = new URL(trimmed).pathname.match(JIRA_KEY_PATTERN);
      if (pathMatch) return pathMatch[1];
    } catch {
      // fall through
    }
  }

  const embedded = trimmed.match(JIRA_KEY_PATTERN);
  if (embedded) return embedded[1];

  return null;
}

/** Numeric ticket ID for storage/display, or empty string when blank/invalid. */
export function normalizeJiraTicketId(input: string | null | undefined): string {
  return parseJiraTicketId(input) ?? "";
}

/** Display value: numeric ID when parseable, otherwise empty. */
export function formatJiraTicketDisplay(input: string | null | undefined): string {
  return normalizeJiraTicketId(input);
}

export function isValidJiraTicketInput(input: string | null | undefined): boolean {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return true;
  return parseJiraTicketId(trimmed) !== null;
}

/** Build browse URL from stored/display ticket id. Returns null when base URL or id missing. */
export function buildJiraTicketUrl(ticketId: string | null | undefined): string | null {
  const base = getJiraBaseUrl();
  const id = parseJiraTicketId(ticketId);
  if (!base || !id) return null;
  return `${base}${id}`;
}
