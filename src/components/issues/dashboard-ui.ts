/** Shared surfaces and controls. Colours come from the tokens in globals.css. */
import { buttonClass } from "@/components/ui/button";

export const dashboardPanel = "rounded-lg border border-line bg-surface";

export const dashboardInput =
  "w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-base text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:bg-subtle disabled:text-ink-muted sm:text-sm";

export const dashboardSelect = `${dashboardInput} cursor-pointer`;

export const dashboardBtnSecondary = buttonClass("secondary", "sm");

export const dashboardBtnPrimary = buttonClass("default");
