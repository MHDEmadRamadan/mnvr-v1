import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { requireAdminServiceConfigured } from "@/lib/admin-api";
import {
  adminCreateUserProfile,
  adminRpcErrorResponse,
  assertActiveAdminInDatabase,
} from "@/lib/admin-user-rpc";
import { getBearerToken, requireAdmin, unauthorizedResponse } from "@/lib/auth-server";
import { validatePasswordStrength } from "@/lib/auth-validation";
import { reportServerError } from "@/lib/monitoring/report-server";
import { mapProfileRow, mapProfileToApi, PROFILE_SELECT, type ProfileRow } from "@/lib/profile-mapper";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";
import type { CreateUserInput, UserRole } from "@/types/auth";

export async function GET(request: Request) {
  if (!getBearerToken(request)) {
    return unauthorizedResponse("Invalid or missing access token.");
  }

  const admin = await requireAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const configError = requireAdminServiceConfigured(request);
  if (configError) return configError;

  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT)
      .order("created_at", { ascending: false });

    if (error) {
      reportServerError("users.list", error, request);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      users: (data as ProfileRow[]).map((row) => mapProfileToApi(mapProfileRow(row))),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load users";
    reportServerError("users.list", error, request);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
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

  let body: CreateUserInput;
  try {
    body = (await request.json()) as CreateUserInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const email = body.email?.trim().toLowerCase();
  const password = body.password?.trim();
  const fullName = body.fullName?.trim() ?? "";
  const role: UserRole = body.role === "admin" ? "admin" : "user";

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    return NextResponse.json({ error: passwordError }, { status: 400 });
  }

  try {
    // D-1: the database re-verifies the caller is an active admin before the
    // service role is used to create the login.
    await assertActiveAdminInDatabase(token);

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    // The sign-in service itself failed. Refusals, such as an address that is already used, come after this.
    if (isAuthRetryableFetchError(error) || (error?.status ?? 0) >= 500) {
      reportServerError("users.create", error, request);
      return NextResponse.json({ error: "The sign-in service did not answer. Try again." }, { status: 503 });
    }

    if (error || !data.user) {
      return NextResponse.json({ error: error?.message ?? "Failed to create user" }, { status: 400 });
    }

    // Name and role are set by the admin's own request, so the audit log
    // records the real admin. Email is taken from auth.users by the database.
    const profileRow = await adminCreateUserProfile(token, {
      userId: data.user.id,
      fullName,
      role,
    });

    return NextResponse.json({ user: mapProfileToApi(mapProfileRow(profileRow)) });
  } catch (error) {
    return adminRpcErrorResponse(error, "Failed to create user", "users.create", request);
  }
}
