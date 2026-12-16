"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";

/** The platform admin console (F19, S36). Every `/admin/*` call answers 404 to anyone but a platform admin. */

export type AdminOverview = Schemas["AdminOverview"];
export type AdminFunnel = Schemas["AdminFunnel"];
export type AdminFunnelStep = Schemas["AdminFunnelStep"];
export type AdminOrgRow = Schemas["AdminOrgRow"];
export type AdminOrgDetail = Schemas["AdminOrgDetail"];
export type AdminUserRow = Schemas["AdminUserRow"];
export type AdminPlan = Schemas["AdminPlan"];
export type AdminPlanInput = Schemas["AdminPlanInput"];
export type AdminPlanCreate = Schemas["AdminPlanCreate"];
export type EntitlementKey = Schemas["EntitlementKey"];
export type PlanImpact = Schemas["PlanImpact"];
export type PlatformSettings = Schemas["PlatformSettings"];
export type OpsLink = Schemas["OpsLink"];
export type SupportMessage = Schemas["SupportMessage"];
export type ContactMessage = Schemas["ContactMessage"];
export type Attribution = Schemas["Attribution"];
export type AdminAnnouncement = Schemas["Announcement"];
export type AnnouncementInput = Schemas["AnnouncementInput"];

export interface Period {
  from?: string;
  to?: string;
}

export interface AdminOrgFilters {
  plan?: string;
  status?: string;
  country?: string;
  tag?: string;
  signal?: "hit_limit" | "inactive_30d" | "trial_ending_7d" | "stuck_in_setup";
  stuckAt?: AdminFunnelStep;
  q?: string;
  sort?: string;
}

const clean = <T extends object>(f: T) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "")) as T;

export function useAdminOverview(period: Period) {
  const query = clean(period);
  return useQuery({
    queryKey: keys.adminOverview(query),
    queryFn: async () => (await api.GET("/admin/overview", { params: { query } })).data!,
  });
}

export function useAdminFunnel(period: Period) {
  const query = clean(period);
  return useQuery({
    queryKey: keys.adminFunnel(query),
    queryFn: async () => (await api.GET("/admin/funnel", { params: { query } })).data!,
  });
}

/** Review D-23: the pilot success measures for a period. */
export function useAdminMeasures(period: Period) {
  const query = clean(period);
  return useQuery({
    queryKey: keys.adminMeasures(query),
    queryFn: async () => (await api.GET("/admin/measures", { params: { query } })).data!,
  });
}

/** The orgs table, 100 rows a page. */
export function useAdminOrgs(filters: AdminOrgFilters) {
  const query = clean(filters);
  return useInfiniteQuery({
    queryKey: keys.adminOrgs(query),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => (await api.GET("/admin/orgs", { params: { query: { limit: 100, ...query, ...(pageParam ? { cursor: pageParam } : {}) } } })).data!,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The orgs table with the same filters as CSV. */
export async function adminOrgsCsv(filters: AdminOrgFilters): Promise<Blob> {
  const { data } = await api.GET("/admin/orgs.csv", { params: { query: clean(filters) }, parseAs: "blob" });
  return data as unknown as Blob;
}

export function useAdminOrg(orgId: string) {
  return useQuery({
    queryKey: keys.adminOrg(orgId),
    queryFn: async () => (await api.GET("/admin/orgs/{orgId}", { params: { path: { orgId } } })).data!,
    // Every view is audited (BR-57): don't refetch on focus.
    refetchOnWindowFocus: false,
  });
}

export function useAdminNotes(orgId: string) {
  return useQuery({
    queryKey: keys.adminNotes(orgId),
    queryFn: async () => (await api.GET("/admin/orgs/{orgId}/notes", { params: { path: { orgId } } })).data!,
  });
}

/** After an action the detail comes back in the answer; the table and the overview are stale. */
function useOrgAction<V>(orgId: string, call: (v: V) => Promise<AdminOrgDetail>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (detail) => {
      client.setQueryData(keys.adminOrg(orgId), detail);
      void client.invalidateQueries({ queryKey: ["adminOrgs"] });
      void client.invalidateQueries({ queryKey: ["adminOverview"] });
    },
  });
}

export function useAdminUpdateOrg(orgId: string) {
  return useOrgAction(orgId, async (body: { tags?: string[]; status?: "active" | "suspended"; billingDiscount?: string | null; reason: string }) => (await api.PATCH("/admin/orgs/{orgId}", { params: { path: { orgId } }, body })).data!);
}

export function useAdminSetSubscription(orgId: string) {
  return useOrgAction(orgId, async (body: { planId?: string; trialEndsAt?: string | null; endsAt?: string | null; fallbackPlanId?: string; reason: string }) => (await api.PUT("/admin/orgs/{orgId}/subscription", { params: { path: { orgId } }, body })).data!);
}

export function useAdminSetOverrides(orgId: string) {
  return useOrgAction(orgId, async (body: { overrides: Record<string, number | boolean | null>; reason: string }) => (await api.PUT("/admin/orgs/{orgId}/entitlement-overrides", { params: { path: { orgId } }, body })).data!);
}

export function useAdminAddNote(orgId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => (await api.POST("/admin/orgs/{orgId}/notes", { params: { path: { orgId } }, body: { text } })).data!,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.adminNotes(orgId) }),
  });
}

