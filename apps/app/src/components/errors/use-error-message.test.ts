import { describe, expect, it, vi } from "vitest";
import errors from "../../../messages/en/errors.json";
import { ApiError } from "@/api/errors";

/** QA BUG-056: a `forbidden` that an org setting explains (`details.setting`) says the reason, not the generic text. */

vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), useCallback: (fn: unknown) => fn }));
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { errors } as never, namespace: namespace as never }) };
});

const { useErrorMessage } = await import("./use-error-message");

describe("useErrorMessage", () => {
  it("forbidden by the projectCreation setting names who creates projects", () => {
    const text = useErrorMessage()(new ApiError(403, "forbidden", "x", { setting: "projectCreation" }));
    expect(text).toBe(errors.forbiddenBySetting.projectCreation);
    expect(text).toMatch(/owners, admins and project leads/);
  });
  it("any other forbidden keeps the generic text", () => {
    expect(useErrorMessage()(new ApiError(403, "forbidden", "x"))).toBe(errors.codes.forbidden);
    expect(useErrorMessage()(new ApiError(403, "forbidden", "x", { setting: "somethingElse" }))).toBe(errors.codes.forbidden);
  });
  // QA BUG-073: the API's bound on a quantity (`details.below`) is named; without it the code's own text stays.
  it("a quantity over the bound says the bound", () => {
    expect(useErrorMessage()(new ApiError(400, "invalid_quantity", "x", { below: 1_000_000_000_000 }))).toBe("Enter a number below 1,000,000,000,000.");
    expect(useErrorMessage()(new ApiError(400, "invalid_quantity", "x"))).toBe(errors.codes.invalid_quantity);
  });
});
