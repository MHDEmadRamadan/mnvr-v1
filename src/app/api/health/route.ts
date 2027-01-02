import { NextResponse } from "next/server";
import { checkHealth, type Health } from "@/lib/monitoring/health";
import { logEvent } from "@/lib/monitoring/log";
import { isSupabaseAdminConfigured } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

/** Anyone can call this address, so repeated calls share one answer instead of each asking Supabase. */
const REUSE_MS = 15_000;
let latest: { at: number; result: Promise<Health> } | null = null;

async function measure(): Promise<Health> {
  const started = Date.now();
  const health = await checkHealth({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    adminConfigured: isSupabaseAdminConfigured(),
  });
  if (health.status !== "ok") {
    logEvent(health.status === "down" ? "error" : "warn", "health.check", {
      status: health.status,
      ...health.checks,
      durationMs: Date.now() - started,
    });
  }
  return health;
}

/** For an uptime monitor: 200 when people can work, 503 when the database or sign-in does not answer. */
export async function GET() {
  if (!latest || Date.now() - latest.at > REUSE_MS) latest = { at: Date.now(), result: measure() };
  const health = await latest.result;
  return NextResponse.json(health, {
    status: health.status === "down" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
