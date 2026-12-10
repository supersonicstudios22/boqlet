"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";

/** Help from inside the app (review D-57): a message to the support inbox, and the platform's announcements. */

export type Announcement = Schemas["Announcement"];

/** The announcements running now that I haven't dismissed (the app shell shows them on every page). */
export function useAnnouncements() {
  return useQuery({
    queryKey: keys.announcements(),
    queryFn: async () => (await api.GET("/announcements")).data!,
    staleTime: 5 * 60_000,
  });
}

export function useDismissAnnouncement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (announcementId: string) => {
      await api.POST("/announcements/{announcementId}/dismiss", { params: { path: { announcementId } } });
    },
    onMutate: (announcementId) => {
      // Gone at once; the server keeps it gone on every device.
      client.setQueryData<Announcement[]>(keys.announcements(), (list) => list?.filter((a) => a.id !== announcementId));
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.announcements() }),
  });
}

export function useSendSupportMessage() {
  return useMutation({
    mutationFn: async (body: { subject: string; body: string; orgId?: string | null; page?: string | null }) =>
      (await api.POST("/support/messages", { body })).data!,
  });
}
