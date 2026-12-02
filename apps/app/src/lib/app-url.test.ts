import { describe, expect, it } from "vitest";
import { appUrl } from "./app-url";

/** P58 (G-045): the landing page's canonical URL and Open Graph image take their origin from `BOQLET_APP_URL`. */
describe("appUrl", () => {
  it("is the configured origin, without a path or a trailing slash", () => {
    expect(appUrl({ BOQLET_APP_URL: "https://booqlet.com", NODE_ENV: "production" })?.href).toBe("https://booqlet.com/");
    expect(appUrl({ BOQLET_APP_URL: " https://example.org/app/ ", NODE_ENV: "production" })?.href).toBe("https://example.org/");
  });
  it("defaults to the local app in development, and to none in production", () => {
    expect(appUrl({ NODE_ENV: "development" })?.href).toBe("http://localhost:3000/");
    expect(appUrl({ NODE_ENV: "production" })).toBeUndefined();
    expect(appUrl({ BOQLET_APP_URL: "", NODE_ENV: "production" })).toBeUndefined();
  });
  it("ignores a value that isn't an http(s) URL", () => {
    expect(appUrl({ BOQLET_APP_URL: "booqlet.com", NODE_ENV: "production" })).toBeUndefined();
    expect(appUrl({ BOQLET_APP_URL: "javascript:alert(1)", NODE_ENV: "production" })).toBeUndefined();
  });
});
