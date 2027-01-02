import { redirect } from "next/navigation";

/** New visits are recorded in Issues. This address stays for old bookmarks. */
export default function NewVisitPage() {
  redirect("/issues");
}
