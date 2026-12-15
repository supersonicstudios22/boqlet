"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { operations, Schemas } from "@ifc-boq/api";
import { API_BASE_URL } from "@/config";
import { Field, describedBy } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useHydrated } from "@/components/hydration";
import { HumanCheckWidget } from "@/features/human-check/human-check-widget";
import { useHumanCheck } from "@/features/human-check/human-check-context";
import { attributionFrom } from "@/lib/attribution";
import { CONTACT_TOPICS, type ContactTopic } from "./topics";

type ContactRequest = operations["sendContactMessage"]["requestBody"]["content"]["application/json"];

type FieldName = "name" | "email" | "company" | "country" | "topic" | "message" | "consent";
type Values = { name: string; email: string; company: string; country: string; topic: ContactTopic; message: string; consent: boolean };
type Problem = "required" | "tooLong" | "emailInvalid" | "consentRequired" | "invalid";

const LIMITS: Partial<Record<FieldName, number>> = { name: 120, email: 254, company: 200, country: 100, message: 5000 };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The first field to correct, checked as the API checks it (`POST /contact`), so most mistakes never leave the page. */
export function contactProblems(values: Values): Partial<Record<FieldName, Problem>> {
  const problems: Partial<Record<FieldName, Problem>> = {};
  for (const field of ["name", "email", "company", "country", "message"] as const) {
    const value = values[field].trim();
    if (!value && (field === "name" || field === "email" || field === "message")) problems[field] = "required";
    else if (value.length > (LIMITS[field] ?? Infinity)) problems[field] = "tooLong";
  }
  if (!problems.email && !EMAIL.test(values.email.trim())) problems.email = "emailInvalid";
  if (!values.consent) problems.consent = "consentRequired";
  return problems;
}

/**
 * The public site's contact form (mounted by the site at `/{lang}/contact`; no account). Sends name, email, company,
 * country, topic and message with the sender's consent to be contacted, the page's language and path, and where the
 * visitor came from (the page's own `utm_*` and `ref`, no cookies), to `POST /contact`. Bot protection as for sign-up:
 * the form token from `GET /contact`, a hidden field, and the human check's widget when the operator configured one.
 * `locale` is the site language the page is in (the privacy link and the message's language).
 */
