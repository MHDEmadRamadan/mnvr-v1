import type { ErrorEvent, ExhaustiveDataCollection } from "@sentry/core";
import { scrubText, withoutQuery } from "@/lib/monitoring/scrub";

/**
 * Where reports go. Not a secret: it only allows sending. Empty means nothing is sent and the Sentry code is not loaded.
 * It is always empty outside a Vercel preview, also when the variable is set for Production by mistake.
 * Production needs the owner's approval and a change to this line.
 */
export const SENTRY_DSN = process.env.APP_ENVIRONMENT === "preview" ? (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "") : "";

const TAGS = ["event", "route", "method", "status", "code"];
/** Stops one broken page or server from using up the monthly allowance. */
const MAX_REPORTS_PER_HOUR = 20;
const HOUR_MS = 3_600_000;

/**
 * Builds the report again from a short list of fields. Whatever a later Sentry version starts to collect
 * (user, cookies, headers, page address, clicks, variables) is left out unless it is added here.
 */
export function keepSafeFields(event: ErrorEvent): ErrorEvent {
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    // Without this, Sentry stores the address that a browser's report comes from.
    sdk: { ...event.sdk, settings: { infer_ip: "never" } },
    message: event.message && scrubText(event.message),
    tags: Object.fromEntries(
      TAGS.filter((tag) => event.tags?.[tag] !== undefined).map((tag) => [tag, event.tags![tag]]),
    ),
    exception: event.exception && {
      values: event.exception.values?.map(({ type, value, mechanism, stacktrace }) => ({
        type: type && scrubText(type),
        value: value && scrubText(value),
        mechanism: mechanism && { type: mechanism.type, handled: mechanism.handled },
        stacktrace: stacktrace && {
          frames: stacktrace.frames?.map((frame) => ({
            filename: frame.filename && withoutQuery(frame.filename),
            function: frame.function,
            lineno: frame.lineno,
            colno: frame.colno,
            in_app: frame.in_app,
          })),
        },
      })),
    },
  };
}

export function sentryOptions() {
  let sent = 0;
  let hourStarted = Date.now();
  return {
    dsn: SENTRY_DSN,
    environment: process.env.APP_ENVIRONMENT,
    release: process.env.APP_RELEASE || undefined,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    beforeSend(event: ErrorEvent): ErrorEvent | null {
      const fromExtension = event.exception?.values?.some((e) =>
        e.stacktrace?.frames?.some((f) => /^[a-z-]+-extension:/.test(f.filename ?? "")),
      );
      if (fromExtension) return null;
      if (Date.now() - hourStarted > HOUR_MS) {
        hourStarted = Date.now();
        sent = 0;
      }
      if (++sent > MAX_REPORTS_PER_HOUR) return null;
      return keepSafeFields(event);
    },
    // Every category is listed, so the type check fails when a new Sentry version adds one.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    } satisfies ExhaustiveDataCollection,
  };
}
