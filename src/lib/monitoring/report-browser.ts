import { errorCode } from "@/lib/monitoring/scrub";
import { SENTRY_DSN } from "@/lib/monitoring/sentry-options";

/** Reports a failure in the browser. Sentry's code is downloaded only when the first error happens. */
export function reportBrowserError(event: string, error: unknown): void {
  if (!SENTRY_DSN || typeof window === "undefined" || !navigator.onLine) return;
  import("@/lib/monitoring/sentry-browser")
    .then(({ sendFromBrowser }) => sendFromBrowser(event, error, errorCode(error)))
    .catch(() => {
      // Reporting must never cause a second error.
    });
}
