"use client";

import { Suspense } from "react";
import RecycleBinPageClient from "./RecycleBinPageClient";

export default function RecycleBinPageRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-zinc-500">
          Loading recycle bin…
        </div>
      }
    >
      <RecycleBinPageClient />
    </Suspense>
  );
}
