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

// ───────────────────────────── offer requests (F11, D-63) ─────────────────────────────

export type OfferRequest = PricingSchemas["OfferRequest"];
export type OfferRequestCreate = PricingSchemas["OfferRequestCreate"];
export type OfferRequestLine = PricingSchemas["OfferRequestLine"];
export type OfferInvitation = PricingSchemas["OfferInvitation"];
export type Offer = PricingSchemas["Offer"];
export type OfferSave = PricingSchemas["OfferSave"];
export type Comparison = PricingSchemas["Comparison"];
export type VendorRequestSummary = PricingSchemas["VendorRequestSummary"];
export type VendorRequestDetail = PricingSchemas["VendorRequestDetail"];
export type VendorChoice = PricingSchemas["VendorChoice"];

export const offerKeys = {
  requests: (projectId: string, boqId: string) => ["pricing", "offer-requests", projectId, boqId] as const,
  request: (id: string) => ["pricing", "offer-requests", "one", id] as const,
  invitations: (id: string) => ["pricing", "offer-invitations", id] as const,
  comparison: (id: string, fill: boolean) => ["pricing", "offer-comparison", id, fill] as const,
  mine: ["pricing", "vendor-requests"] as const,
  myRequest: (id: string) => ["pricing", "vendor-requests", id] as const,
  myLines: (id: string) => ["pricing", "vendor-requests", id, "lines"] as const,
  myOffer: (id: string) => ["pricing", "vendor-requests", id, "offer"] as const,
};

export function useOfferRequests(projectId: string, boqId: string) {
  return useQuery({
    queryKey: offerKeys.requests(projectId, boqId),
    queryFn: async () => (await pricingApi.GET("/pricing/projects/{projectId}/offer-requests", { params: { path: { projectId }, query: { boqId } } })).data!,
  });
}

export function useOfferRequest(id: string) {
  return useQuery({
    queryKey: offerKeys.request(id),
    queryFn: async () => (await pricingApi.GET("/pricing/offer-requests/{offerRequestId}", { params: { path: { offerRequestId: id } } })).data!,
  });
}

export function useOfferInvitations(id: string) {
  return useQuery({
    queryKey: offerKeys.invitations(id),
    queryFn: async () => (await pricingApi.GET("/pricing/offer-requests/{offerRequestId}/invitations", { params: { path: { offerRequestId: id } } })).data!,
  });
}

export function useOfferComparison(id: string, fillMissingWithMedian: boolean) {
  return useQuery({
    queryKey: offerKeys.comparison(id, fillMissingWithMedian),
    queryFn: async () =>
      (await pricingApi.GET("/pricing/offer-requests/{offerRequestId}/comparison", { params: { path: { offerRequestId: id }, query: { fillMissingWithMedian } } })).data!,
  });
}

/** A change to requests: every request query reads again. */
function useOfferWrite<V, R>(write: (v: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => {
      for (const part of ["offer-requests", "offer-invitations", "offer-comparison", "vendors"]) void queryClient.invalidateQueries({ queryKey: ["pricing", part] });
    },
  });
}

export function useSendOfferRequest(boqId: string) {
  return useOfferWrite(async (body: OfferRequestCreate) =>
    (await pricingApi.POST("/pricing/boqs/{boqId}/offer-requests", { params: { path: { boqId } }, body })).data!,
  );
}

export function useSendUpdate(id: string) {
  return useOfferWrite(async (body: { dryRun?: boolean; note?: string }) =>
    (await pricingApi.POST("/pricing/offer-requests/{offerRequestId}/updates", { params: { path: { offerRequestId: id } }, body })).data!,
  );
}

export function useRequestAction(id: string) {
  return useOfferWrite(async (action: { kind: "close" } | { kind: "cancel" } | { kind: "extend"; deadline: string }) => {
    const path = { params: { path: { offerRequestId: id } } };
    if (action.kind === "close") return (await pricingApi.POST("/pricing/offer-requests/{offerRequestId}/close", path)).data!;
    if (action.kind === "cancel") return (await pricingApi.POST("/pricing/offer-requests/{offerRequestId}/cancel", path)).data!;
    return (await pricingApi.POST("/pricing/offer-requests/{offerRequestId}/extend", { ...path, body: { deadline: action.deadline } })).data!;
  });
}