export function useAdminUsers(q: string) {
  return useInfiniteQuery({
    queryKey: keys.adminUsers(q),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => (await api.GET("/admin/users", { params: { query: { limit: 100, ...(q ? { q } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })).data!,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useAdminEndSession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      await api.DELETE("/admin/users/{userId}/session", { params: { path: { userId } } });
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["adminUsers"] }),
  });
}

/** Review D-19: plans owners asked for; the open ones by default. */
export function useAdminPlanRequests(open = true) {
  return useQuery({
    queryKey: keys.adminPlanRequests(open),
    queryFn: async () => (await api.GET("/admin/plan-requests", { params: { query: { open } } })).data!,
  });
}

/**
 * Review E-25: closes an open plan request with a reason the owner sees; the overview, the org page and the
 * request lists show it closed.
 */
export function useAdminClosePlanRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, reason }: { requestId: string; reason: string }) =>
      (await api.POST("/admin/plan-requests/{requestId}/close", { params: { path: { requestId } }, body: { reason } })).data!,
    onSuccess: () => {
      for (const key of [["adminPlanRequests"], ["adminOrg"], ["adminOverview"]]) void client.invalidateQueries({ queryKey: key });
    },
  });
}

export function useAdminHealth() {
  return useQuery({
    queryKey: keys.adminHealth(),
    queryFn: async () => (await api.GET("/admin/health")).data!,
  });
}


/** Plans as the platform admin configures them (P57): hidden ones too, the keys a plan may set, the currency. */
export function useAdminPlans() {
  return useQuery({
    queryKey: keys.adminPlans(),
    queryFn: async () => (await api.GET("/admin/plans")).data!,
    // Every view is audited (BR-57): don't refetch on focus.
    refetchOnWindowFocus: false,
  });
}

/** A plan change reaches every org on it: the plan lists, the orgs table and every org detail are stale. */
function usePlanAction<V, R>(call: (v: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: () => {
      for (const key of [keys.adminPlans(), keys.plans(), ["adminOrgs"], ["adminOrg"], ["adminOverview"]]) {
        void client.invalidateQueries({ queryKey: key });
      }
    },
  });
}

export function useAdminCreatePlan() {
  return usePlanAction(async (body: AdminPlanCreate) => (await api.POST("/admin/plans", { body })).data!);
}

export function useAdminUpdatePlan(planId: string) {
  return usePlanAction(async (body: AdminPlanInput) => (await api.PUT("/admin/plans/{planId}", { params: { path: { planId } }, body })).data!);
}

export function useAdminDeletePlan(planId: string) {
  return usePlanAction(async (reason: string) => {
    await api.DELETE("/admin/plans/{planId}", { params: { path: { planId } }, body: { reason } });
  });
}

