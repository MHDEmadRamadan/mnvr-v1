import type { Issue } from "@/types/issue";

/** Why this user cannot edit the record, or null. The database enforces the same rule on save. */
export function editRefusal(
  issue: Pick<Issue, "createdById">,
  user: { isAdmin: boolean; userId: string | null | undefined },
): string | null {
  if (user.isAdmin) return null;
  if (!issue.createdById) {
    return "Only an Admin can edit this record, because its creator was not recorded.";
  }
  return issue.createdById === user.userId ? null : "You can only edit maintenance records you created.";
}
