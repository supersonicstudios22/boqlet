"use client";

import { useQuery } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";

export type LegalKind = Schemas["LegalDocument"]["kind"];

/** `GET /legal/{kind}` (review D-10): the published text, or version 0 while it is a placeholder. */
export function useLegalDocument(kind: LegalKind) {
  return useQuery({
    queryKey: ["legal", kind],
    queryFn: async () => (await api.GET("/legal/{kind}", { params: { path: { kind } } })).data!,
    staleTime: 60_000,
  });
}
