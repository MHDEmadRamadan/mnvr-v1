import { reportBrowserError } from "@/lib/monitoring/report-browser";

// Errors nobody caught. Those without an error object come from other sites' scripts and browser extensions.
window.addEventListener("error", (event) => {
  if (event.error) reportBrowserError("browser.uncaught", event.error);
});
window.addEventListener("unhandledrejection", (event) => {
  if (event.reason instanceof Error) reportBrowserError("browser.unhandled-promise", event.reason);
});
