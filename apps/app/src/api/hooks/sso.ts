"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";

export type OrgDomain = Schemas["OrgDomain"];
export type SsoConnection = Schemas["SsoConnection"];
export type SsoConnectionUpdate = Schemas["SsoConnectionUpdate"];
export type SsoDefaultRole = Schemas["SsoDefaultRole"];
export type ScimTokenInfo = Schemas["ScimTokenInfo"];
export type ScimTokenCreated = Schemas["ScimTokenCreated"];

/** Review D-51: the org's claimed email domains (owners and admins). */
export function useOrgDomains(orgId: string, enabled = true) {
  return useQuery({
    queryKey: keys.orgDomains(orgId),
    enabled,
    queryFn: async () => (await api.GET("/orgs/{orgId}/domains", { params: { path: { orgId } } })).data!,
  });
}

/** The org's OIDC connection, or null when it has none (`204`). */
export function useSsoConnection(orgId: string, enabled = true) {
  return useQuery({
    queryKey: keys.sso(orgId),
    enabled,
    queryFn: async () => {
      const { data, response } = await api.GET("/orgs/{orgId}/sso", { params: { path: { orgId } } });
      return response.status === 204 ? null : (data ?? null);
    },
  });
}

/** When the org's SCIM token was made and last used, or null when it has none (`204`). */
export function useScimToken(orgId: string, enabled = true) {
  return useQuery({
    queryKey: keys.scimToken(orgId),
    enabled,
    queryFn: async () => {
      const { data, response } = await api.GET("/orgs/{orgId}/scim/token", { params: { path: { orgId } } });
      return response.status === 204 ? null : (data ?? null);
    },
  });
}

/** The mutations of Settings > Sign-in; each refreshes what it changed. Errors are shown by the section. */
export function useSsoMutations(orgId: string) {
  const client = useQueryClient();
  const path = { params: { path: { orgId } } };
  const refresh = (key: readonly unknown[]) => () => client.invalidateQueries({ queryKey: key });
  return {
    addDomain: useMutation({
      mutationFn: async (domain: string) => (await api.POST("/orgs/{orgId}/domains", { ...path, body: { domain } })).data!,
      onSuccess: refresh(keys.orgDomains(orgId)),
      onError: () => {},
    }),
    verifyDomain: useMutation({
      mutationFn: async (domain: string) =>
        (await api.POST("/orgs/{orgId}/domains/{domain}/verify", { params: { path: { orgId, domain } } })).data!,
      onSuccess: refresh(keys.orgDomains(orgId)),
      onError: () => {},
    }),
    removeDomain: useMutation({
      mutationFn: async (domain: string) => api.DELETE("/orgs/{orgId}/domains/{domain}", { params: { path: { orgId, domain } } }),
      onSuccess: refresh(keys.orgDomains(orgId)),
      onError: () => {},
    }),
    saveConnection: useMutation({
      mutationFn: async (body: SsoConnectionUpdate) => (await api.PUT("/orgs/{orgId}/sso", { ...path, body })).data!,
      onSuccess: refresh(keys.sso(orgId)),
      onError: () => {},
    }),
    deleteConnection: useMutation({
      mutationFn: async () => api.DELETE("/orgs/{orgId}/sso", path),
      onSuccess: refresh(keys.sso(orgId)),
    }),
    createScimToken: useMutation({
      mutationFn: async () => (await api.POST("/orgs/{orgId}/scim/token", path)).data!,
      onSuccess: refresh(keys.scimToken(orgId)),
    }),
    revokeScimToken: useMutation({
      mutationFn: async () => api.DELETE("/orgs/{orgId}/scim/token", path),
      onSuccess: refresh(keys.scimToken(orgId)),
    }),
  };
}
