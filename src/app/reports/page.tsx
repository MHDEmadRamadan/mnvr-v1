import { redirect } from "next/navigation";

/** Legacy Reports section — removed; bookmarks land on Command Center. */
export default function ReportsPage() {
  redirect("/analytics/command-center");
}
