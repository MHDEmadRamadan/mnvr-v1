import type { ReactNode } from "react";

type Props = { title: string; children: ReactNode; actions?: ReactNode };

/** One look for every page that has nothing to show: not found, no access, something failed. */
export function StatusPage({ title, children, actions }: Props) {
  return (
    <div className="mx-auto mt-[10vh] w-full max-w-lg rounded-lg border border-line bg-surface p-8 text-center">
      <h1 className="text-lg font-semibold text-ink">{title}</h1>
      <div className="mt-2 text-sm text-ink-soft">{children}</div>
      {actions ? <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div> : null}
    </div>
  );
}
