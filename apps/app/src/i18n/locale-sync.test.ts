import { describe, expect, it } from "vitest";
import { uiLocaleOf } from "./config";
import { localeCookie } from "./locale-sync";

describe("the UI language follows the account (review D-08)", () => {
  it("maps a language tag to a UI locale", () => {
    expect(uiLocaleOf("sr")).toBe("sr");
    expect(uiLocaleOf("sr-Latn-RS")).toBe("sr");
    expect(uiLocaleOf("en-GB")).toBe("en");
    expect(uiLocaleOf("en-XA")).toBe("en-XA");
    expect(uiLocaleOf("de-AT")).toBe("de");
    expect(uiLocaleOf("it")).toBeNull();
    expect(uiLocaleOf(undefined)).toBeNull();
  });
  it("reads the language cookie", () => {
    expect(localeCookie("a=1; boqlet-locale=sr; b=2")).toBe("sr");
    expect(localeCookie("a=1")).toBeNull();
  });
});

describe("Serbian is formatted in the Latin script (review D-08)", () => {
  it("lists read with the Latin 'i'", async () => {
    const { FORMAT_LOCALE } = await import("./request");
    expect(new Intl.ListFormat(FORMAT_LOCALE.sr, { type: "conjunction" }).format(["tip", "površina"])).toBe("tip i površina");
  });
});
