"use client";

import { LastOrgShell } from "@/components/shell/last-org-shell";
import { ContactForm } from "@/features/help/contact-form";

/** Review D-57: the support form, inside the chrome of the org last opened. */
export default function Page() {
  return (
    <LastOrgShell>
      <ContactForm />
    </LastOrgShell>
  );
}
