import { errorCode, errorMessage, scrubText } from "@/lib/monitoring/scrub";

const MAX_DEPTH = 3;
const MAX_ITEMS = 20;
/** Global, because instrumentation and routes can each have their own copy of this file. */
const ORIGINAL = Symbol.for("devicepulse.console.original");

type Print = ((...values: unknown[]) => void) & { [ORIGINAL]?: Print };

/** A line of a stack: a place in a file, or one of JavaScript's own functions. */
const FRAME = /^\s+at (?:.*:\d+:\d+\)?|.*\((?:<anonymous>|native|index \d+)\)|<anonymous>)$/;

/** Line numbers and file names are needed here, so only what can't belong to them is removed. */
const cleanFrame = (line: string) => line.replace(/[^\s@/()]+@[^\s@/()]+\.[a-z]{2,}/gi, "[email]").replace(/\p{Nd}{9,}/gu, "[number]");

/** Cleans a text that can hold a stack. Lines between frames are cleaned together, because a stored value can span lines. */
function cleanText(text: string): string {
  const parts: string[] = [];
  let other: string[] = [];
  const flush = () => {
    if (other.length > 0) parts.push(scrubText(other.join("\n")));
    other = [];
  };
  for (const line of text.split("\n")) {
    if (!FRAME.test(line)) {
      other.push(line);
      continue;
    }
    flush();
    parts.push(cleanFrame(line));
  }
  flush();
  return parts.join("\n");
}

/** Node's own codes, such as ECONNREFUSED, ERR_INVALID_URL or UND_ERR_CONNECT_TIMEOUT. */
function systemCode(error: unknown): string | undefined {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return typeof code === "string" && /^(?:E[A-Z\d]{2,20}|(?:UND_)?ERR_[A-Z\d_]{1,60})$/.test(code) && !/\d{4}/.test(code) ? code : undefined;
}

/** The number that the browser gets instead of the message, which connects its error to this line. */
function digest(error: unknown): string | undefined {
  const value = typeof error === "object" && error !== null && "digest" in error ? error.digest : undefined;
  return typeof value === "string" && /^\d{1,10}(?:@E\d{1,5})?$/.test(value) ? `digest ${value}` : undefined;
}

/** An error as text: cleaned message, codes and stack. Other properties, such as PostgreSQL's details, are left out. */
export function describeError(error: unknown, depth = MAX_DEPTH): string {
  const name = error instanceof Error ? error.name : "Error";
  const message = errorMessage(error);
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  // The stack repeats the message, which can hold lines that look like frames.
  const start = stack.indexOf(message);
  const frames = (start < 0 ? stack : stack.slice(start + message.length)).split("\n").filter((line) => FRAME.test(line));
  const marks = [errorCode(error) ?? systemCode(error), digest(error)].filter(Boolean).join(", ");
  const lines = [`${scrubText(name)}: ${scrubText(message)}${marks ? ` (${marks})` : ""}`, ...frames.map(cleanFrame)];
  if (depth > 0) {
    if (error instanceof AggregateError) for (const one of error.errors.slice(0, 3)) lines.push(`One of: ${describeError(one, depth - 1)}`);
    if (error instanceof Error && error.cause !== undefined) lines.push(`Caused by ${describeError(error.cause, depth - 1)}`);
  }
  return lines.join("\n");
}

function cleanValue(value: unknown, depth = MAX_DEPTH): unknown {
  if (typeof value === "string") return cleanText(value);
  if (typeof value === "number" || typeof value === "bigint") return value > 999_999 || value < -999_999 ? "[number]" : value;
  if (typeof value !== "object" || value === null) return typeof value === "symbol" || typeof value === "function" ? `[${typeof value}]` : value;
  if (value instanceof Error || "message" in value) return describeError(value, depth);
  if (depth === 0) return "[…]";
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((item) => cleanValue(item, depth - 1));
  const prototype = Object.getPrototypeOf(value);
  // A request, a map or a buffer can hold anything and cannot be copied safely.
  if (prototype !== Object.prototype && prototype !== null) return "[object]";
  return Object.fromEntries(Object.entries(value).slice(0, MAX_ITEMS).map(([key, item]) => [scrubText(key), cleanValue(item, depth - 1)]));
}

/**
 * Next.js and the Supabase library print errors themselves, with the original message and every property.
 * Neither has a setting for it, so errors and warnings are cleaned on their way to the server's log.
 */
export function cleanConsoleErrors(target: Pick<Console, "error" | "warn"> = console): void {
  if (target === console && process.env.NODE_ENV !== "production") return;
  for (const method of ["error", "warn"] as const) {
    if ((target[method] as Print)[ORIGINAL]) continue;
    const original: Print = target[method].bind(target);
    const print: Print = (...values) => {
      let clean: unknown[];
      try {
        clean = values.map((value) => cleanValue(value));
      } catch {
        // Logging must never fail, and an uncleaned value must never be printed.
        clean = ["[a log line was left out because it could not be cleaned]"];
      }
      original(...clean);
    };
    print[ORIGINAL] = original;
    target[method] = print;
  }
}

/** For lines that are clean already. */
export function uncleanedPrint(level: "info" | "warn" | "error"): Print {
  const print: Print = console[level];
  return print[ORIGINAL] ?? print;
}
