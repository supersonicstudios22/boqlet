import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./errors";
import { registerGlobalErrorHandler } from "./global-errors";
import { makeQueryClient } from "./query-client";

/**
 * TF-117 (screens.md, C06): the "someone else changed this" toast is for a 409 from a state someone
 * else changed (revision_locked, invalid_transition, …), not for a refusal with its own reason
 * (last_owner, checkout_unavailable, …), which the screen or the generic error toast explains.
 */
const off: (() => void)[] = [];
afterEach(() => off.splice(0).forEach((f) => f()));

async function run409(code: string, ownOnError: boolean) {
  const conflict = vi.fn();
  const failed = vi.fn();
  off.push(registerGlobalErrorHandler("conflict", conflict), registerGlobalErrorHandler("failed", failed));
  const client = makeQueryClient();
  const mutation = client.getMutationCache().build(client, {
    mutationFn: async () => {
      throw new ApiError(409, code, "");
    },
    ...(ownOnError ? { onError: () => {} } : {}),
  });
  await mutation.execute(undefined).catch(() => {});
  return { conflict, failed };
}

describe("409 handling", () => {
  it("a refusal with its own reason gets no concurrency toast", async () => {
    for (const code of ["last_owner", "plan_current", "label_taken", "unit_needs_quantity"]) {
      expect((await run409(code, true)).conflict, code).not.toHaveBeenCalled();
    }
    // Without a screen of its own, the generic error toast says the reason.
    const { conflict, failed } = await run409("last_owner", false);
    expect(conflict).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalled();
  });
  it("a state someone else changed gets it", async () => {
    for (const code of ["revision_locked", "invalid_transition", "boq_confirmed"]) {
      expect((await run409(code, false)).conflict, code).toHaveBeenCalled();
    }
  });
});

/**
 * QA BUG-015: `403 mfa_required_by_org` (the org requires two-step sign-in, the account has none) is handled once,
 * globally: on to the account page. Every panel used to show the refusal with a "Try again" that could only fail.
 */
describe("403 mfa_required_by_org", () => {
  it("a query's refusal is handed to the two-step handler, once per failure and without a retry", async () => {
    const twoStepRequired = vi.fn();
    off.push(registerGlobalErrorHandler("twoStepRequired", twoStepRequired));
    const client = makeQueryClient();
    const queryFn = vi.fn(async () => {
      throw new ApiError(403, "mfa_required_by_org", "");
    });
    await client.fetchQuery({ queryKey: ["orgs"], queryFn }).catch(() => {});
    expect(twoStepRequired).toHaveBeenCalledTimes(1);
    expect(queryFn).toHaveBeenCalledTimes(1);
  });
  it("a mutation's too, in place of the error toast; another 403 is not", async () => {
    const twoStepRequired = vi.fn();
    const failed = vi.fn();
    off.push(registerGlobalErrorHandler("twoStepRequired", twoStepRequired), registerGlobalErrorHandler("failed", failed));
    const client = makeQueryClient();
    const refuse = (code: string) =>
      client.getMutationCache().build(client, { mutationFn: async () => { throw new ApiError(403, code, ""); } }).execute(undefined).catch(() => {});
    await refuse("mfa_required_by_org");
    expect([twoStepRequired.mock.calls.length, failed.mock.calls.length]).toEqual([1, 0]);
    await refuse("forbidden");
    expect([twoStepRequired.mock.calls.length, failed.mock.calls.length]).toEqual([1, 1]);
  });
  it("the hold is kept until released, and its address carries the way back", async () => {
    const { heldForTwoStep, holdForTwoStep, releaseTwoStepHold, subscribeTwoStepHold, twoStepHoldUrl } = await import("./two-step-hold");
    const seen = vi.fn();
    off.push(subscribeTwoStepHold(seen));
    holdForTwoStep();
    holdForTwoStep();
    expect([heldForTwoStep(), seen.mock.calls.length]).toEqual([true, 1]);
    releaseTwoStepHold();
    expect([heldForTwoStep(), seen.mock.calls.length]).toEqual([false, 2]);
    expect(twoStepHoldUrl("/acme/projects/p?tab=models")).toBe("/account?returnTo=%2Facme%2Fprojects%2Fp%3Ftab%3Dmodels#two-step");
  });
});
