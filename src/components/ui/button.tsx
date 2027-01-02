import { forwardRef, type ButtonHTMLAttributes } from "react";

/** One primary action per view; secondary for the rest; ghost for low-weight controls; destructive only for removal. */
const variants = {
  default: "bg-accent text-on-accent hover:bg-accent-strong",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-hover",
  outline: "border border-line bg-transparent text-ink-soft hover:bg-hover hover:text-ink",
  ghost: "text-ink-soft hover:bg-hover hover:text-ink",
  destructive: "border border-bad-line bg-bad-soft text-bad hover:border-bad",
} as const;

const sizes = {
  default: "h-10 px-4 text-sm sm:h-9",
  sm: "h-9 px-3 text-sm sm:h-8 sm:text-[13px]",
  xs: "h-8 px-2.5 text-xs sm:h-7 sm:px-2",
  icon: "h-9 w-9 p-0",
} as const;

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;

/** Same look for things that must be a link or a native button. */
export function buttonClass(variant: ButtonVariant = "default", size: ButtonSize = "default"): string {
  return [
    "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-50",
    variants[variant],
    sizes[size],
  ].join(" ");
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = "", variant = "default", size = "default", type = "button", ...props }, ref) => (
    <button ref={ref} type={type} className={`${buttonClass(variant, size)} ${className}`} {...props} />
  ),
);
Button.displayName = "Button";
