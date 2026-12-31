type CheckResult = "ok" | "failed";

export type Health = {
  /** ok: everything works. degraded: only user management is unavailable. down: people cannot work. */
  status: "ok" | "degraded" | "down";
  checks: { database: CheckResult; signIn: CheckResult; userManagement: CheckResult };
};

type Settings = { url: string; anonKey: string; adminConfigured: boolean };

const TIMEOUT_MS = 3000;

async function passes(check: () => Promise<boolean>): Promise<CheckResult> {
  try {
    return (await check()) ? "ok" : "failed";
  } catch {
    return "failed";
  }
}

/** Asks Supabase two questions with the public key. It reads no records and changes nothing. */
export async function checkHealth({ url, anonKey, adminConfigured }: Settings, get: typeof fetch = fetch): Promise<Health> {
  const ask = (path: string) =>
    get(`${url}${path}`, { headers: { apikey: anonKey }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });

  const [database, signIn] = await Promise.all([
    passes(async () => {
      const response = await ask("/rest/v1/profiles?select=id&limit=0");
      if (response.ok) return true;
      // Visitors may not read this table. PostgreSQL itself gives that answer (42501), so it proves the database is up.
      const body = (await response.json()) as { code?: string };
      return body.code === "42501";
    }),
    passes(async () => (await ask("/auth/v1/health")).ok),
  ]);

  const checks: Health["checks"] = { database, signIn, userManagement: adminConfigured ? "ok" : "failed" };
  const down = database === "failed" || signIn === "failed";
  return { status: down ? "down" : adminConfigured ? "ok" : "degraded", checks };
}
