import { describe, expect, it } from "vitest";
import enAdmin from "../../../messages/en/admin.json";
import enOrgs from "../../../messages/en/orgs.json";
import srAdmin from "../../../messages/sr/admin.json";
import srOrgs from "../../../messages/sr/orgs.json";

/**
 * BUG-088: a suspended org is read-only, but its exports (reads, D-48) still start background jobs, so
 * neither the org's banner nor the console may say that no job starts; they say that exports keep working.
 */
const texts = {
  en: [enOrgs.suspended, enAdmin.org.suspendedBanner, enAdmin.org.suspendBody],
  sr: [srOrgs.suspended, srAdmin.org.suspendedBanner, srAdmin.org.suspendBody],
};

describe("BUG-088 the suspended wording", () => {
  it("never says that no job starts", () => {
    for (const text of texts.en) expect(text).not.toMatch(/\bjobs?\b/i);
    for (const text of texts.sr) expect(text).not.toMatch(/pos(ao|lov|l[aeiu])/i);
  });

  it("says that exports keep working", () => {
    for (const text of texts.en) expect(text).toMatch(/export/i);
    for (const text of texts.sr) expect(text).toMatch(/izvoz|izvez/i);
  });
});
