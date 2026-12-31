import { NextResponse } from "next/server";
import { requireAdminServiceConfigured } from "@/lib/admin-api";
import { adminRecordPasswordReset, adminRpcErrorResponse } from "@/lib/admin-user-rpc";
import { resetUserPasswordAndInvalidateSessions } from "@/lib/auth-admin";
import { getBearerToken, requireAdmin, unauthorizedResponse } from "@/lib/auth-server";
import { validatePasswordStrength } from "@/lib/auth-validation";
import { reportServerError } from "@/lib/monitoring/report-server";
import { mapProfileRow, mapProfileToApi, PROFILE_SELECT, type ProfileRow } from "@/lib/profile-mapper";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";
import type { ResetUserPasswordInput } from "@/types/auth";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const token = getBearerToken(request);
  if (!token) {
    return unauthorizedResponse("Invalid or missing access token.");
  }

  const admin = await requireAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const configError = requireAdminServiceConfigured(request);
  if (configError) return configError;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: "User id is required" }, { status: 400 });
  }

  let body: ResetUserPasswordInput;
  try {
    body = (await request.json()) as ResetUserPasswordInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const password = body.password?.trim() ?? "";
  const validationError = validatePasswordStrength(password);
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }

  try {
    // D-1: the database re-verifies the caller is an active admin, checks the
    // user exists and records the reset (permissions_version bump) as the admin,
    // before the service role sets the new password and revokes sessions.
    await adminRecordPasswordReset(token, id);

    await resetUserPasswordAndInvalidateSessions(id, password);

    const supabase = getSupabaseAdminClient();

    const { data: refreshed, error: refreshError } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT)
      .eq("id", id)
      .maybeSingle();

    if (refreshError) {
      reportServerError("users.reset-password-reload", refreshError, request);
      return NextResponse.json({ error: refreshError.message }, { status: 500 });
    }

    return NextResponse.json({
      user: refreshed ? mapProfileToApi(mapProfileRow(refreshed as ProfileRow)) : null,
      message: "Password reset. All active sessions for this user have been revoked.",
    });
  } catch (error) {
    return adminRpcErrorResponse(error, "Failed to reset password", "users.reset-password", request);
  }
}
