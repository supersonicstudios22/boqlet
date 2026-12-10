/**
 * The app's public origin, `BOQLET_APP_URL` (the value the API checks as the one allowed Origin), read on the server
 * at run time: the base of the landing page's canonical URL and its Open Graph image (P58, G-045). In development it
 * defaults to the local app (as the API's own default does); a production server without it names no origin.
 */
export function appUrl(env: Record<string, string | undefined> = process.env): URL | undefined {
  const value = env.BOQLET_APP_URL?.trim() || (env.NODE_ENV === "production" ? undefined : "http://localhost:3000");
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? new URL(url.origin) : undefined;
  } catch {
    return undefined;
  }
}
