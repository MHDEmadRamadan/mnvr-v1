/**
 * Removes anything that could identify a device, a vehicle or a person from text before it is logged or reported.
 * It is meant to remove too much: a report without its number is still useful, a leaked IMEI cannot be taken back.
 * Patterns cannot recognise a person's name, so callers never pass record contents, only error messages.
 */
const MAX_LENGTH = 500;

const RULES: [RegExp, string][] = [
  // Signed tokens and the keys of Supabase, Sentry, GitHub and Vercel.
  [/eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, "[token]"],
  [/\b(?:sb_secret|sb_publishable|sbp|sntrys|sntryu|gh[pousr]|github_pat|vcp|vck)_[\w=+/-]+/g, "[token]"],
  [/\b(bearer|basic)\s+[^\s"',]+/gi, "$1 [token]"],
  [/\b(password|passwd|secret|token|api_?key|authorization)(["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}]+)/gi, "$1$2[removed]"],
  // Addresses: no sign-in part, and nothing after "?" or "#", where filters and searches are.
  [/\b([a-z][a-z\d+.-]*:\/\/)[^\s/@"']+@/gi, "$1"],
  [/((?:[a-z][a-z\d+.-]*:\/)?\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi, "$1"],
  [/[^\s@"'<>()=:,;/]+(?:@|%40)[^\s@"'<>(),;/]+/gi, "[email]"],
  // PostgreSQL repeats stored values: Key (imei)=(…), Failing row contains (…), or type uuid: "…".
  // Everything after the opening mark goes, because a value can hold brackets and quotes itself.
  [/(\)=|row contains )\([\s\S]*/g, "$1([removed])"],
  [/:\s*"[\s\S]*/g, ': "[removed]"'],
  // JavaScript repeats the start of a text that is not JSON.
  [/(Unexpected (?:token|non-whitespace|string|identifier)\b)[\s\S]*/g, "$1"],
  [/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi, "[id]"],
  // IMEI, SIM, phone, ticket and vehicle numbers, also with separators and in Arabic digits.
  [/\p{Nd}(?:[\s.\-/()_]{0,3}\p{Nd}){3,}/gu, "[number]"],
];

export function scrubText(value: string): string {
  // Cut first, generously, so that a huge message cannot make the patterns slow.
  let text = value.slice(0, MAX_LENGTH * 4);
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…` : text;
}

/** Keeps the path of an address. Used for file names, whose digits are needed to find the source. */
export function withoutQuery(address: string): string {
  return address.replace(/[?#].*$/, "").slice(0, MAX_LENGTH);
}

/** PostgreSQL and PostgREST codes such as 42501 or PGRST202. Anything else is not a code. */
export function errorCode(error: unknown): string | undefined {
  // Causes can form a circle, so the search ends after a few.
  for (let current = error, depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    const code = "code" in current ? current.code : undefined;
    if (typeof code === "string" && /^(?:[\dA-Z]{5}|PGRST[\dA-Z]{1,3})$/.test(code)) return code;
    current = "cause" in current ? current.cause : undefined;
  }
  return undefined;
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null && "message" in error) return String(error.message);
  return "Unknown error";
}

/** Supabase answers with plain objects. As an Error they show where in the app the failure was noticed. */
export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(errorMessage(error), { cause: error });
}
