import { APP_NAME } from "@/config";
import { appUrl } from "@/lib/app-url";

type Env = Record<string, string | undefined>;

/**
 * The placeholders the site's texts may use (`{{name}}`, mostly the legal texts), each filled from the operator's
 * environment when the page renders, so the repository holds no company's details. The list is fixed: content uses
 * only these names. A value that isn't set shows as a visible `[name not set]`, so the operator sees what to fill.
 */
export const PLACEHOLDER_ENV = {
  companyName: "BOQLET_LEGAL_COMPANY_NAME",
  companyAddress: "BOQLET_LEGAL_COMPANY_ADDRESS",
  companyRegistration: "BOQLET_LEGAL_COMPANY_REGISTRATION",
  companyTaxId: "BOQLET_LEGAL_COMPANY_TAX_ID",
  managingDirector: "BOQLET_LEGAL_MANAGING_DIRECTOR",
  contactEmail: "BOQLET_LEGAL_CONTACT_EMAIL",
  privacyEmail: "BOQLET_LEGAL_PRIVACY_EMAIL",
  securityEmail: "BOQLET_LEGAL_SECURITY_EMAIL",
  phone: "BOQLET_LEGAL_PHONE",
  euRepresentative: "BOQLET_LEGAL_EU_REPRESENTATIVE",
  ukRepresentative: "BOQLET_LEGAL_UK_REPRESENTATIVE",
  hostingProvider: "BOQLET_LEGAL_HOSTING_PROVIDER",
  hostingLocation: "BOQLET_LEGAL_HOSTING_LOCATION",
  backupLocation: "BOQLET_LEGAL_BACKUP_LOCATION",
  emailProvider: "BOQLET_LEGAL_EMAIL_PROVIDER",
  governingLaw: "BOQLET_LEGAL_GOVERNING_LAW",
  jurisdiction: "BOQLET_LEGAL_JURISDICTION",
  effectiveDate: "BOQLET_LEGAL_EFFECTIVE_DATE",
  liabilityCap: "BOQLET_LEGAL_LIABILITY_CAP",
} as const;

/** Values that apply while the operator has set none (only where the texts read right without a company's detail). */
const DEFAULTS: Partial<Record<string, string>> = {
  liabilityCap: "the fees paid in the 12 months before the claim",
};

/** Every placeholder's value from the environment; one the operator hasn't set is absent (or its default). */
export function placeholderValues(env: Env = process.env): Record<string, string> {
  const site = appUrl(env);
  const values: Record<string, string> = { appName: APP_NAME };
  if (site) {
    values.siteUrl = site.origin;
    values.siteHost = site.host;
  }
  for (const [name, variable] of Object.entries(PLACEHOLDER_ENV)) {
    const value = env[variable]?.trim() || DEFAULTS[name];
    if (value) values[name] = value;
  }
  return values;
}

/**
 * Whether the site shows the repository's legal texts (`BOQLET_LEGAL_TEXTS=live`). They are drafts that state facts
 * about the operator (hosting, backups, the company), so they go live only when the owner has had them reviewed and
 * made every statement true. Until then `/terms` and `/privacy` show the version the platform admin published, if
 * any, and every legal page says the text is being prepared (and is kept out of search engines).
 */
export function legalTextsLive(env: Env = process.env): boolean {
  return env.BOQLET_LEGAL_TEXTS?.trim().toLowerCase() === "live";
}

/** The marker a placeholder without a value shows. */
export const notSet = (name: string) => `[${name} not set]`;

/**
 * `{{name}}` replaced by its value, or by the visible marker. `{{name?}}` is optional: without a value the whole line
 * that holds it (a paragraph's line, a list item, a table row) is left out instead, for details a company may not
 * have (a phone number). Names are letters only; anything else stays as written.
 */
export function fillPlaceholders(text: string, values: Record<string, string>): string {
  const optionalMissing = /\{\{\s*([A-Za-z]+)\?\s*\}\}/g;
  const kept = text
    .split("\n")
    .filter((line) => ![...line.matchAll(optionalMissing)].some((m) => values[m[1]!] === undefined))
    .join("\n");
  return kept.replace(/\{\{\s*([A-Za-z]+)(\?)?\s*\}\}/g, (_, name: string) => values[name] ?? notSet(name));
}
