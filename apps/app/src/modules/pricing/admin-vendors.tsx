"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import { useAdminVendors } from "./api";

/** The module's counters on the console's overview (`admin.metrics`), as the core's `GET /admin/overview` carries them. */
const TILES = ["vendors", "vendorLinks", "pricebooks", "offerRequests", "offersSubmitted"] as const;

/**
 * The admin console's Vendors section (`admin.sections`, F19, D-62): every vendor account with counts only (orgs
 * linked, pricebooks, requests received, offers submitted, last activity) and the module's counters for the last 30
 * days. Metadata, never prices, lines or offers (BR-57).
 */
export function AdminVendors() {
  const t = useTranslations("pricing.admin");
  const vendors = useAdminVendors();
  const fmt = useBoqFormat();
  const overview = useQuery({
    queryKey: ["admin", "overview", "pricing"],
    queryFn: async () => (await api.GET("/admin/overview")).data!,
  });
  if (vendors.isError && !vendors.data) return <InlineError error={vendors.error} onRetry={() => vendors.refetch()} />;
  if (!vendors.data) return <LoadingLines />;
  return (
    <section className="flex flex-col gap-4" data-testid="admin-vendors">
      <h1 className="display text-display-sm">{t("title")}</h1>
      {overview.data && (
        <ul className="grid gap-3 sm:grid-cols-5">
          {TILES.map((key) => (
            <li key={key} className="flex flex-col gap-1 rounded-md border border-border p-3" data-testid={`admin-vendors-tile-${key}`}>
              <span className="label-caps text-muted-foreground">{t(`tiles.${key}`)}</span>
              <span className="text-display-sm tabular-nums">{fmt.number(Number(overview.data.tiles?.[`pricing.${key}`]?.value ?? 0))}</span>
            </li>
          ))}
        </ul>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("name")}</TableHead>
            <TableHead>{t("company")}</TableHead>
            <TableHead className="text-right">{t("orgs")}</TableHead>
            <TableHead className="text-right">{t("pricebooks")}</TableHead>
            <TableHead className="text-right">{t("requests")}</TableHead>
            <TableHead className="text-right">{t("offers")}</TableHead>
            <TableHead>{t("lastActive")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {vendors.data.map((v) => (
            <TableRow key={v.userId}>
              <TableCell>
                {v.name}
                {v.email && <span className="block text-muted-foreground">{v.email}</span>}
              </TableCell>
              <TableCell>{v.company}</TableCell>
              <TableCell className="text-right tabular-nums">{v.orgsLinked}</TableCell>
              <TableCell className="text-right tabular-nums">{v.pricebooks ?? 0}</TableCell>
              <TableCell className="text-right tabular-nums">{v.requestsReceived ?? 0}</TableCell>
              <TableCell className="text-right tabular-nums">{v.offersSubmitted ?? 0}</TableCell>
              <TableCell className="tabular-nums">{v.lastActiveAt ? fmt.dateTime(new Date(v.lastActiveAt), { dateStyle: "medium" }) : t("never")}</TableCell>
            </TableRow>
          ))}
          {vendors.data.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="text-muted-foreground">
                {t("empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </section>
  );
}
