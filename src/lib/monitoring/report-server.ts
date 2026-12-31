import { after } from "next/server";
import { logEvent } from "@/lib/monitoring/log";
import { errorCode, errorMessage, toError } from "@/lib/monitoring/scrub";
import { SENTRY_DSN } from "@/lib/monitoring/sentry-options";

type Tags = Record<string, string | undefined>;

async function send(error: unknown, tags: Tags): Promise<void> {
  if (!SENTRY_DSN) return;
  try {
    const { sendFromServer } = await import("@/lib/monitoring/sentry-server");
    await sendFromServer(error, tags);
  } catch {
    logEvent("warn", "monitoring.report-not-sent");
  }
}

/** Logs a failure that a route handler caught, and reports it to Sentry after the answer has been sent. */
export function reportServerError(event: string, error: unknown, request: Request): void {
  const code = errorCode(error);
  logEvent("error", event, { message: errorMessage(error), code, method: request.method }, request);
  if (!SENTRY_DSN) return;
  const failure = toError(error); // made here, while the stack still shows the caller
  after(() => send(failure, { event, code, method: request.method }));
}

/** For errors nobody caught. Next.js passes the route pattern, never the address with its search text. */
export async function reportUncaughtError(error: unknown, route: string, method: string): Promise<void> {
  const code = errorCode(error);
  logEvent("error", "server.uncaught", { message: errorMessage(error), code, route, method });
  await send(error, { event: "server.uncaught", code, route, method });
}
