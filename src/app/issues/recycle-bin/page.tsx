import type { Metadata } from "next";
import { Suspense } from "react";
import RecycleBinPageClient from "./RecycleBinPageClient";

export const metadata: Metadata = { title: "Recycle Bin" };

export default function RecycleBinPageRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-ink-muted">
          Loading recycle bin…
        </div>
      }
    >
      <RecycleBinPageClient />
    </Suspense>
  );
}
