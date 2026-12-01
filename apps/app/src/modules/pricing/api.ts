"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createPricingApiClient, type PricingSchemas } from "@ifc-boq/pricing-api";
import { currentAccessToken } from "@/api/client";
import { keys } from "@/api/keys";
import { throwOnApiError } from "@/api/errors";
import { API_BASE_URL } from "@/config";

/**
 * The module's API client (`packages/pricing-api`, generated from `openapi-pricing.yaml`) and its queries. The core's
 * client never knows these routes (P36); the session, bearer token and error handling are the core's.
 */
export const pricingApi = createPricingApiClient({ baseUrl: API_BASE_URL, getAccessToken: () => currentAccessToken(), middleware: [throwOnApiError] });

export type Estimate = PricingSchemas["Estimate"];
export type EstimateLine = PricingSchemas["EstimateLine"];
export type EstimateSection = PricingSchemas["EstimateSection"];
export type EstimateLineInput = PricingSchemas["EstimateLineInput"];
export type RateEntry = PricingSchemas["RateEntry"];
export type RateEntryInput = PricingSchemas["RateEntryInput"];
export type ModuleSettings = PricingSchemas["ModuleSettings"];
export type Pricebook = PricingSchemas["Pricebook"];
export type PricebookItem = PricingSchemas["PricebookItem"];
export type PricebookItemInput = PricingSchemas["PricebookItemInput"];
export type PricebookImportResult = PricingSchemas["PricebookImportResult"];
export type PriceSearchResult = PricingSchemas["PriceSearchResult"];
export type PriceMatch = PricingSchemas["PriceMatch"];

/** Query keys of the module: all under `pricing`, so one invalidation reaches them. */
export const pricingKeys = {
  all: ["pricing"] as const,
  estimate: (boqId: string, revisionId?: string | null) => ["pricing", "estimate", boqId, revisionId ?? "working"] as const,
  rates: (orgId: string) => ["pricing", "rates", orgId] as const,
  settings: (orgId: string) => ["pricing", "settings", orgId] as const,
  pricebooks: (orgId: string) => ["pricing", "pricebooks", orgId] as const,
  items: (pricebookId: string, q: string) => ["pricing", "items", pricebookId, q] as const,
  search: (orgId: string, q: string, unit: string | null) => ["pricing", "search", orgId, q, unit ?? "*"] as const,
  matches: (orgId: string) => ["pricing", "matches", orgId] as const,
};

/** Requests over 1 MiB are refused (`413`): a large change is sent in parts of this many items. */
export const BATCH_ITEMS = 2000;

export function useEstimate(boqId: string, runId: string | null, revisionId?: string | null) {
  return useQuery({
    // The run is part of the key: a new run (new quantities, new lines) reads the estimate again (F20 §2 "Follows the BoQ").
    queryKey: [...pricingKeys.estimate(boqId, revisionId), runId ?? "none"],
    queryFn: async () =>
      (await pricingApi.GET("/pricing/boqs/{boqId}/estimate", { params: { path: { boqId }, query: revisionId ? { revisionId } : {} } })).data!,
  });
}

/** Changes to the working estimate answer the estimate; the cache takes it under its run's key. */
function useEstimateWrite<V>(boqId: string, write: (v: V) => Promise<Estimate>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: (estimate) => {
      queryClient.setQueryData([...pricingKeys.estimate(boqId), estimate.runId ?? "none"], estimate);
      void queryClient.invalidateQueries({ queryKey: ["pricing", "matches"] });
    },
  });
}

export function useSetEstimateLines(boqId: string) {
  return useEstimateWrite(boqId, async (lines: EstimateLineInput[]) =>
    (await pricingApi.POST("/pricing/boqs/{boqId}/estimate/lines/batch", { params: { path: { boqId } }, body: { lines } })).data!,
  );
}

export function useEstimateSettings(boqId: string) {
  return useEstimateWrite(boqId, async (taxPct: string | null) =>
    (await pricingApi.PUT("/pricing/boqs/{boqId}/estimate", { params: { path: { boqId } }, body: { taxPct } })).data!,
  );
}