export function useAddInvitations(id: string) {
  return useOfferWrite(async (vendors: VendorChoice[]) =>
    (await pricingApi.POST("/pricing/offer-requests/{offerRequestId}/invitations", { params: { path: { offerRequestId: id } }, body: { vendors } })).data!,
  );
}

export function useInvitationAction() {
  return useOfferWrite(async ({ invitationId, kind }: { invitationId: string; kind: "remind" | "revoke" }) => {
    if (kind === "remind") await pricingApi.POST("/pricing/offer-invitations/{invitationId}/remind", { params: { path: { invitationId } } });
    else await pricingApi.DELETE("/pricing/offer-invitations/{invitationId}", { params: { path: { invitationId } } });
  });
}

// ── the vendor side ──

export function useMyRequests() {
  return useQuery({ queryKey: offerKeys.mine, queryFn: async () => (await pricingApi.GET("/pricing/vendor/requests")).data! });
}

export function useMyRequest(invitationId: string) {
  return useQuery({
    queryKey: offerKeys.myRequest(invitationId),
    queryFn: async () => (await pricingApi.GET("/pricing/vendor/requests/{invitationId}", { params: { path: { invitationId } } })).data!,
  });
}

export function useMyRequestLines(invitationId: string) {
  return useQuery({
    queryKey: offerKeys.myLines(invitationId),
    queryFn: async () => (await pricingApi.GET("/pricing/vendor/requests/{invitationId}/lines", { params: { path: { invitationId } } })).data!,
  });
}

export function useMyOffer(invitationId: string) {
  return useQuery({
    queryKey: offerKeys.myOffer(invitationId),
    queryFn: async () => (await pricingApi.GET("/pricing/vendor/requests/{invitationId}/offer", { params: { path: { invitationId } } })).data!,
  });
}

/** A change to the vendor's offer: the answer is the offer; the request (its status) and the list read again. */
function useMyOfferWrite<V>(invitationId: string, write: (v: V) => Promise<Offer>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: (offer) => {
      queryClient.setQueryData(offerKeys.myOffer(invitationId), offer);
      void queryClient.invalidateQueries({ queryKey: offerKeys.mine, exact: true });
      void queryClient.invalidateQueries({ queryKey: offerKeys.myRequest(invitationId), exact: true });
    },
  });
}

export function useSaveMyOffer(invitationId: string) {
  return useMyOfferWrite(invitationId, async (body: OfferSave) =>
    (await pricingApi.PUT("/pricing/vendor/requests/{invitationId}/offer", { params: { path: { invitationId } }, body })).data!,
  );
}

export function useFillMyOffer(invitationId: string) {
  return useMyOfferWrite(invitationId, async () =>
    (await pricingApi.POST("/pricing/vendor/requests/{invitationId}/offer/fill", { params: { path: { invitationId } } })).data!.offer,
  );
}

export function useSubmitMyOffer(invitationId: string) {
  return useMyOfferWrite(invitationId, async (kind: "submit" | "withdraw") =>
    kind === "submit"
      ? (await pricingApi.POST("/pricing/vendor/requests/{invitationId}/offer/submit", { params: { path: { invitationId } } })).data!
      : (await pricingApi.POST("/pricing/vendor/requests/{invitationId}/offer/withdraw", { params: { path: { invitationId } } })).data!,
  );
}

export function useImportMyOffer(invitationId: string) {
  return useMyOfferWrite(invitationId, async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return (
      await pricingApi.POST("/pricing/vendor/requests/{invitationId}/offer/import", {
        params: { path: { invitationId } },
        body: form as never,
        bodySerializer: (b: unknown) => b as FormData,
      })
    ).data!;
  });
}

export function useDeclineRequest(invitationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reason: string) =>
      (await pricingApi.POST("/pricing/vendor/requests/{invitationId}/decline", { params: { path: { invitationId } }, body: { reason } })).data!,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: offerKeys.mine }),
  });
}

export async function requestWorkbook(invitationId: string): Promise<Blob> {
  const { data } = await pricingApi.GET("/pricing/vendor/requests/{invitationId}/request.xlsx", { params: { path: { invitationId } }, parseAs: "blob" });
  return data as unknown as Blob;
}

export function useVendorPriceSearch(q: string, unit: string | null) {
  return useQuery({
    queryKey: ["pricing", "vendor-search", q, unit ?? "*"] as const,
    queryFn: async () => (await pricingApi.GET("/pricing/vendor/price-search", { params: { query: { q: q || undefined, unit: unit ?? undefined, limit: 50 } } })).data!,
  });
}
