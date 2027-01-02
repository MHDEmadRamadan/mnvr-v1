/** Product mark and name: a pulse line on the accent colour. */
export function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-lg bg-accent text-on-accent ${className}`} aria-hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-[62%] w-[62%]">
        <path d="M2.5 12.5h4l3-7 4.5 13 3-6h4.5" />
      </svg>
    </span>
  );
}

export function BrandName() {
  return (
    <span className="min-w-0 leading-tight">
      <span className="block truncate text-sm font-semibold text-ink">DevicePulse</span>
      <span className="block truncate text-xs text-ink-muted">MNVR maintenance</span>
    </span>
  );
}
