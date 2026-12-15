import { headers } from "next/headers";
import { NONCE_HEADER } from "@/lib/csp";
import { analyticsConfig, type AnalyticsConfig } from "./config";

/**
 * Privacy-friendly page-view counting for the public pages (security.md "Web analytics"), only when the operator set
 * `BOQLET_ANALYTICS_SCRIPT_URL` and `BOQLET_ANALYTICS_DOMAIN` (read here, on the server, at request time).
 *
 * No consent banner is needed for it: a Plausible-compatible script sets no cookies and stores nothing on the device
 * (no localStorage, no fingerprint), so nothing is read from or written to the visitor's device (ePrivacy Art. 5(3)
 * doesn't apply), and it counts visits without personal data (the server keeps no IP addresses; it derives a daily
 * rotating, salted hash for unique counts). It is named in the privacy notice as an optional service.
 *
 * A server component: put it on public pages only (the marketing site), never in the signed-in app.
 */
export async function AnalyticsScript() {
  const config = analyticsConfig();
  if (!config) return null;
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return <AnalyticsTag config={config} nonce={nonce} />;
}

/** The tag itself, for a given configuration and the response's CSP nonce. */
export function AnalyticsTag({ config, nonce }: { config: AnalyticsConfig; nonce?: string }) {
  return <script defer data-domain={config.domain} src={config.src} nonce={nonce} data-testid="analytics-script" />;
}
