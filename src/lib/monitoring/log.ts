import { uncleanedPrint } from "@/lib/monitoring/clean-console";
import { errorCode, scrubText } from "@/lib/monitoring/scrub";

type Level = "info" | "warn" | "error";
type Fields = Record<string, string | number | boolean | undefined>;

/** Longer numbers could be an IMEI or a phone number. Durations, counts and status codes are shorter. */
const LARGEST_NUMBER = 999_999;

function safeValue(value: Fields[string]): Fields[string] {
  if (typeof value === "string") return scrubText(value);
  if (typeof value === "number" && Math.abs(value) > LARGEST_NUMBER) return "[number]";
  return value;
}

/** Vercel's own id of a request, which finds the matching request in its log screen. */
export function requestId(request: Request | undefined): string | undefined {
  const id = request?.headers.get("x-vercel-id") ?? "";
  return /^[a-z\d]+(?:::[a-z\d]+)*::[a-z\d]+-\d{13}-[a-f\d]+$/.test(id) ? id : undefined;
}

export function formatLog(level: Level, event: string, fields: Fields = {}, id?: string): string {
  const safe = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, key === "code" ? errorCode({ code: value }) : safeValue(value)]));
  return JSON.stringify({
    ...safe,
    time: new Date().toISOString(),
    level,
    event,
    requestId: id,
    environment: process.env.APP_ENVIRONMENT,
    release: process.env.APP_RELEASE,
  });
}

/** One line of JSON per event on the server, so that Vercel's log screen can search it. */
export function logEvent(level: Level, event: string, fields?: Fields, request?: Request): void {
  // Every field is cleaned above. Cleaning the finished line again would damage its time and release.
  uncleanedPrint(level)(formatLog(level, event, fields, requestId(request)));
}
