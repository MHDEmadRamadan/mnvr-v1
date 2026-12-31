import { NextResponse } from "next/server";
import { createSupabaseClientForUser } from "@/lib/auth-server";
import { reportServerError } from "@/lib/monitoring/report-server";
import type { ProfileRow } from "@/lib/profile-mapper";

/**
 * D-1: admin user-management writes run as the signed-in admin (their own JWT),
 * through database functions that re-verify the caller is an active admin.
 * The audit log therefore records the real admin, not the service role.
 */

type RpcError = { code?: string; message?: string } | null;

export class AdminRpcError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Map a database error from the D-1 functions to an HTTP status and message. */
export function mapAdminRpcError(error: RpcError): AdminRpcError {
  const raw = error?.message ?? "Request failed";
  const [prefix, ...rest] = raw.split(":");
  const detail = rest.length ? rest.join(":") : raw;
  if (prefix === "AUTH") return new AdminRpcError(detail, 401);
  if (prefix === "FORBIDDEN" || error?.code === "42501") return new AdminRpcError("Forbidden", 403);
  if (prefix === "NOT_FOUND") return new AdminRpcError(detail, 404);
  if (prefix === "VALIDATION") return new AdminRpcError(detail, 400);
  return new AdminRpcError(raw, 500, error?.code);
}

/** Refusals (4xx) are part of normal use. Only real failures are logged and reported. */
export function adminRpcErrorResponse(error: unknown, fallback: string, event: string, request: Request): NextResponse {
  if (!(error instanceof AdminRpcError) || error.status >= 500) reportServerError(event, error, request);
  if (error instanceof AdminRpcError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : fallback;
  return NextResponse.json({ error: message }, { status: 500 });
}

/** Database check that the caller is an active admin; throws AdminRpcError otherwise. */
export async function assertActiveAdminInDatabase(token: string): Promise<void> {
  const { error } = await createSupabaseClientForUser(token).rpc("admin_require_active_admin");
  if (error) throw mapAdminRpcError(error);
}

export async function adminCreateUserProfile(
  token: string,
  input: { userId: string; fullName: string; role: string },
): Promise<ProfileRow> {
  const { data, error } = await createSupabaseClientForUser(token).rpc("admin_create_user_profile", {
    p_user_id: input.userId,
    p_full_name: input.fullName,
    p_role: input.role,
  });
  if (error) throw mapAdminRpcError(error);
  return data as ProfileRow;
}

export type AdminUpdateUserResult = {
  profile: ProfileRow;
  role_changed: boolean;
  disabled_changed: boolean;
};

export async function adminUpdateUser(
  token: string,
  input: { userId: string; fullName?: string; role?: string; disabled?: boolean },
): Promise<AdminUpdateUserResult> {
  const { data, error } = await createSupabaseClientForUser(token).rpc("admin_update_user", {
    p_user_id: input.userId,
    p_full_name: input.fullName ?? null,
    p_role: input.role ?? null,
    p_disabled: input.disabled ?? null,
  });
  if (error) throw mapAdminRpcError(error);
  return data as AdminUpdateUserResult;
}

export async function adminRecordPasswordReset(token: string, userId: string): Promise<ProfileRow> {
  const { data, error } = await createSupabaseClientForUser(token).rpc("admin_record_password_reset", {
    p_user_id: userId,
  });
  if (error) throw mapAdminRpcError(error);
  return data as ProfileRow;
}
