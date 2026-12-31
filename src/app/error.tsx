"use client";

import { useEffect } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { reportBrowserError } from "@/lib/monitoring/report-browser";

/** Shown in place of a page that failed. The menu stays usable. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // An error with a digest happened on the server, which has reported it already.
    if (typeof error === "object" && error !== null && "digest" in error) return;
    reportBrowserError("browser.page", error);
  }, [error]);

  return (
    <Alert title="This page could not be shown" action={<Button variant="secondary" onClick={() => retry()}>Try again</Button>}>
      Saved records are not affected. If it happens again, tell an administrator what you were doing.
    </Alert>
  );
}
