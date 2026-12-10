import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import shares from "../../messages/en/shares.json";
import account from "../../messages/en/account.json";
import shell from "../../messages/en/shell.json";

/**
 * Stage 4 accessibility and widths (overview.md WCAG 2.2 AA; ≥ 768 px read-only, share page on a phone),
 * checked in the source; the browser checks are in e2e-java/a11y-layout.spec.ts.
 */
const src = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8");

describe("TF-161 the sheet is one Tab stop", () => {
  it("row checkboxes are out of the Tab order, named by their line; Space ticks the selected line", () => {
    const sheet = src("src/features/boq-sheet/sheet.tsx");
    const box = sheet.slice(sheet.indexOf('data-testid="line-check"') - 600, sheet.indexOf('data-testid="line-check"'));
    expect(box).toContain("tabIndex={-1}");
    expect(box).toContain('te("selectLine"');
    expect(sheet).toMatch(/e\.key === " " && selected && editable/);
    const all = sheet.slice(sheet.lastIndexOf("<input", sheet.indexOf('data-testid="check-all"')), sheet.indexOf('data-testid="check-all"'));
    expect(all).toContain("tabIndex={-1}");
  });
});

describe("TF-165 targets of at least 24 px", () => {
  it("the line's element list and the line links in the viewer", () => {
    const viewer = src("src/features/viewer/model-viewer.tsx");
    for (const id of ["viewer-line-element", "viewer-open-line"]) {
      const at = viewer.indexOf(`data-testid="${id}"`);
      expect(viewer.slice(viewer.lastIndexOf("<button", at), at), id).toContain("min-h-6");
    }
    expect(src("src/components/shell/shell-frame.tsx")).toMatch(/focus:min-h-10/);
  });
});

describe("TF-166 names", () => {
  it("the created share link field is labelled; the account wordmark is named like the shell's", () => {
    const urlField = src("src/features/shares/share-dialog.tsx")
      .split(/\r?\n/)
      .find((l) => l.includes('data-testid="share-url"'))!;
    expect(urlField).toContain('aria-label={t("linkUrl")}');
    expect(shares.linkUrl).toBeTruthy();
    expect(account.home).toBe(shell.home);
  });
});

describe("TF-169 landmarks", () => {
  it("the share page is a <main id=main>", () => {
    expect(src("src/features/shares/public-share.tsx")).toMatch(/<main id="main"[^>]*data-testid="public-share"/);
  });
});

describe("TF-149, TF-168, TF-171, TF-172 widths", () => {
  it("long names wrap; the sidebar folds below 1024 px; the tab rows wrap; the share table wraps; the viewer can't widen the page", () => {
    expect(src("app/globals.css")).toMatch(/h1,\s*h2,\s*h3\s*\{\s*overflow-wrap: anywhere;/);
    const shell = src("src/components/shell/shell-frame.tsx");
    expect(shell).toContain('className="hidden border-r border-border lg:block"');
    expect(shell).toContain("<NavMenu");
    // The tabs wrap, and so does the row they share with the project's name or the sheet's counts (review C-01).
    expect(src("src/features/projects/project-header.tsx")).toContain("flex flex-wrap items-end gap-x-8 gap-y-2 border-b");
    expect(src("src/features/projects/project-header.tsx")).toContain('className="flex flex-wrap gap-x-6 gap-y-2"');
    expect(src("app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx")).toContain("flex flex-wrap items-end gap-x-6 gap-y-1 border-b");
    expect(src("app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx")).toContain('className="flex flex-wrap gap-x-6 gap-y-2"');
    // The share sheet lives in its own component since review C-26; its quantity cell wraps too.
    expect(src("src/features/shares/share-table.tsx")).toMatch(/whitespace-normal break-words/);
    expect(src("src/features/shares/share-table.tsx")).toMatch(/text-right whitespace-normal tabular-nums/);
    expect(src("src/features/viewer/model-viewer.tsx")).toMatch(/min-w-0 flex-1 overflow-hidden/);
  });
});

describe("BUG-098 the admin console on a phone", () => {
  it("the sections fold into the top bar's menu below 1024 px, as the org's navigation does", () => {
    const shell = src("src/features/admin/admin-shell.tsx");
    expect(shell).toContain('className="hidden border-r border-border lg:block"');
    expect(shell).toContain("<NavMenu>{nav}</NavMenu>");
    expect(shell).toContain("grid-cols-1 grid-rows-[48px_1fr] lg:grid-cols-[208px_1fr]");
    expect(shell).not.toContain('"grid min-h-dvh grid-cols-[208px_1fr]');
  });
});

describe("BUG-099 phone width", () => {
  it("the model's actions and the new preset's buttons wrap; a long candidate term wraps inside its button", () => {
    expect(src("app/(app)/[org]/projects/[projectId]/models/[modelId]/page.tsx")).toContain('className="flex flex-wrap items-start gap-x-6 gap-y-3"');
    const create = src("src/features/library/create-preset.tsx");
    expect(create.slice(create.lastIndexOf("<div", create.indexOf('data-testid="create-preset-submit"')), create.indexOf('data-testid="create-preset-submit"'))).toContain("flex flex-wrap gap-3");
    const candidate = src("src/features/questions/questions-tab.tsx").split(/\r?\n/).find((l) => l.includes('data-testid="question-candidate"'))!;
    expect(candidate).toContain("max-w-full");
    expect(candidate).toContain("whitespace-normal");
  });
});

describe("BUG-109 the top bar between 640 and 1024 px", () => {
  it("the person's name shows from 1024 px and is cut when long; the search box keeps a width", () => {
    const name = src("src/components/shell/user-menu.tsx").split(/\r?\n/).find((l) => l.includes('data-testid="user-name"'))!;
    expect(name).toContain("sr-only max-w-40 truncate lg:not-sr-only");
    expect(name).not.toContain("sm:not-sr-only");
    const trigger = src("src/features/command-palette/command-palette.tsx").split(/\r?\n/).find((l) => l.includes("md:min-w-24"))!;
    expect(trigger).toContain("sm:min-w-8 sm:shrink-0 md:w-64 md:min-w-24 md:shrink");
    // Below 640 px it gives way, so the bar fits 320 px (review G-102, e2e-java a11y-layout @c12b).
    expect(trigger).toMatch(/"flex h-8 min-w-0 /);
    expect(trigger).not.toContain(" shrink-0 ");
  });
});
