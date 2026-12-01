"use client";

import dynamic from "next/dynamic";
import { useAnnouncements } from "@/api/hooks/support";

// The shell is on every page: the list's code loads only when there is an announcement to show.
const AnnouncementList = dynamic(() => import("./announcement-list").then((m) => m.AnnouncementList), { ssr: false });

/** Review D-57: the platform's running announcements over the page, until the person dismisses each. */
export function Announcements() {
  const list = useAnnouncements();
  if (!list.data?.length) return null;
  return <AnnouncementList announcements={list.data} />;
}
