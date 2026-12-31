"use client";

import { useEffect } from "react";
import { reportBrowserError } from "@/lib/monitoring/report-browser";

/** Last resort, when the menu and layout themselves failed. The app's styles are not available here. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    if (typeof error === "object" && error !== null && "digest" in error) return;
    reportBrowserError("browser.layout", error);
  }, [error]);

  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <body style={{ fontFamily: "system-ui, sans-serif", maxWidth: "32rem", margin: "20vh auto", padding: "0 1rem" }}>
        <title>MNVR DevicePulse</title>
        <h1 style={{ fontSize: "1.25rem" }}>The app could not be shown</h1>
        <p>Saved records are not affected. If it happens again, tell an administrator what you were doing.</p>
        <button type="button" onClick={() => retry()} style={{ minHeight: "2.75rem", padding: "0 1rem", font: "inherit" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
