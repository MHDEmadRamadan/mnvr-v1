import { errorCode, errorMessage, scrubText } from "@/lib/monitoring/scrub";

const MAX_CAUSES = 3;

/** An error as text: cleaned message, code and stack. Other properties, such as PostgreSQL's details, are left out. */
export function describeError(error: unknown, causes = MAX_CAUSES): string {
  const name = error instanceof Error ? error.name : "Error";
  const code = errorCode(error);
  const stack = error instanceof Error ? (error.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line)) : [];
  const lines = [`${scrubText(name)}: ${scrubText(errorMessage(error))}${code ? ` (${code})` : ""}`, ...stack];
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause !== undefined && causes > 0) lines.push(`Caused by ${describeError(cause, causes - 1)}`);
  return lines.join("\n");
}

const isErrorLike = (value: unknown) =>
  value instanceof Error || (typeof value === "object" && value !== null && "message" in value);

let cleaned = false;

/**
 * Next.js and the Supabase library print errors themselves, with the original message and every property.
 * Neither has a setting for it, so errors are cleaned on their way to the server's log. Plain text stays as it is.
 */
export function cleanConsoleErrors(target: Pick<Console, "error" | "warn"> = console): void {
  if (target === console) {
    if (cleaned || process.env.NODE_ENV !== "production") return;
    cleaned = true;
  }
  for (const method of ["error", "warn"] as const) {
    const print = target[method].bind(target);
    target[method] = (...values: unknown[]) => print(...values.map((value) => (isErrorLike(value) ? describeError(value) : value)));
  }
}
