"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";

export type Plan = Schemas["Plan"];
export type Entitlements = Schemas["EntitlementsResponse"];

/** Effective limits and their usage (F14). A plan change arrives as `entity.changed` on the org. */
export function useEntitlements(orgId: string | undefined) {
  return useQuery({
    queryKey: keys.entitlements(orgId ?? "none"),
    enabled: !!orgId,
    queryFn: async () => (await api.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: orgId! } } })).data!,
  });
}

/** This month's processing usage (S24). */
export function useUsage(orgId: string, month?: string) {
  return useQuery({
    queryKey: keys.usage(orgId, month ?? "current"),
    queryFn: async () => (await api.GET("/orgs/{orgId}/usage", { params: { path: { orgId }, query: month ? { month } : {} } })).data!,
  });
}

/** The month's usage per member as CSV (review D-22). */
export async function usageCsv(orgId: string, month: string): Promise<Blob> {
  const { data } = await api.GET("/orgs/{orgId}/usage.csv", { params: { path: { orgId }, query: { month } }, parseAs: "blob" });
  return data as unknown as Blob;
}

/**
 * The subscription and the plans to choose from (S23). Owner only (`manageBilling`): pass `enabled: false` for anyone
 * else, so the page doesn't ask for what the API answers 403 (QA BUG-081).
 */
export function useBilling(orgId: string, { enabled = true, awaiting = false }: { enabled?: boolean; awaiting?: boolean } = {}) {
  return useQuery({
    queryKey: keys.billing(orgId),
    enabled,
    // Back from a payment: the provider's webhook sets the plan a moment later, so look again for a minute.
    refetchInterval: (query) => (awaiting && query.state.dataUpdateCount < 20 ? 3_000 : false),
    queryFn: async () => (await api.GET("/orgs/{orgId}/billing", { params: { path: { orgId } } })).data!,
  });
}

/**
 * F14: the frontend only asks the provider for its checkout page and goes there (review D-15). A provider
 * without one (the stub, manual billing) records the choice for the boqlet team: the page says so.
 */
export function useCheckout(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ planId, returnUrl, message, interval }: { planId: string; returnUrl: string; message?: string; interval?: "month" | "year" }) =>
      (await api.POST("/orgs/{orgId}/billing/checkout", { params: { path: { orgId } }, body: { planId, returnUrl, ...(message ? { message } : {}), ...(interval ? { interval } : {}) } })).data!,
    onSuccess: (result) => {
      if (result.outcome === "redirect" && result.url) window.location.assign(result.url);
      else void queryClient.invalidateQueries({ queryKey: keys.billing(orgId) });
    },
  });
}

export function usePortal(orgId: string) {
  return useMutation({
    mutationFn: async (returnUrl: string) => (await api.POST("/orgs/{orgId}/billing/portal", { params: { path: { orgId } }, body: { returnUrl } })).data!,
    onSuccess: ({ url }) => window.location.assign(url),
  });
}

/**
 * A metered limit before the action that uses it (review C-44): what is used, the plan's maximum and whether it is
 * full, from `GET /orgs/{orgId}/entitlements`. `null` while loading or when the plan has no limit for it.
 */
/**
 * The project roles that use no seat on a plan (review D-20: `viewerSeatsFree`, `approverSeatsFree`), or null when
 * every member uses one. Then an org member uses a seat only once they hold a project role that isn't free.
 */
export function freeSeatRoles(limits: Record<string, unknown> | undefined): "viewer" | "approver" | "both" | null {
  const viewer = limits?.viewerSeatsFree === true;
  const approver = limits?.approverSeatsFree === true;
  return viewer && approver ? "both" : viewer ? "viewer" : approver ? "approver" : null;
}

export function useQuota(orgId: string | undefined, key: "seats" | "activeProjects"): { used: number; max: number; full: boolean } | null {
  const entitlements = useEntitlements(orgId);
  const max = (entitlements.data?.limits as Record<string, unknown> | undefined)?.[key];
  const used = (entitlements.data?.usage as Record<string, unknown> | undefined)?.[key];
  if (typeof max !== "number" || typeof used !== "number") return null;
  return { used, max, full: used >= max };
}
