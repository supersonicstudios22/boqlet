"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { NotFoundView } from "@/components/errors/not-found-view";
import { InlineError } from "@/components/errors/inline-error";
import { Field } from "@/components/field";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { navItemClass } from "@/components/nav-styles";
import { ThemeSwitch } from "@/components/shell/theme-switch";
import { UserMenu } from "@/components/shell/user-menu";
import { Wordmark } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import { usePageTitle } from "@/lib/page-title";
import {
  useAcceptVendorInvitation,
  useLeaveFirm,
  useOwnerPricebooks,
  usePricingMe,
  useSaveVendorProfile,
  useShareList,
  useVendorFirms,
  useVendorInvitation,
  useVendorProfile,
  type VendorFirm,
} from "./api";
import { usePricingError } from "./errors";
import { Pricebooks } from "./pricebooks";
import { VendorRequest, VendorRequests } from "./vendor-requests";
import { tradesOf } from "./vendors";

const SECTIONS = ["", "requests", "pricebooks", "firms", "profile"] as const;

/**
 * The vendor area (`/vendor`, `area.routes`; F17 §2, F11 vendor side): a vendor's own place, outside any org. Signed in
 * with the same account and session as the app (a vendor may be an org member too, P28), but nothing here is an org's:
 * the vendor's requests, their pricebooks, the firms they are linked to and the list each sees, their profile. The
 * invitation (`/vendor/invite/{token}`) is reached before the person is a vendor.
 */
export function VendorArea({ segments }: { segments: string[] }) {
  const [first, second] = segments;
  if (first === "invite" && second) {
    return (
      <VendorShell vendor={false}>
        <VendorInvitation token={second} />
      </VendorShell>
    );
  }
  return <VendorPages first={first} second={second} />;
}

function VendorPages({ first, second }: { first?: string; second?: string }) {
  const t = useTranslations("pricing.vendorArea");
  const me = usePricingMe();
  if (me.isError && !me.data) return <InlineError error={me.error} onRetry={() => me.refetch()} />;
  if (!me.data) return <LoadingLines />;
  if (!me.data.vendor) {
    return (
      <VendorShell vendor={false}>
        <div className="flex flex-col gap-3" data-testid="vendor-not-vendor">
          <p>{t("notVendor")}</p>
          <Link className="text-link hover:underline" href="/app">
            {t("toApp")}
          </Link>
        </div>
      </VendorShell>
    );
  }
  let page: ReactNode;
  if (!first) page = <VendorHome linkedFirms={me.data.linkedFirms ?? 0} openRequests={me.data.openRequests ?? 0} />;
  else if (first === "requests" && second) page = <VendorRequest invitationId={second} />;
  else if (first === "requests") page = <VendorRequests />;
  else if (first === "pricebooks") page = <Pricebooks vendor canEdit />;
  else if (first === "firms") page = <VendorFirms />;
  else if (first === "profile") page = <VendorProfileForm />;
  else page = <NotFoundView />;
  return <VendorShell vendor>{page}</VendorShell>;
}

function VendorShell({ vendor, children }: { vendor: boolean; children: ReactNode }) {
  const t = useTranslations("pricing.vendorArea");
  usePageTitle(1, t("title"));
  const pathname = usePathname();
  return (
    <div className="flex min-h-dvh flex-col" data-testid="vendor-area">
      <header className="flex h-12 items-center gap-4 border-b border-border px-4">
        <Link href="/vendor">
          <Wordmark />
        </Link>
        <span className="h-5 w-px bg-border" aria-hidden />
        <span className="label-caps text-muted-foreground">{t("title")}</span>
        {vendor && (
          <nav aria-label={t("nav")} className="flex gap-px">
            {SECTIONS.map((s) => {
              const href = s ? `/vendor/${s}` : "/vendor";
              const active = s ? pathname.startsWith(href) : pathname === "/vendor";
              return (
                <Link key={s || "home"} href={href} aria-current={active ? "page" : undefined} className={navItemClass(active)} data-testid={`vendor-nav-${s || "home"}`}>
                  {t(`sections.${s || "home"}`)}
                </Link>
              );
            })}
          </nav>
        )}
        <div className="flex-1" />
        <ThemeSwitch />
        <UserMenu />
      </header>
      <main id="main" className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-8 py-6">
        {children}
      </main>
    </div>
  );
}