export function useFillRemembered(boqId: string) {
  return useEstimateWrite(boqId, async () =>
    (await pricingApi.POST("/pricing/boqs/{boqId}/estimate/fill-remembered", { params: { path: { boqId } } })).data!.estimate,
  );
}

/** The priced BoQ (the working workbook with the Rate column filled): a core export job, listed on the Exports tab. */
export function useExportEstimate(boqId: string) {
  return useMutation({
    mutationFn: async () => {
      await pricingApi.POST("/pricing/boqs/{boqId}/estimate/export", { params: { path: { boqId } } });
    },
  });
}

export function usePriceSearch(orgId: string, q: string, unit: string | null) {
  return useQuery({
    queryKey: pricingKeys.search(orgId, q, unit),
    queryFn: async () =>
      (await pricingApi.GET("/pricing/orgs/{orgId}/price-search", { params: { path: { orgId }, query: { q: q || undefined, unit: unit ?? undefined, limit: 50 } } })).data!,
  });
}

export function usePricebooks(orgId: string) {
  return useQuery({
    queryKey: pricingKeys.pricebooks(orgId),
    queryFn: async () => (await pricingApi.GET("/pricing/orgs/{orgId}/pricebooks", { params: { path: { orgId } } })).data!,
  });
}

/** Every item of a pricebook (pages of 1000), filtered by text. */
export function usePricebookItems(pricebookId: string, q: string) {
  return useQuery({
    queryKey: pricingKeys.items(pricebookId, q),
    queryFn: async () => {
      const items: PricebookItem[] = [];
      let cursor: string | undefined;
      do {
        const page = (await pricingApi.GET("/pricing/pricebooks/{pricebookId}/items", { params: { path: { pricebookId }, query: { cursor, limit: 1000, q: q || undefined } } })).data!;
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
  });
}

/** Pricebook changes: every pricebook query of the org reads again, and estimates may price differently. */
function usePricebookWrite<V, R>(write: (v: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => {
      for (const part of ["pricebooks", "items", "search", "matches", "estimate"]) void queryClient.invalidateQueries({ queryKey: ["pricing", part] });
    },
  });
}

export function useCreatePricebook(orgId: string) {
  return usePricebookWrite(async (body: { name: string; currency?: string }) =>
    (await pricingApi.POST("/pricing/orgs/{orgId}/pricebooks", { params: { path: { orgId } }, body: { name: body.name, currency: body.currency ?? "" } })).data!,
  );
}

export function useCopyPricebook() {
  return usePricebookWrite(async (pricebookId: string) => (await pricingApi.POST("/pricing/pricebooks/{pricebookId}/copy", { params: { path: { pricebookId } }, body: {} })).data!);
}

export function useDeletePricebook() {
  return usePricebookWrite(async (pricebookId: string) => {
    await pricingApi.DELETE("/pricing/pricebooks/{pricebookId}", { params: { path: { pricebookId } } });
  });
}

/** Add, change and delete items, in parts of `BATCH_ITEMS` (each part all or nothing). */
export function useSaveItems(pricebookId: string) {
  return usePricebookWrite(async (batch: { upsert?: PricebookItemInput[]; delete?: string[] }) => {
    const upsert = batch.upsert ?? [];
    const remove = batch.delete ?? [];
    let book: Pricebook | undefined;
    for (let i = 0; i === 0 || i < Math.max(upsert.length, remove.length); i += BATCH_ITEMS) {
      const body = { upsert: upsert.slice(i, i + BATCH_ITEMS), delete: remove.slice(i, i + BATCH_ITEMS) };
      book = (await pricingApi.POST("/pricing/pricebooks/{pricebookId}/items/batch", { params: { path: { pricebookId } }, body })).data!;
    }
    return book!;
  });
}

/** The file's proposed changes; saves nothing (F20 §1). */
export function useImportPricebook(pricebookId: string) {
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return (
        await pricingApi.POST("/pricing/pricebooks/{pricebookId}/import", {
          params: { path: { pricebookId } },
          body: form as never,
          bodySerializer: (b: unknown) => b as FormData,
        })
      ).data!;
    },
  });
}

