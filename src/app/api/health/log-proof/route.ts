// Temporary: proves on the hosted preview that an uncaught error is cleaned in the log. Removed in the next commit.
export const dynamic = "force-dynamic";

export function GET() {
  if (process.env.VERCEL_ENV !== "preview") return new Response(null, { status: 404 });
  const cause = Object.assign(new Error("Key (imei)=(356938035643809) already exists."), { code: "23505" });
  console.error("LOGPROOF nested", { error: new Error("imei 356938035643809") }, "text 356938035643809");
  throw new Error("LOGPROOF device 356938035643809 of planted.person@example.com", { cause });
}
