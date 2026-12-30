"use client";

import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
export default function UnauthorizedPage() {
  const { profile } = useAuth();

  return (
    <div className="mx-auto max-w-lg rounded-lg border border-line bg-surface p-8 text-center">
      <div className="text-4xl">403</div>
      <h1 className="mt-2 text-lg font-semibold text-ink">Access denied</h1>
      <p className="mt-2 text-sm text-ink-soft">
        {profile
          ? `Your account (${profile.email ?? profile.fullName}) does not have permission to view this page.`
          : "You do not have permission to view this page."}
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link
          href="/issues"
          className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-strong"
        >
          Go to Issues
        </Link>
      </div>
    </div>
  );
}