export async function pricebookCsv(pricebookId: string, empty: boolean): Promise<Blob> {
  const { data } = await pricingApi.GET("/pricing/pricebooks/{pricebookId}/items.csv", { params: { path: { pricebookId }, query: { empty } }, parseAs: "blob" });
  return data as unknown as Blob;
}

export function usePriceMatches(orgId: string) {
  return useQuery({
    queryKey: pricingKeys.matches(orgId),
    queryFn: async () => (await pricingApi.GET("/pricing/orgs/{orgId}/price-matches", { params: { path: { orgId } } })).data!,
  });
}

export function useDeletePriceMatch() {
  return usePricebookWrite(async (matchId: string) => {
    await pricingApi.DELETE("/pricing/price-matches/{matchId}", { params: { path: { matchId } } });
  });
}

export function useRates(orgId: string) {
  return useQuery({
    queryKey: pricingKeys.rates(orgId),
    queryFn: async () => (await pricingApi.GET("/pricing/orgs/{orgId}/rates", { params: { path: { orgId } } })).data!,
  });
}

export function useSaveRates(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (batch: { upsert?: RateEntryInput[]; delete?: string[] }) =>
      (await pricingApi.POST("/pricing/orgs/{orgId}/rates/batch", { params: { path: { orgId } }, body: batch })).data!,
    onSuccess: (rates) => {
      queryClient.setQueryData(pricingKeys.rates(orgId), rates);
      // Every estimate of the org may price differently now.
      void queryClient.invalidateQueries({ queryKey: ["pricing", "estimate"] });
    },
  });
}

export function usePricingSettings(orgId: string) {
  return useQuery({
    queryKey: pricingKeys.settings(orgId),
    queryFn: async () => (await pricingApi.GET("/pricing/orgs/{orgId}/settings", { params: { path: { orgId } } })).data!,
  });
}

export function useSavePricingSettings(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (settings: ModuleSettings) =>
      (await pricingApi.PUT("/pricing/orgs/{orgId}/settings", { params: { path: { orgId } }, body: settings })).data!,
    onSuccess: (saved) => {
      queryClient.setQueryData(pricingKeys.settings(orgId), saved);
      void queryClient.invalidateQueries({ queryKey: ["pricing", "estimate"] });
    },
  });
}

// ───────────────────────────── vendors (F17, D-62) ─────────────────────────────

export type VendorLink = PricingSchemas["VendorLink"];
export type VendorInvite = PricingSchemas["VendorInvite"];
export type VendorFirm = PricingSchemas["VendorFirm"];
export type VendorProfile = PricingSchemas["VendorProfile"];

export const vendorKeys = {
  directory: (orgId: string) => ["pricing", "vendors", orgId] as const,
  me: ["pricing", "vendor-me"] as const,
  invitation: (token: string) => ["pricing", "vendor-invitation", token] as const,
  profile: ["pricing", "vendor-profile"] as const,
  firms: ["pricing", "vendor-firms"] as const,
  admin: ["pricing", "admin-vendors"] as const,
};

/** The org's vendor directory (invited and active links). */
export function useVendors(orgId: string) {
  return useQuery({
    queryKey: vendorKeys.directory(orgId),
    queryFn: async () => (await pricingApi.GET("/pricing/orgs/{orgId}/vendors", { params: { path: { orgId } } })).data!,
  });
}

function useVendorWrite<V, R>(write: (v: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => {
      for (const part of ["vendors", "offer-requests", "offer-invitations"]) void queryClient.invalidateQueries({ queryKey: ["pricing", part] });
    },
  });
}

export function useInviteVendor(orgId: string) {
  return useVendorWrite(async (body: VendorInvite) => (await pricingApi.POST("/pricing/orgs/{orgId}/vendors", { params: { path: { orgId } }, body })).data!);
}

