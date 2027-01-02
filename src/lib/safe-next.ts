/** Where to go after signing in. Only a path inside this app counts, so a crafted link cannot send someone elsewhere. */
export function safeNextPath(raw: string | null, fallback = "/issues"): string {
  if (!raw || !raw.startsWith("/") || /[\\\u0000-\u001f]/.test(raw)) return fallback;
  try {
    const url = new URL(raw, "https://app.invalid");
    if (url.origin !== "https://app.invalid" || url.pathname.startsWith("//") || url.pathname === "/login") return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
