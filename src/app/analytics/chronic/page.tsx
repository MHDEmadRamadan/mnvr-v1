import { redirect } from "next/navigation";

/** Legacy Chronic stub → Reliability & Chronic module. */
export default function ChronicPage() {
  redirect("/analytics/reliability");
}
