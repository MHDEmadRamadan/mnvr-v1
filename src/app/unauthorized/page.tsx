"use client";

import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { StatusPage } from "@/components/ui/status-page";

export default function UnauthorizedPage() {
  const { profile } = useAuth();

  return (
    <StatusPage
      title="You don't have access to this page"
      actions={
        <Link
          href="/issues"
          className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-strong"
        >
          Go to Issues
        </Link>
      }
    >
      {profile
        ? `It is for Admins. You are signed in as ${profile.email ?? profile.fullName}.`
        : "It is for Admins."}
    </StatusPage>
  );
}
