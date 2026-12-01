"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createPricingApiClient, type PricingSchemas } from "@ifc-boq/pricing-api";
import { currentAccessToken } from "@/api/client";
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
export type RateEntry = PricingSchemas["RateEntry"];
export type RateEntryInput = PricingSchemas["RateEntryInput"];
export type ModuleSettings = PricingSchemas["ModuleSettings"];

/** Query keys of the module: all under `pricing`, so one invalidation reaches them. */
export const pricingKeys = {
  all: ["pricing"] as const,
  estimate: (boqId: string, revisionId?: string | null) => ["pricing", "estimate", boqId, revisionId ?? "working"] as const,
  rates: (orgId: string) => ["pricing", "rates", orgId] as const,
  settings: (orgId: string) => ["pricing", "settings", orgId] as const,
};

export function useEstimate(boqId: string, runId: string | null) {
  return useQuery({
    // The run is part of the key: a new run (new quantities, new lines) reads the estimate again (F20 §2 "Follows the BoQ").
    queryKey: [...pricingKeys.estimate(boqId), runId ?? "none"],
    queryFn: async () => (await pricingApi.GET("/pricing/boqs/{boqId}/estimate", { params: { path: { boqId } } })).data!,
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
