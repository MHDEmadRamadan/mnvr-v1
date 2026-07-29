import { isValidAccessToken } from "@/lib/auth-token";

/** Build Authorization header from an async token getter. Throws if token is invalid. */
export async function buildAuthHeaders(
  getAccessToken: () => Promise<string | null>,
  extra?: Record<string, string>,
): Promise<HeadersInit> {
  const token = await getAccessToken();
  if (!isValidAccessToken(token)) {
    throw new Error("Not authenticated. Please sign in again.");
  }
  return { Authorization: `Bearer ${token}`, ...extra };
}