/** `/vendor/invite/{token}`: the invitation for the signed-in account; the address must be the invited one. */
function VendorInvitation({ token }: { token: string }) {
  const t = useTranslations("pricing.vendorArea.invitation");
  const message = usePricingError();
  const router = useRouter();
  const preview = useVendorInvitation(token);
  const accept = useAcceptVendorInvitation(token);
  if (preview.isError && !preview.data) return <p data-testid="vendor-invitation-unknown">{t("unknown")}</p>;
  if (!preview.data) return <LoadingLines />;
  const inv = preview.data;
  const open = inv.status === "invited" && !inv.expired;
  return (
    <section className="flex max-w-xl flex-col gap-4" data-testid="vendor-invitation">
      <h1 className="display text-display-sm">{t("title", { org: inv.orgName })}</h1>
      <p>{t("body", { org: inv.orgName, company: inv.companyName ?? "", email: inv.email })}</p>
      {open ? (
        <Button className="self-start" onClick={() => accept.mutate(undefined, { onSuccess: () => router.push("/vendor/firms") })} loading={accept.isPending}
          data-testid="vendor-invitation-accept">
          {t("accept")}
        </Button>
      ) : (
        <p className="text-muted-foreground">{inv.expired ? t("expired") : inv.status === "active" ? t("accepted") : t("closed")}</p>
      )}
      {accept.isError && (
        <p role="alert" className="text-error">
          {message(accept.error)}
        </p>
      )}
    </section>
  );
}

function VendorHome({ linkedFirms, openRequests }: { linkedFirms: number; openRequests: number }) {
  const t = useTranslations("pricing.vendorArea.home");
  const profile = useVendorProfile();
  return (
    <section className="flex flex-col gap-4" data-testid="vendor-home">
      <h1 className="display text-display-sm">{profile.data?.company ?? t("title")}</h1>
      <ul className="grid gap-3 sm:grid-cols-3">
        <HomeCard href="/vendor/requests" label={t("openRequests")} value={openRequests} />
        <HomeCard href="/vendor/firms" label={t("linkedFirms")} value={linkedFirms} />
        <HomeCard href="/vendor/pricebooks" label={t("pricebooks")} />
      </ul>
      <p className="max-w-2xl text-muted-foreground">{t("intro")}</p>
    </section>
  );
}

function HomeCard({ href, label, value }: { href: string; label: string; value?: number }) {
  return (
    <li>
      <Link href={href} className="flex flex-col gap-1 rounded-md border border-border p-4 hover:bg-accent">
        <span className="label-caps text-muted-foreground">{label}</span>
        {value !== undefined && <span className="text-display-sm tabular-nums">{value}</span>}
      </Link>
    </li>
  );
}

