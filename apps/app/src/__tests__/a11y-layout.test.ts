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
    // P64: below 768 px the rail is a drawer the top bar's menu button opens; the one tab row scrolls sideways.
    const shell = src("src/components/shell/shell-frame.tsx");
    expect(src("src/components/shell/rail.tsx")).toContain('drawer ? "fixed inset-y-0 left-0 flex w-rail-open shadow-menu md:static md:shadow-none" : "hidden md:flex"');
    expect(shell).toContain('data-testid="nav-menu"');
    expect(src("src/components/nav-styles.ts")).toContain("overflow-x-auto overflow-y-hidden border-b border-border bg-tabbar");
    expect(src("src/features/projects/project-header.tsx")).toContain("<ShellTabs");
    // The share sheet lives in its own component since review C-26; its quantity cell wraps too.
    expect(src("src/features/shares/share-table.tsx")).toMatch(/whitespace-normal break-words/);
    expect(src("src/features/shares/share-table.tsx")).toMatch(/text-right whitespace-normal tabular-nums/);
    expect(src("src/features/viewer/model-viewer.tsx")).toMatch(/relative min-w-0 overflow-hidden/);
  });
});

describe("BUG-098 the admin console on a phone", () => {
  it("the sections are the shared rail, a drawer on a phone, as the org's navigation is (P64)", () => {
    const shell = src("src/features/admin/admin-shell.tsx");
    expect(shell).toContain("<AppFrame rail={rail}>");
    expect(shell).toContain("<SideRail");
  });
});

describe("BUG-099 phone width", () => {
  it("the model's actions and the new preset's buttons wrap; a long candidate term wraps inside its button", () => {
    // P64: the model's actions sit in the shell's top bar (PageActions), which fits them at phone width.
    expect(src("app/(app)/[org]/projects/[projectId]/models/[modelId]/page.tsx")).toContain("<PageActions>");
    const create = src("src/features/library/create-preset.tsx");
    expect(create.slice(create.lastIndexOf("<div", create.indexOf('data-testid="create-preset-submit"')), create.indexOf('data-testid="create-preset-submit"'))).toContain("flex flex-wrap gap-2");
    const candidate = src("src/features/questions/questions-tab.tsx").split(/\r?\n/).find((l) => l.includes('data-testid="question-candidate"'))!;
    expect(candidate).toContain("max-w-full");
    expect(candidate).toContain("whitespace-normal");
  });
});

describe("BUG-109 the top bar between 640 and 1024 px", () => {
  it("the person's name shows from 1024 px and is cut when long; the search box keeps a width", () => {
    // P64: the name is the rail's account item, cut when long (the rail's label truncates).
    expect(src("src/components/shell/user-menu.tsx")).toContain('<RailLabel data-testid="user-name">{name}</RailLabel>');
    expect(src("src/components/shell/rail.tsx")).toContain('"min-w-0 flex-1 truncate"');
    const trigger = src("src/features/command-palette/command-palette.tsx").split(/\r?\n/).find((l) => l.includes("md:min-w-24"))!;
    expect(trigger).toContain("sm:min-w-control sm:shrink-0 md:w-60 md:min-w-24 md:shrink");
    // Below 640 px it gives way, so the bar fits 320 px (review G-102, e2e-java a11y-layout @c12b).
    expect(trigger).toMatch(/"flex h-control min-w-0 /);
    expect(trigger).not.toContain(" shrink-0 ");
  });
});
