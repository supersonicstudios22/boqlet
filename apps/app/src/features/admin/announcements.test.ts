import { describe, expect, it, vi } from "vitest";

/** Review D-57: the announcement editor's times and link, the ops links and the support form's page, as the API takes them. */
vi.mock("@/api/hooks/admin", () => ({}));
vi.mock("@/api/hooks/me", () => ({}));
vi.mock("@/api/hooks/support", () => ({}));

const { announcementState, fromLocalInput, toLocalInput, validLink } = await import("./announcements");
const { validOpsLink } = await import("./ops-links-form");
const { fromPage } = await import("../help/contact-form");

describe("announcement editor", () => {
  it("a datetime-local value and an instant convert both ways in the browser's time zone", () => {
    const local = toLocalInput("2026-12-01T14:30:00Z");
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromLocalInput(local)).toBe("2026-12-01T14:30:00.000Z");
    expect(fromLocalInput("")).toBeNull();
    expect(fromLocalInput("tomorrow")).toBeNull();
  });

  it("a link is an app path or an http(s) address", () => {
    for (const ok of ["", "/help", "https://status.example.com/x", "http://intranet.example:8080"]) expect(validLink(ok), ok).toBe(true);
    for (const bad of ["//evil.example", "javascript:alert(1)", "ftp://x.example", "status page", "help"]) expect(validLink(bad), bad).toBe(false);
  });

  it("is scheduled, running or ended", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(announcementState({ startsAt: "2026-12-01T13:00:00Z", endsAt: "2026-12-02T00:00:00Z" }, now)).toBe("scheduled");
    expect(announcementState({ startsAt: "2026-12-01T11:00:00Z", endsAt: "2026-12-02T00:00:00Z" }, now)).toBe("running");
    expect(announcementState({ startsAt: "2026-11-30T11:00:00Z", endsAt: "2026-12-01T12:00:00Z" }, now)).toBe("ended");
  });
});

describe("ops links", () => {
  it("need a name and an absolute http(s) address", () => {
    expect(validOpsLink({ label: "Logs", url: "https://logs.example.com/boqlet" })).toBe(true);
    expect(validOpsLink({ label: " ", url: "https://logs.example.com" })).toBe(false);
    expect(validOpsLink({ label: "Logs", url: "/admin/health" })).toBe(false);
    expect(validOpsLink({ label: "Logs", url: "javascript:alert(1)" })).toBe(false);
    expect(validOpsLink({ label: "x".repeat(61), url: "https://logs.example.com" })).toBe(false);
  });
});

describe("support form", () => {
  it("keeps only an app path as the page it was written from", () => {
    expect(fromPage("/studio/projects/1")).toBe("/studio/projects/1");
    expect(fromPage(null)).toBeNull();
    expect(fromPage("https://evil.example")).toBeNull();
    expect(fromPage("//evil.example")).toBeNull();
  });
});
