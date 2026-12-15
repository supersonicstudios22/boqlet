import { describe, expect, it } from "vitest";
import { HUMAN_CHECK_SCRIPTS, humanCheckConfig } from "./config";

/** The human check's widget: on only with a provider and its site key, read from the environment at request time. */
describe("human check configuration", () => {
  it("is off by default and without a site key", () => {
    expect(humanCheckConfig({})).toBeNull();
    expect(humanCheckConfig({ BOQLET_HUMAN_CHECK: "off", BOQLET_HUMAN_CHECK_SITE_KEY: "k" })).toBeNull();
    expect(humanCheckConfig({ BOQLET_HUMAN_CHECK: "turnstile" })).toBeNull();
    expect(humanCheckConfig({ BOQLET_HUMAN_CHECK: "recaptcha", BOQLET_HUMAN_CHECK_SITE_KEY: "k" })).toBeNull();
    expect(humanCheckConfig({ BOQLET_HUMAN_CHECK: "turnstile", BOQLET_HUMAN_CHECK_SITE_KEY: "<script>" })).toBeNull();
  });

  it("names the provider, its site key and Friendly Captcha's endpoint", () => {
    expect(humanCheckConfig({ BOQLET_HUMAN_CHECK: " Turnstile ", BOQLET_HUMAN_CHECK_SITE_KEY: "0x4AAAAAAA-key_1" })).toEqual({
      provider: "turnstile",
      siteKey: "0x4AAAAAAA-key_1",
      apiEndpoint: "global",
    });
    expect(humanCheckConfig({ BOQLET_HUMAN_CHECK: "friendly-captcha", BOQLET_HUMAN_CHECK_SITE_KEY: "FCM", BOQLET_HUMAN_CHECK_ENDPOINT: "eu" })?.apiEndpoint).toBe("eu");
    expect(
      humanCheckConfig({ BOQLET_HUMAN_CHECK: "friendly-captcha", BOQLET_HUMAN_CHECK_SITE_KEY: "FCM", BOQLET_HUMAN_CHECK_ENDPOINT: "https://eu.frcapi.com/api/v2/captcha/siteverify" })
        ?.apiEndpoint,
    ).toBe("eu");
  });

  it("loads Turnstile from Cloudflare and Friendly Captcha's SDK pinned with its integrity hash", () => {
    expect(HUMAN_CHECK_SCRIPTS.turnstile.src).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
    expect(HUMAN_CHECK_SCRIPTS["friendly-captcha"].src).toMatch(/@friendlycaptcha\/sdk@\d+\.\d+\.\d+\/site\.min\.js$/);
    expect(HUMAN_CHECK_SCRIPTS["friendly-captcha"].integrity).toMatch(/^sha384-/);
  });
});
