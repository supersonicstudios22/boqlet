import { describe, expect, it } from "vitest";
import { durationKey } from "./funnel";

/** Review D-23 (FM-84): the funnel's medians read in minutes under an hour, never "0 h". */
describe("funnel durations", () => {
  it("says minutes under an hour, hours under two days, then days", () => {
    expect(durationKey(12)).toEqual({ key: "minutes", n: 12 });
    expect(durationKey(90)).toEqual({ key: "hours", n: 1.5 });
    expect(durationKey(72 * 60)).toEqual({ key: "days", n: 3 });
  });
});
