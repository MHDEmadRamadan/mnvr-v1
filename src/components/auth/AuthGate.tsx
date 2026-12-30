"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";

const PUBLIC_PATHS = new Set(["/login"]);
const UNAUTHORIZED_PATH = "/unauthorized";

function isAdminOnlyPath(pathname: string): boolean {
  return (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/reports") || // legacy bookmark; still admin-only before redirect
    pathname.startsWith("/analytics") ||
    pathname.startsWith("/issues/recycle-bin")
  );
}

type AuthGateProps = {
  children: ReactNode;
};

export function AuthGate({ children }: AuthGateProps) {
  const { loading, isAuthenticated, isAdmin, initError, retryInit, signOut } = useAuth();
  const pathname = usePathname() || "/";
  const router = useRouter();

  const isPublic = PUBLIC_PATHS.has(pathname);
  const isUnauthorizedPage = pathname === UNAUTHORIZED_PATH;
  const requiresAdmin = isAdminOnlyPath(pathname);

  useEffect(() => {
    if (loading || initError) return;

    if (!isAuthenticated && !isPublic) {
      router.replace(`/login?next=${encodeURIComponent(pathname + window.location.search)}`);
      return;
    }

    if (isAuthenticated && requiresAdmin && !isAdmin && !isUnauthorizedPage) {
      router.replace(UNAUTHORIZED_PATH);
    }
  }, [
    loading,
    initError,
    isAuthenticated,
    isAdmin,
    isPublic,
    requiresAdmin,
    isUnauthorizedPage,
    pathname,
    router,
  ]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <p className="text-sm text-ink-muted">Loading session…</p>
      </div>
    );
  }

  if (initError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-md rounded-lg border border-line bg-surface p-8 text-center">
          <h1 className="text-lg font-semibold text-ink">Session error</h1>
          <p className="mt-2 text-sm text-ink-soft">{initError}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Button type="button" onClick={retryInit}>
              Retry
            </Button>
            <Button type="button" variant="secondary" onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated && !isPublic) return null;
  if (isAuthenticated && requiresAdmin && !isAdmin && !isUnauthorizedPage) return null;

  return <>{children}</>;
}
