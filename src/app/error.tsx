"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";

/** Shown inside the normal layout when a page breaks. The error's own text is not shown: it is for developers. */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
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
