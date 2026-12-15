/**
 * The API, from the app's own server (the public site's pages: the plans on the pricing page, the legal texts'
 * versions, whether sign-up is open). Browsers reach the API at `/api/v1` on the app's origin through the ingress;
 * the server reaches it directly: `BOQLET_API_INTERNAL_URL` (the pilot: `http://boqlet-api:8080` on the ingress
 * network), else `API_PROXY_TARGET` (where a development server forwards `/api/v1`), else the local API in
 * development. A production server without either has no server-side path: the pages then say what they can't show.
 */
export function serverApiBase(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.BOQLET_API_INTERNAL_URL?.trim() || env.API_PROXY_TARGET?.trim() || (env.NODE_ENV === "production" ? "" : "http://localhost:8080");
  return value ? value.replace(/\/+$/, "") : null;
}

/**
 * `GET /api/v1{path}` without credentials (public endpoints only), its JSON or null when the API can't answer.
 * Kept by Next's data cache for `revalidate` seconds, so a busy page doesn't ask the API on every view; a slow API
 * is given up after 3 s and the page renders without the answer.
 */
export async function serverApiGet<T>(path: string, { revalidate = 300 }: { revalidate?: number } = {}): Promise<T | null> {
  const base = serverApiBase();
  if (!base) return null;
  try {
    const response = await fetch(`${base}/api/v1${path}`, {
      headers: { accept: "application/json" },
      next: { revalidate },
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}
