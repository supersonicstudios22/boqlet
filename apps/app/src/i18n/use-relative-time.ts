"use client";

import { useFormatter, useNow } from "next-intl";

/** "3 minutes ago" in the user's language, re-rendered every minute. */
export function useRelativeTime() {
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  // Review C-49: a server a second ahead of the browser must not read "in 2 seconds": never later than now.
  return (date: string | Date) => format.relativeTime(new Date(Math.min(new Date(date).getTime(), now.getTime())), now);
}
