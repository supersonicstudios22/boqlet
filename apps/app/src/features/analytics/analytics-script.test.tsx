import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { analyticsConfig, analyticsOrigins } from "./config";

/** Cookieless web analytics: a Plausible-compatible tag, only when the operator configured both values, with the CSP nonce. */
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-nonce": "the-nonce" }) }));
const { AnalyticsScript, AnalyticsTag } = await import("./analytics-script");

afterEach(() => vi.unstubAllEnvs());

describe("web analytics", () => {
  it("is off unless both the script URL and the domain are set, and the URL is https", () => {
    expect(analyticsConfig({})).toBeNull();
    expect(analyticsConfig({ BOQLET_ANALYTICS_SCRIPT_URL: "https://stats.example.test/js/script.js" })).toBeNull();
    expect(analyticsConfig({ BOQLET_ANALYTICS_DOMAIN: "booqlet.test" })).toBeNull();
    expect(analyticsConfig({ BOQLET_ANALYTICS_SCRIPT_URL: "http://stats.example.test/js/script.js", BOQLET_ANALYTICS_DOMAIN: "booqlet.test" })).toBeNull();
    expect(analyticsConfig({ BOQLET_ANALYTICS_SCRIPT_URL: "javascript:alert(1)", BOQLET_ANALYTICS_DOMAIN: "booqlet.test" })).toBeNull();
    expect(analyticsConfig({ BOQLET_ANALYTICS_SCRIPT_URL: "https://stats.example.test/js/script.js", BOQLET_ANALYTICS_DOMAIN: "\"><script>" })).toBeNull();
    const config = analyticsConfig({ BOQLET_ANALYTICS_SCRIPT_URL: " https://stats.example.test/js/script.js ", BOQLET_ANALYTICS_DOMAIN: "Booqlet.test" });
    expect(config).toEqual({ src: "https://stats.example.test/js/script.js", domain: "booqlet.test", origin: "https://stats.example.test" });
    expect(analyticsOrigins(config)).toEqual({ script: ["https://stats.example.test"], connect: ["https://stats.example.test"], frame: [] });
    expect(analyticsOrigins(null)).toEqual({ script: [], connect: [], frame: [] });
  });

  it("renders the deferred tag with the domain and the nonce", () => {
    const html = renderToStaticMarkup(<AnalyticsTag config={{ src: "https://stats.example.test/js/script.js", domain: "booqlet.test", origin: "https://stats.example.test" }} nonce="n1" />);
    expect(html).toContain('src="https://stats.example.test/js/script.js"');
    expect(html).toContain('data-domain="booqlet.test"');
    expect(html).toContain('nonce="n1"');
    expect(html).toContain("defer");
  });

  it("reads the environment and the response's nonce at request time", async () => {
    vi.stubEnv("BOQLET_ANALYTICS_SCRIPT_URL", "");
    vi.stubEnv("BOQLET_ANALYTICS_DOMAIN", "");
    expect(await AnalyticsScript()).toBeNull();
    vi.stubEnv("BOQLET_ANALYTICS_SCRIPT_URL", "https://stats.example.test/js/script.js");
    vi.stubEnv("BOQLET_ANALYTICS_DOMAIN", "booqlet.test");
    const html = renderToStaticMarkup((await AnalyticsScript())!);
    expect(html).toContain('nonce="the-nonce"');
    expect(html).toContain('data-domain="booqlet.test"');
  });
});
