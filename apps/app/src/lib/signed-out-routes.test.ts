import { describe, expect, it } from "vitest";
import { isSignedOutRoute } from "./signed-out-routes";

describe("isSignedOutRoute (P66)", () => {
  it("the landing page, sign-in pages, legal texts and share links are signed-out routes", () => {
    for (const path of [
      "/",
      "/sign-in",
      "/sign-in/factor",
      "/sign-up",
      "/sign-up/",
      "/reset-password",
      "/invite/abc_DEF-123",
      "/session-conflict",
      "/sso/callback",
      "/privacy",
      "/terms",
      "/s/abc_DEF-123",
      "/en",
      "/de/pricing",
      "/fr/blog/some-post",
      "/hr/terms",
      "/site/it/contact",
      "/checkout",
      "/ifc-check",
      "/sr/ifc-check",
    ])
      expect(isSignedOutRoute(path), path).toBe(true);
  });

  it("the app's pages are not", () => {
    for (const path of ["/app", "/acme", "/acme/projects", "/s", "/s/abc/more", "/sign-inx", "/account", "/admin", "/help", "/onboarding", "/english", "/xx/pricing", "/site", null, undefined, ""])
      expect(isSignedOutRoute(path), String(path)).toBe(false);
  });
});