export function ContactForm({ locale, defaultTopic = "demo" }: { locale: string; defaultTopic?: ContactTopic }) {
  const t = useTranslations("contact");
  const hydrated = useHydrated();
  const humanCheck = useHumanCheck().config !== null;
  const [values, setValues] = useState<Values>({ name: "", email: "", company: "", country: "", topic: defaultTopic, message: "", consent: false });
  const [problems, setProblems] = useState<Partial<Record<FieldName, Problem>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ name: string; email: string } | null>(null);
  const [challenge, setChallenge] = useState("");
  const [resetSignal, setResetSignal] = useState(0);
  const formToken = useRef<string | null>(null);
  const website = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);

  // The form's token, signed by the server with the time it was issued (a form sent within seconds is a bot's).
  const loadToken = () =>
    fetch(`${API_BASE_URL}/contact`, { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => (r.ok ? (((await r.json()) as Schemas["ContactForm"]).formToken ?? null) : null))
      .catch(() => null)
      .then((token) => {
        formToken.current = token;
      });
  useEffect(() => {
    void loadToken();
  }, []);

  const set = <K extends keyof Values>(field: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [field]: value }));
    setProblems((p) => ({ ...p, [field]: undefined }));
  };

  const focusFirst = (found: Partial<Record<FieldName, Problem>>) => {
    const first = (["name", "email", "company", "country", "topic", "message", "consent"] as const).find((f) => found[f]);
    if (first) form.current?.querySelector<HTMLElement>(`#contact-${first}`)?.focus();
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const found = contactProblems(values);
    setProblems(found);
    setError(null);
    if (Object.keys(found).length) {
      focusFirst(found);
      return;
    }
    if (humanCheck && !challenge) {
      setError(t("errors.humanCheckNeeded"));
      return;
    }
    setBusy(true);
    const body: ContactRequest = {
      name: values.name.trim(),
      email: values.email.trim(),
      topic: values.topic,
      message: values.message.trim(),
      consent: true,
      locale,
      page: window.location.pathname.slice(0, 500),
      website: website.current?.value ?? "",
      formToken: formToken.current ?? undefined,
      ...(values.company.trim() ? { company: values.company.trim() } : {}),
      ...(values.country.trim() ? { country: values.country.trim() } : {}),
      ...(humanCheck ? { challengeResponse: challenge } : {}),
      // Where the visitor came from, from this page's own URL; no cookies.
      attribution: attributionFrom(window.location.search),
    };
    try {
      const response = await fetch(`${API_BASE_URL}/contact`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.ok) {
        setSent({ name: body.name, email: body.email });
        return;
      }
      const failure = (await response.json().catch(() => ({}))) as { code?: string; details?: { field?: string } };
      const field = failure.details?.field;
      if (failure.code === "invalid_body" && field && (["name", "email", "company", "country", "topic", "message", "consent"] as string[]).includes(field)) {
        const server = { [field]: field === "consent" ? "consentRequired" : "invalid" } as Partial<Record<FieldName, Problem>>;
        setProblems(server);
        focusFirst(server);
      } else if (failure.code === "rate_limited") setError(t("errors.rateLimited"));
      else if (failure.code === "human_check_failed") setError(t("errors.humanCheckFailed"));
      else if (failure.code === "invalid_form" || failure.code === "form_expired") {
        setError(t("errors.reload"));
        void loadToken();
      } else setError(t("errors.generic"));
    } catch {
      setError(t("errors.network"));
    } finally {
      setBusy(false);
      // Each answer of the human check is good for one submission.
      if (humanCheck) setResetSignal((n) => n + 1);
    }
  }

  if (sent)
    return (
      <div className="flex flex-col items-start gap-3" role="status" data-testid="contact-sent">
        <p className="font-semibold">{t("sent.title")}</p>
        <p>{t("sent.body", { name: sent.name, email: sent.email })}</p>
        <Button
          variant="outline"
          onClick={() => {
            setValues((v) => ({ ...v, message: "" }));
            setSent(null);
            void loadToken();
          }}
          data-testid="contact-another"
        >
          {t("sent.another")}
        </Button>
      </div>
    );

  const problem = (field: FieldName) => (problems[field] ? t(`problems.${problems[field]}`, { max: LIMITS[field] ?? 0 }) : undefined);
  const control = (field: FieldName) => ({
    id: `contact-${field}`,
    "aria-invalid": problems[field] ? true : undefined,
    "aria-describedby": describedBy(`contact-${field}`, problems[field]),
    "data-testid": `contact-${field}`,
  });
  return (
    <form ref={form} method="post" noValidate onSubmit={submit} className="relative flex flex-col gap-4" data-testid="contact-form">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="contact-name" label={t("fields.name")} error={problem("name")}>
          <Input {...control("name")} autoComplete="name" maxLength={120} required value={values.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <Field id="contact-email" label={t("fields.email")} error={problem("email")}>
          <Input {...control("email")} type="email" autoComplete="email" maxLength={254} required value={values.email} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field id="contact-company" label={t("fields.company")} hint={t("optional")} error={problem("company")}>
          <Input {...control("company")} autoComplete="organization" maxLength={200} value={values.company} onChange={(e) => set("company", e.target.value)} />
        </Field>
        <Field id="contact-country" label={t("fields.country")} hint={t("optional")} error={problem("country")}>
          <Input {...control("country")} autoComplete="country-name" maxLength={100} value={values.country} onChange={(e) => set("country", e.target.value)} />
        </Field>
      </div>
      <Field id="contact-topic" label={t("fields.topic")} error={problem("topic")}>
        <NativeSelect {...control("topic")} className="w-80 max-w-full" value={values.topic} onChange={(e) => set("topic", e.target.value as ContactTopic)}>
          {CONTACT_TOPICS.map((topic) => (
            <option key={topic} value={topic}>
              {t(`topics.${topic}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="contact-message" label={t("fields.message")} hint={t("messageHint")} error={problem("message")}>
        <Textarea
          {...control("message")}
          rows={8}
          maxLength={5000}
          required
          value={values.message}
          onChange={(e) => set("message", e.target.value)}
          className="rounded-[var(--radius)] border border-input bg-control px-2 py-1 text-ui outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
        />
      </Field>
      {/* The honeypot: people don't see or reach it; a bot that fills every field gives itself away. */}
      <label className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
        {t("website")} <input ref={website} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </label>
      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-2">
          <input
            {...control("consent")}
            type="checkbox"
            className="mt-1"
            checked={values.consent}
            onChange={(e) => set("consent", e.target.checked)}
          />
          <span>
            {t.rich("consent", {
              privacy: (chunks) => (
                <a className="text-link underline" href={`/${locale}/privacy`}>
                  {chunks}
                </a>
              ),
            })}
          </span>
        </label>
        {problems.consent && (
          <p id="contact-consent-error" role="alert" className="text-error">
            {problem("consent")}
          </p>
        )}
      </div>
      {humanCheck && <HumanCheckWidget onToken={setChallenge} resetSignal={resetSignal} />}
      {error && (
        <p role="alert" className="text-error" data-testid="contact-error">
          {error}
        </p>
      )}
      <Button type="submit" className="self-start" disabled={!hydrated} loading={busy} data-testid="contact-send">
        {t("send")}
      </Button>
    </form>
  );
}
