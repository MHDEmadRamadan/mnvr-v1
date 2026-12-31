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
  // Up to the last bracket, because a value can hold brackets itself.
  [/(\)=|row contains )\([\s\S]*\)/g, "$1([removed])"],
  [/:\s*"[^"]*"?/g, ': "[removed]"'],
  [/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi, "[id]"],
  // IMEI, SIM, phone, ticket and vehicle numbers, also with separators and in Arabic digits.
  [/\p{Nd}(?:[ .\-/]?\p{Nd}){3,}/gu, "[number]"],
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
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return typeof code === "string" && /^(?:[\dA-Z]{5}|PGRST[\dA-Z]{1,3})$/.test(code) ? code : undefined;
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null && "message" in error) return String(error.message);
  return "Unknown error";
}
