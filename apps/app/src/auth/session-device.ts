import type { Schemas } from "@ifc-boq/api";

/**
 * What the takeover question calls the other session (review D-13): "Chrome on Windows" from the
 * browser and system the API read from its User-Agent, else the label the device sent.
 */
export function sessionDevice(
  t: (key: "client", values: { browser: string; os: string }) => string,
  session: Pick<Schemas["Session"], "deviceLabel" | "browser" | "os">,
): string {
  if (session.browser && session.os) return t("client", { browser: session.browser, os: session.os });
  return session.browser ?? session.os ?? session.deviceLabel;
}
