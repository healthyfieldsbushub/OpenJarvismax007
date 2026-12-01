/**
 * Builds request headers attaching an optional Firebase ID Bearer token if signed in.
 * Never throws when Google Sign-In is skipped or blocked — backend `requireFirebaseAuth`
 * verifies the `X-Owner-Session` header/cookie attached by `ownerFetch`.
 */
export async function buildOptionalAuthHeaders(
  getIdToken: () => Promise<string | null>,
  extra?: HeadersInit,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (extra) {
    if (extra instanceof Headers) {
      extra.forEach((v, k) => {
        headers[k] = v;
      });
    } else if (Array.isArray(extra)) {
      for (const [k, v] of extra) {
        headers[k] = v;
      }
    } else {
      Object.assign(headers, extra);
    }
  }
  try {
    const token = await getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Fall back gracefully to X-Owner-Session via ownerFetch
  }
  return headers;
}
