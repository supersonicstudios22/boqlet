import { describe, expect, it } from "vitest";
import { landingMetadata } from "./landing-metadata";

/** P58 (G-045): the landing page names its canonical URL and its Open Graph URL from the app's public origin. */
describe("landing metadata", () => {
  const text = { title: "boqlet: bills of quantities", description: "Drop in a model." };

  it("has the canonical URL and the Open Graph URL on the app's origin", () => {
    const meta = landingMetadata({ ...text, base: new URL("https://booqlet.com") });
    expect(String(meta.metadataBase)).toBe("https://booqlet.com/");
    expect(meta.alternates?.canonical).toBe("/");
    expect(meta.openGraph).toMatchObject({ type: "website", siteName: "boqlet", title: text.title, description: text.description, url: "/" });
    expect(meta.title).toEqual({ absolute: text.title });
  });

  it("names no URL when the origin isn't configured", () => {
    const meta = landingMetadata({ ...text, base: undefined });
    expect(meta.metadataBase).toBeUndefined();
    expect(meta.alternates).toBeUndefined();
    expect(meta.openGraph).not.toHaveProperty("url");
  });
});
