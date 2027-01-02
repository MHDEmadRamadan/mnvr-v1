import type { Metadata } from "next";
import Link from "next/link";
import { StatusPage } from "@/components/ui/status-page";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <StatusPage
      title="Page not found"
      actions={
        <Link
          href="/issues"
          className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-strong"
        >
          Go to Issues
        </Link>
      }
    >
      The address may be mistyped, or the page may have moved.
    </StatusPage>
  );
}
