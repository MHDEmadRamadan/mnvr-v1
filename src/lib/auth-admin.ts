import { getSupabaseAdminClient } from "@/lib/supabase-admin";

/**
 * Revoke all refresh tokens and sessions for a user by UUID.
 * Uses DB RPC — NOT auth.admin.signOut(), which expects a JWT (not user id).
 */
export async function invalidateAllUserSessions(userId: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.rpc("revoke_user_sessions", {
    target_user_id: userId,
  });
  if (error) throw new Error(error.message, { cause: error });
}

/**
 * Set a new password and revoke all sessions globally.
 * D-1: call adminRecordPasswordReset (admin-verified, audited, bumps
 * permissions_version) first; this function only performs the Auth-server steps.
 */
export async function resetUserPasswordAndInvalidateSessions(
  userId: string,
  password: string,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { error: passwordError } = await supabase.auth.admin.updateUserById(userId, {
    password,
  });
  if (passwordError) throw new Error(passwordError.message, { cause: passwordError });

  await invalidateAllUserSessions(userId);
}