/** What saving these entitlements would do to the orgs on the plan; changes nothing. */
export function useAdminPlanImpact(planId: string | null, entitlements: Record<string, number | boolean>) {
  return useQuery({
    queryKey: ["adminPlanImpact", planId, entitlements],
    enabled: planId !== null,
    placeholderData: (previous) => previous,
    queryFn: async () => (await api.POST("/admin/plans/{planId}/impact", { params: { path: { planId: planId! } }, body: { entitlements } })).data!,
  });
}

export function useAdminSettings() {
  return useQuery({
    queryKey: keys.adminSettings(),
    queryFn: async () => (await api.GET("/admin/settings")).data!,
    refetchOnWindowFocus: false,
  });
}

export function useAdminUpdateSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      currency?: string;
      publicSignUp?: boolean;
      sessionIdleMinutes?: number;
      supportEmail?: string;
      opsLinks?: OpsLink[];
      bsddLookupAllowed?: boolean;
      nameSuggestionsAllowed?: boolean;
      reason: string;
    }) => (await api.PUT("/admin/settings", { body })).data!,
    onSuccess: (settings) => {
      client.setQueryData(keys.adminSettings(), settings);
      // Review D-57: the health page shows the ops links.
      void client.invalidateQueries({ queryKey: keys.adminHealth() });
      void client.invalidateQueries({ queryKey: ["support"] });
      // The currency is in every plan price.
      void client.invalidateQueries({ queryKey: keys.adminPlans() });
      void client.invalidateQueries({ queryKey: keys.plans() });
    },
  });
}

/** Review D-57: the support inbox (open, handled or all), newest first. Every read is audited: no refetch on focus. */
export function useAdminSupportMessages(status: "open" | "handled" | "all") {
  return useQuery({
    queryKey: keys.adminSupport(status),
    queryFn: async () => (await api.GET("/admin/support-messages", { params: { query: { status } } })).data!,
    refetchOnWindowFocus: false,
  });
}

export function useAdminHandleSupportMessage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ messageId, handled }: { messageId: string; handled: boolean }) =>
      (await api.PATCH("/admin/support-messages/{messageId}", { params: { path: { messageId } }, body: { handled } })).data!,
    onSuccess: () => client.invalidateQueries({ queryKey: ["adminSupport"] }),
  });
}

/** Messages from the public contact form (open, handled or all), newest first. Every read is audited: no refetch on focus. */
export function useAdminContactMessages(status: "open" | "handled" | "all") {
  return useQuery({
    queryKey: keys.adminContact(status),
    queryFn: async () => (await api.GET("/admin/contact-messages", { params: { query: { status } } })).data!,
    refetchOnWindowFocus: false,
  });
}

export function useAdminHandleContactMessage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ messageId, handled }: { messageId: string; handled: boolean }) =>
      (await api.PATCH("/admin/contact-messages/{messageId}", { params: { path: { messageId } }, body: { handled } })).data!,
    onSuccess: () => client.invalidateQueries({ queryKey: ["adminContact"] }),
  });
}

/** Review D-57: every announcement, with how many people dismissed each. */
export function useAdminAnnouncements() {
  return useQuery({
    queryKey: keys.adminAnnouncements(),
    queryFn: async () => (await api.GET("/admin/announcements")).data!,
    // Every read is audited (BR-57): don't refetch on focus.
    refetchOnWindowFocus: false,
  });
}

/** Creates (no id) or changes an announcement; the shell's list is stale too. */
export function useAdminSaveAnnouncement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: AnnouncementInput & { id?: string }) =>
      id
        ? (await api.PUT("/admin/announcements/{announcementId}", { params: { path: { announcementId: id } }, body })).data!
        : (await api.POST("/admin/announcements", { body })).data!,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.adminAnnouncements() });
      void client.invalidateQueries({ queryKey: keys.announcements() });
    },
  });
}

export function useAdminDeleteAnnouncement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (announcementId: string) => {
      await api.DELETE("/admin/announcements/{announcementId}", { params: { path: { announcementId } } });
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.adminAnnouncements() });
      void client.invalidateQueries({ queryKey: keys.announcements() });
    },
  });
}
