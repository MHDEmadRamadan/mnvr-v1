import type { Metadata } from "next";
import { Suspense } from "react";
import IssuesPageClient from "./IssuesPageClient";

export const metadata: Metadata = { title: "Issues" };

export default function IssuesPageRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-ink-muted">
          Loading issues…
        </div>
      }
    >
      <IssuesPageClient />
    </Suspense>
  );
}
