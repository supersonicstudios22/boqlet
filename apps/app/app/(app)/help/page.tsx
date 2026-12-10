"use client";

import { LastOrgShell } from "@/components/shell/last-org-shell";
import { HelpPage } from "@/features/help/help-page";

/** Review D-11: the in-app guide page, inside the chrome of the org last opened. */
export default function Page() {
  return (
    <LastOrgShell>
      <HelpPage page="guide" />
    </LastOrgShell>
  );
}
