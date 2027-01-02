import { forwardRef, type ButtonHTMLAttributes } from "react";

const base =
  "inline-flex h-9 sm:h-7 shrink-0 items-center justify-center rounded-md px-2 text-xs font-medium leading-none transition-colors disabled:pointer-events-none disabled:opacity-50";

const variants = {
  secondary: [
    base,
    "border border-line bg-surface text-ink-soft",
    "hover:border-line-strong hover:bg-hover hover:text-ink",
  ].join(" "),
  destructive: [
    base,
    "border border-bad-line bg-bad-soft text-bad",
    "hover:border-bad",
  ].join(" "),
} as const;

export type TableActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants;
};

export const TableActionButton = forwardRef<HTMLButtonElement, TableActionButtonProps>(
  ({ className = "", variant = "secondary", type = "button", ...props }, ref) => (
    <button ref={ref} type={type} className={[variants[variant], className].join(" ")} {...props} />
  ),
);
TableActionButton.displayName = "TableActionButton";

type TableRowActionsProps = {
  children: React.ReactNode;
  className?: string;
};

/** Flex container for sticky Actions column. */
export function TableRowActions({ children, className = "" }: TableRowActionsProps) {
  return (
    <div
      className={[
        "flex gap-1.5 max-sm:[&>button]:flex-1 sm:flex-nowrap sm:items-center sm:justify-end",
        className,
      ].join(" ")}
      role="group"
      aria-label="Row actions"
    >
      {children}
    </div>
  );
}
