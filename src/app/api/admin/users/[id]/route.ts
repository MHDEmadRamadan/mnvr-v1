import { NextResponse } from "next/server";
import { requireAdminServiceConfigured } from "@/lib/admin-api";
import { adminRpcErrorResponse, adminUpdateUser } from "@/lib/admin-user-rpc";
import { invalidateAllUserSessions } from "@/lib/auth-admin";
import { getBearerToken, requireAdmin, unauthorizedResponse } from "@/lib/auth-server";
import { reportServerError } from "@/lib/monitoring/report-server";
import { mapProfileRow, mapProfileToApi, PROFILE_SELECT, type ProfileRow } from "@/lib/profile-mapper";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";
import type { UpdateUserInput } from "@/types/auth";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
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

  let body: UpdateUserInput;
  try {
    body = (await request.json()) as UpdateUserInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  // null would leave the profile disabled but still lift the sign-in ban below.
  if (body?.disabled !== undefined && typeof body?.disabled !== "boolean") {
    return NextResponse.json({ error: "disabled must be true or false" }, { status: 400 });
  }

  try {
    // D-1: the profile change runs as the signed-in admin through a database
    // function that re-verifies they are an active admin. The
    // profiles_bump_permissions_version trigger bumps permissions_version when
    // role or disabled status changes, and the audit log records the admin.
    const result = await adminUpdateUser(token, {
      userId: id,
      fullName: body.fullName,
      role: body.role,
      disabled: body.disabled,
    });

    const roleChanged = result.role_changed;
    // Also when the user was already disabled, so a retry after a failure still ends their sessions.
    const shouldInvalidateSessions = roleChanged || body.disabled === true;

    const supabase = getSupabaseAdminClient();

    if (body.disabled !== undefined) {
      const banDuration = body.disabled ? "876000h" : "none";
      const { error: authError } = await supabase.auth.admin.updateUserById(id, {
        ban_duration: banDuration,
      });
      if (authError) {
        reportServerError("users.update-sign-in", authError, request);
        return NextResponse.json({ error: authError.message }, { status: 500 });
      }
    }

    if (shouldInvalidateSessions) {
      try {
        await invalidateAllUserSessions(id);
      } catch (invalidateError) {
        reportServerError("users.end-sessions", invalidateError, request);
        const message =
          invalidateError instanceof Error ? invalidateError.message : "Failed to revoke sessions";
        return NextResponse.json({ error: message }, { status: 500 });
      }
    }

    const { data: refreshed, error: refreshError } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT)
      .eq("id", id)
      .maybeSingle();

    if (refreshError) {
      reportServerError("users.update-reload", refreshError, request);
      return NextResponse.json({ error: refreshError.message }, { status: 500 });
    }

    const finalRow = (refreshed as ProfileRow | null) ?? result.profile;
    const finalProfile = mapProfileRow(finalRow);

    return NextResponse.json({
      user: mapProfileToApi(finalProfile),
      sessionsInvalidated: shouldInvalidateSessions,
      message: shouldInvalidateSessions
        ? "User updated. All active sessions have been revoked."
        : undefined,
    });
  } catch (error) {
    return adminRpcErrorResponse(error, "Failed to update user", "users.update", request);
  }
}
