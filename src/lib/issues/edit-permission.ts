import type { Issue } from "@/types/issue";
import { technicianEditEnd } from "@/lib/issues/lifecycle";

/** Why this user cannot edit the record, or null. The database enforces the same rules on save. */
export function editRefusal(
  issue: Pick<Issue, "createdById"> & Parameters<typeof technicianEditEnd>[0],
  user: { isAdmin: boolean; userId: string | null | undefined },
): string | null {
  if (user.isAdmin) return null;
  if (!issue.createdById) {
    return "Only an Admin can edit this record, because its creator was not recorded.";
  }
  if (issue.createdById !== user.userId) return "You can only edit maintenance records you created.";
  return technicianEditEnd(issue) === null
    ? "The editing time for this visit has ended. An Admin can allow editing for 24 hours."
    : null;
}
