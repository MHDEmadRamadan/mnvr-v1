"use client";

import Link from "next/link";
import { useState } from "react";
import { useTheme } from "@/hooks/useTheme";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { BrandMark } from "@/components/layout/Brand";
import { PhoneMenu } from "@/components/layout/PhoneMenu";

/** Account bar. The page itself carries the title, so it is not repeated here. */
export function Header() {
  const { theme, toggleTheme, mounted } = useTheme();
  const { profile, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const themeLabel = !mounted ? "Change theme" : theme === "dark" ? "Use light theme" : "Use dark theme";

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    await signOut();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface">
      <div className="flex h-14 items-center gap-2 px-2 sm:px-6">
        <PhoneMenu />
        <Link href="/issues" className="flex items-center gap-2 text-sm font-semibold text-ink md:hidden">
          <BrandMark className="h-7 w-7" />
          DevicePulse
        </Link>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {profile ? (
            <Link href="/profile" className="hidden rounded-md px-2 py-1 text-right text-xs hover:bg-hover sm:block">
              <span className="block font-medium text-ink">{profile.fullName || profile.email}</span>
              <span className="block capitalize text-ink-muted">{profile.role}</span>
            </Link>
          ) : null}
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel} suppressHydrationWarning>
            <Icon name={mounted && theme === "dark" ? "sun" : "moon"} />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void handleSignOut()} disabled={signingOut}>
            <Icon name="signout" className="hidden h-4 w-4 sm:block" />
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
        </div>
      </div>
    </header>
  );
}
