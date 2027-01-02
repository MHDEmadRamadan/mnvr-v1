"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";
import { reportBrowserError } from "@/lib/monitoring/report-browser";

/** Shown inside the normal layout when a page breaks. The error's own text is not shown: it is for developers. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // An error with a digest happened on the server, which has reported it already.
    if (typeof error === "object" && error !== null && "digest" in error) return;
    reportBrowserError("browser.page", error);
  }, [error]);

  return (
    <StatusPage
      title="This page stopped working"
      actions={
        <>
          <Button onClick={() => retry()}>Try again</Button>
          <Link
            href="/issues"
            className="inline-flex h-9 items-center justify-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-subtle"
          >
            Go to Issues
          </Link>
        </>
      }
    >
      Saved records are not affected. Anything you had not saved yet may need to be entered again.
    </StatusPage>
  );
}
