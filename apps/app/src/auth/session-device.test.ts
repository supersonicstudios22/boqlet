import { describe, expect, it } from "vitest";
import { sessionDevice } from "./session-device";

const t = (_: "client", { browser, os }: { browser: string; os: string }) => `${browser} on ${os}`;

describe("sessionDevice (review D-13)", () => {
  it("names the browser and system the API read from the User-Agent", () => {
    expect(sessionDevice(t, { deviceLabel: "Web browser", browser: "Chrome", os: "Windows" })).toBe("Chrome on Windows");
  });
  it("falls back to whichever is known, then to the device's own label", () => {
    expect(sessionDevice(t, { deviceLabel: "Web browser", os: "Linux" })).toBe("Linux");
    expect(sessionDevice(t, { deviceLabel: "Web browser" })).toBe("Web browser");
  });
});
