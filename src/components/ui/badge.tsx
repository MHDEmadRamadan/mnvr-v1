import type { ReactNode } from "react";

const variants = {
  default: "bg-hover text-ink-soft ring-line-strong",
  success: "bg-ok-soft text-ok ring-ok-line",
  warning: "bg-warn-soft text-warn ring-warn-line",
  danger: "bg-bad-soft text-bad ring-bad-line",
  outline: "bg-transparent text-ink-soft ring-line-strong",
} as const;

export function Badge({
  children,
  variant = "default",
  className = "",
}: {
  children: ReactNode;
  variant?: keyof typeof variants;
  className?: string;
}) {
  return (
    <span
      className={[
        "inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        variants[variant],
        className,
      ].join(" ")}
    >
      {children}
    </span>
  );
}
