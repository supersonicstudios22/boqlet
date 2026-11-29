import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import projects from "../../../messages/en/projects.json";

/** Review C-50: the card says how many questions are open and how many of them block; BoQs with the confirmed ones. */
const t = createTranslator({ locale: "en", messages: { projects }, namespace: "projects.card" });

describe("project card counts", () => {
  it("reads open and blocking questions together", () => {
    expect(t("questionsValue", { n: 2, blocking: 0 })).toBe("2 (0 blocking)");
  });
  it("names the confirmed BoQs only when there are some", () => {
    expect(t("boqsValue", { n: 3, confirmed: 1 })).toBe("3 · 1 confirmed");
    expect(t("boqsValue", { n: 2, confirmed: 0 })).toBe("2");
  });
});
