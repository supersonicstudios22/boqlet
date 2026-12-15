"use client";

import { AdminContactMessages } from "@/features/admin/contact-inbox";
import { AdminSupportView } from "@/features/admin/support-inbox";

/** Admin › Support: the in-app support inbox, then the public contact form's messages. */
export default function AdminSupportPage() {
  return (
    <div className="flex flex-col gap-8">
      <AdminSupportView />
      <AdminContactMessages />
    </div>
  );
}
