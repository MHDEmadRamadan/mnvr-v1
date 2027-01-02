import { forwardRef, type InputHTMLAttributes } from "react";

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className = "", ...props }, ref) => (
    <input
      ref={ref}
      type="checkbox"
      className={[
        "h-4 w-4 shrink-0 rounded border-line-strong accent-accent",
        className,
      ].join(" ")}
      {...props}
    />
  ),
);
Checkbox.displayName = "Checkbox";