/** `/vendor/firms`: each linked firm, the one price list it sees (or none), since when; leave a firm. */
function VendorFirms() {
  const t = useTranslations("pricing.vendorArea.firms");
  const message = usePricingError();
  const firms = useVendorFirms();
  const books = useOwnerPricebooks("vendor");
  const share = useShareList();
  const leave = useLeaveFirm();
  const fmt = useBoqFormat();
  const [confirmLeave, setConfirmLeave] = useState<string | null>(null);
  if (firms.isError && !firms.data) return <InlineError error={firms.error} onRetry={() => firms.refetch()} />;
  if (!firms.data) return <LoadingLines />;
  return (
    <section className="flex flex-col gap-3" data-testid="vendor-firms">
      <h1 className="display text-display-sm">{t("title")}</h1>
      <p className="max-w-2xl text-muted-foreground">{t("intro")}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("firm")}</TableHead>
            <TableHead>{t("status")}</TableHead>
            <TableHead>{t("sees")}</TableHead>
            <TableHead>{t("since")}</TableHead>
            <TableHead className="text-right">{t("requests")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {firms.data.map((f: VendorFirm) => (
            <TableRow key={f.vendorLinkId} data-testid={`vendor-firm-${f.orgName}`}>
              <TableCell>{f.orgName}</TableCell>
              <TableCell>{f.status === "paused" ? t("paused") : t("active")}</TableCell>
              <TableCell>
                <NativeSelect
                  value={f.sharedPricebookId ?? ""}
                  aria-label={t("sees")}
                  disabled={share.isPending}
                  onChange={(e) => share.mutate({ linkId: f.vendorLinkId, pricebookId: e.target.value || null })}
                  data-testid="vendor-firm-share"
                >
                  <option value="">{t("none")}</option>
                  {(books.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </NativeSelect>
              </TableCell>
              <TableCell className="tabular-nums">{f.since && fmt.dateTime(new Date(f.since), { dateStyle: "medium" })}</TableCell>
              <TableCell className="text-right tabular-nums">{f.requestsReceived ?? 0}</TableCell>
              <TableCell>
                <Button size="sm" variant={confirmLeave === f.vendorLinkId ? "destructive" : "ghost"} disabled={leave.isPending}
                  loading={leave.isPending && leave.variables === f.vendorLinkId}
                  onClick={() => (confirmLeave === f.vendorLinkId ? leave.mutate(f.vendorLinkId, { onSuccess: () => setConfirmLeave(null) }) : setConfirmLeave(f.vendorLinkId))}>
                  {confirmLeave === f.vendorLinkId ? t("confirmLeave") : t("leave")}
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {firms.data.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="text-muted-foreground">
                {t("empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {(share.error ?? leave.error) && (
        <p role="alert" className="text-error">
          {message(share.error ?? leave.error)}
        </p>
      )}
    </section>
  );
}

/** `/vendor/profile`: company, trades offered, phone. */
function VendorProfileForm() {
  const profile = useVendorProfile();
  if (profile.isError && !profile.data) return <InlineError error={profile.error} onRetry={() => profile.refetch()} />;
  if (!profile.data) return <LoadingLines />;
  return <ProfileForm key={JSON.stringify(profile.data)} company={profile.data.company} trades={(profile.data.trades ?? []).join(", ")} phone={profile.data.phone ?? ""} />;
}

function ProfileForm(initial: { company: string; trades: string; phone: string }) {
  const t = useTranslations("pricing.vendorArea.profile");
  const message = usePricingError();
  const save = useSaveVendorProfile();
  const [form, setForm] = useState(initial);
  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      data-testid="vendor-profile"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ company: form.company.trim(), trades: tradesOf(form.trades), phone: form.phone.trim() });
      }}
    >
      <h1 className="display text-display-sm">{t("title")}</h1>
      <Field id="vendor-company" label={t("company")}>
        <Input id="vendor-company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} maxLength={200} />
      </Field>
      <Field id="vendor-trades" label={t("trades")} hint={t("tradesHint")}>
        <Input id="vendor-trades" value={form.trades} onChange={(e) => setForm({ ...form, trades: e.target.value })} />
      </Field>
      <Field id="vendor-phone" label={t("phone")}>
        <Input id="vendor-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={64} />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!form.company.trim()} loading={save.isPending}>
          {t("save")}
        </Button>
        {save.isSuccess && <p role="status" className="text-muted-foreground">{t("saved")}</p>}
        {save.isError && (
          <p role="alert" className="text-error">
            {message(save.error)}
          </p>
        )}
      </div>
    </form>
  );
}
