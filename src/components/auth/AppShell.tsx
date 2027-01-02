"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname() || "/";

  if (pathname === "/login") {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen">
      <a
        href="#main"
        className="sr-only z-[70] rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
      >
        Skip to content
      </a>
      <div className="analytics-no-print contents">
        <Sidebar />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="analytics-no-print contents">
          <Header />
        </div>
        <main id="main" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-[1920px] flex-1 p-3 outline-none sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