export function useUpdateVendor() {
  return useVendorWrite(async ({ id, ...body }: { id: string; companyName?: string; contactName?: string; trades?: string[] }) =>
    (await pricingApi.PATCH("/pricing/vendor-links/{vendorLinkId}", { params: { path: { vendorLinkId: id } }, body })).data!,
  );
}

export function useRemoveVendor() {
  return useVendorWrite(async (id: string) => {
    await pricingApi.DELETE("/pricing/vendor-links/{vendorLinkId}", { params: { path: { vendorLinkId: id } } });
  });
}

export function useResendVendor() {
  return useVendorWrite(async (id: string) => (await pricingApi.POST("/pricing/vendor-links/{vendorLinkId}/resend", { params: { path: { vendorLinkId: id } } })).data!);
}

/** What the module knows of the person as a vendor (`GET /pricing/me`). */
export function usePricingMe() {
  return useQuery({ queryKey: vendorKeys.me, queryFn: async () => (await pricingApi.GET("/pricing/me")).data! });
}

export function useVendorInvitation(token: string) {
  return useQuery({
    queryKey: vendorKeys.invitation(token),
    queryFn: async () => (await pricingApi.GET("/pricing/vendor-invitations/{token}", { params: { path: { token } } })).data!,
    retry: false,
  });
}

export function useAcceptVendorInvitation(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await pricingApi.POST("/pricing/vendor-invitations/{token}/accept", { params: { path: { token } } })).data!,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["pricing"] });
      void queryClient.invalidateQueries({ queryKey: keys.me() });
    },
  });
}

export function useVendorProfile() {
  return useQuery({ queryKey: vendorKeys.profile, queryFn: async () => (await pricingApi.GET("/pricing/vendor/profile")).data! });
}

export function useSaveVendorProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: VendorProfile) => (await pricingApi.PATCH("/pricing/vendor/profile", { body })).data!,
    onSuccess: (saved) => queryClient.setQueryData(vendorKeys.profile, saved),
  });
}

export function useVendorFirms() {
  return useQuery({ queryKey: vendorKeys.firms, queryFn: async () => (await pricingApi.GET("/pricing/vendor/firms")).data! });
}

export function useShareList() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ linkId, pricebookId }: { linkId: string; pricebookId: string | null }) =>
      (await pricingApi.PATCH("/pricing/vendor/firms/{vendorLinkId}", { params: { path: { vendorLinkId: linkId } }, body: { sharedPricebookId: pricebookId } })).data!,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: vendorKeys.firms }),
  });
}

export function useLeaveFirm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (linkId: string) => {
      await pricingApi.DELETE("/pricing/vendor/firms/{vendorLinkId}", { params: { path: { vendorLinkId: linkId } } });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["pricing"] }),
  });
}

/** The pricebooks a reader lists: an org's, or (`"vendor"`) the vendor's own. */
export type PricebookOwner = { orgId: string } | "vendor";

export function useOwnerPricebooks(owner: PricebookOwner) {
  return useQuery({
    queryKey: owner === "vendor" ? (["pricing", "pricebooks", "vendor"] as const) : pricingKeys.pricebooks(owner.orgId),
    queryFn: async () =>
      owner === "vendor"
        ? (await pricingApi.GET("/pricing/vendor/pricebooks")).data!
        : (await pricingApi.GET("/pricing/orgs/{orgId}/pricebooks", { params: { path: { orgId: owner.orgId } } })).data!,
  });
}

export function useCreateOwnerPricebook(owner: PricebookOwner) {
  return usePricebookWrite(async (body: { name: string; currency?: string }) =>
    owner === "vendor"
      ? (await pricingApi.POST("/pricing/vendor/pricebooks", { body: { name: body.name, currency: body.currency ?? "" } })).data!
      : (await pricingApi.POST("/pricing/orgs/{orgId}/pricebooks", { params: { path: { orgId: owner.orgId } }, body: { name: body.name, currency: body.currency ?? "" } })).data!,
  );
}

export function useAdminVendors() {
  return useQuery({ queryKey: vendorKeys.admin, queryFn: async () => (await pricingApi.GET("/pricing/admin/vendors", { params: { query: { limit: 500 } } })).data! });
}

