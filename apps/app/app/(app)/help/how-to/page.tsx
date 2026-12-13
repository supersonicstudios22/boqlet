"use client";

import { LastOrgShell } from "@/components/shell/last-org-shell";
import { HelpPage } from "@/features/help/help-page";

/** DEC-419: "How do I…", short recipes for what new people ask, inside the chrome of the org last opened. */
export default function Page() {
  return (
    <LastOrgShell>
      <HelpPage page="howTo" />
    </LastOrgShell>
  );
}
