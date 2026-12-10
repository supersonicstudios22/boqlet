"use client";

import { use } from "react";
import { NotFoundView } from "@/components/errors/not-found-view";
import { adminSectionAt } from "@/extensions";

/** A module's section of the admin console (`admin.sections`, P36); an unknown one is the not-found page. */
export default function AdminModuleSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = use(params);
  const found = adminSectionAt(section);
  if (!found) return <NotFoundView />;
  return <found.Section />;
}
