/** Validate and normalize the optional Jordan Team report/message URL. */

const MAX_URL_LENGTH = 2048;

/**
 * Returns a safe http(s) URL for storage/display, or null when blank/invalid.
 * Rejects javascript:, data:, and other non-http schemes.
 */
export function parseSafeJordanReportUrl(input: string | null | undefined): string | null {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_URL_LENGTH) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== "http:" && protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname) return null;

  return trimmed;
}

/** Empty/whitespace is valid (clears the field). Non-empty values must be http(s). */
export function isValidJordanReportUrlInput(input: string | null | undefined): boolean {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return true;
  return parseSafeJordanReportUrl(trimmed) !== null;
}

/** Trimmed URL for form/RPC payloads, or empty string when blank/invalid. */
export function normalizeJordanReportUrl(input: string | null | undefined): string {
  return parseSafeJordanReportUrl(input) ?? "";
}
