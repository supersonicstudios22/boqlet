import { describe, expect, it } from "vitest";
import { paddleClient, returnPath, withParam } from "./paddle";

describe("Paddle.js settings (plans-and-limits.md \"Paddle\")", () => {
  it("is off without a client-side token, and the environment follows the setting or the token's prefix", () => {
    expect(paddleClient({})).toBeNull();
    expect(paddleClient({ BOQLET_PADDLE_CLIENT_TOKEN: "  " })).toBeNull();
    expect(paddleClient({ BOQLET_PADDLE_CLIENT_TOKEN: "bad token<script>" })).toBeNull();
    expect(paddleClient({ BOQLET_PADDLE_CLIENT_TOKEN: "test_abc123" })).toEqual({ token: "test_abc123", environment: "sandbox" });
    expect(paddleClient({ BOQLET_PADDLE_CLIENT_TOKEN: "live_abc123" })).toEqual({ token: "live_abc123", environment: "production" });
    expect(paddleClient({ BOQLET_PADDLE_CLIENT_TOKEN: "live_abc123", BOQLET_PADDLE_ENVIRONMENT: "sandbox" })!.environment).toBe("sandbox");
    expect(paddleClient({ BOQLET_PADDLE_CLIENT_TOKEN: "test_abc123", BOQLET_PADDLE_ENVIRONMENT: "production" })!.environment).toBe("production");
  });

  it("goes back only to a path on this app", () => {
    expect(returnPath("/acme/settings/billing")).toBe("/acme/settings/billing");
    expect(returnPath(["/acme/settings/billing?x=1", "/other"])).toBe("/acme/settings/billing?x=1");
    for (const bad of [undefined, "", "https://evil.example/", "//evil.example/", "/\\evil.example", "javascript:alert(1)", "/a\nb"]) {
      expect(returnPath(bad), String(bad)).toBe("/");
    }
  });

  it("adds the checkout notice to the return path, keeping its query", () => {
    expect(withParam("/acme/settings/billing", "checkout", "success")).toBe("/acme/settings/billing?checkout=success");
    expect(withParam("/acme/settings/billing?tab=x", "checkout", "success")).toBe("/acme/settings/billing?tab=x&checkout=success");
  });
});
