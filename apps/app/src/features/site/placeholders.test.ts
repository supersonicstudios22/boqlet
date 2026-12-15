import { describe, expect, it } from "vitest";
import { fillPlaceholders, legalTextsLive, notSet, placeholderValues } from "./placeholders";

describe("the site's placeholders", () => {
  const env = { NODE_ENV: "production", BOQLET_APP_URL: "https://booqlet.com", BOQLET_LEGAL_COMPANY_NAME: "Example d.o.o.", BOQLET_LEGAL_PHONE: " " };

  it("come from the operator's environment, the site's URL and the product's name", () => {
    const values = placeholderValues(env);
    expect(values).toMatchObject({ appName: "boqlet", siteUrl: "https://booqlet.com", siteHost: "booqlet.com", companyName: "Example d.o.o." });
    // A blank value is no value; the liability cap reads right without one.
    expect(values).not.toHaveProperty("phone");
    expect(values.liabilityCap).toBe("the fees paid in the 12 months before the claim");
  });

  it("fill the text, and a value that isn't set shows as a visible marker", () => {
    const values = placeholderValues(env);
    expect(fillPlaceholders("{{companyName}} at {{ siteHost }}; tax {{companyTaxId}}", values)).toBe("Example d.o.o. at booqlet.com; tax [companyTaxId not set]");
    expect(notSet("x")).toBe("[x not set]");
    expect(fillPlaceholders("{{not a name}} {x}", values)).toBe("{{not a name}} {x}");
  });

  it("drop the whole line of an optional placeholder without a value, and fill it with one", () => {
    const text = "Address: {{companyAddress?}}\n- Phone: {{phone?}}\n| Name | {{companyName?}} |\nEnd";
    expect(fillPlaceholders(text, placeholderValues(env))).toBe("| Name | Example d.o.o. |\nEnd");
    expect(fillPlaceholders(text, placeholderValues({ ...env, BOQLET_LEGAL_PHONE: "+1 555" }))).toBe("- Phone: +1 555\n| Name | Example d.o.o. |\nEnd");
  });

  it("name no site without its origin in production", () => {
    const values = placeholderValues({ NODE_ENV: "production" });
    expect(values).not.toHaveProperty("siteUrl");
    expect(fillPlaceholders("{{siteUrl}}", values)).toBe("[siteUrl not set]");
  });
});

describe("legalTextsLive", () => {
  it("is on only when the owner set BOQLET_LEGAL_TEXTS=live", () => {
    expect(legalTextsLive({})).toBe(false);
    expect(legalTextsLive({ BOQLET_LEGAL_TEXTS: "draft" })).toBe(false);
    expect(legalTextsLive({ BOQLET_LEGAL_TEXTS: " Live " })).toBe(true);
  });
});
