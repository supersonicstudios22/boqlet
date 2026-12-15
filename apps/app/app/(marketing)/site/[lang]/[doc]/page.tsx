import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import type { Schemas } from "@ifc-boq/api";
import { content, isLegalDoc, type LegalDoc } from "@/features/site/content";
import { headingsOf, plain, SiteMarkdown } from "@/features/site/markdown";
import { pagePaths } from "@/features/site/pages";
import { legalTextsLive } from "@/features/site/placeholders";
import { siteMetadata } from "@/features/site/seo";
import { samePath, SiteShell } from "@/features/site/site-shell";
import { siteLang } from "@/features/site/site-page";
import styles from "@/features/site/site.module.css";
import { DEFAULT_SITE_LOCALE, type SiteLocale } from "@/i18n/config";
import { appUrl } from "@/lib/app-url";
import { serverApiGet } from "@/lib/server-api";

type Props = { params: Promise<{ lang: string; doc: string }> };

async function legalDoc(params: Props["params"]): Promise<LegalDoc> {
  const { doc } = await params;
  if (!isLegalDoc(doc)) notFound();
  return doc;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await siteLang(params);
  const doc = await legalDoc(params);
  const text = content.legal(lang, doc);
  if (!text) notFound();
  const t = await getTranslations("site.footer");
  const title = text.title || t(doc);
  const description = text.description ?? plain(text.body.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? title).slice(0, 160);
  const meta = siteMetadata({ base: appUrl(), lang, paths: await pagePaths(doc), title, socialTitle: title, description });
  // Drafts that aren't live yet are not indexed (`BOQLET_LEGAL_TEXTS`).
  return legalTextsLive() ? meta : { ...meta, robots: { index: false, follow: true } };
}

/** The published version people accept at sign-up (terms) or are shown (privacy), when the platform admin has published one (review D-10). */
async function publishedVersion(doc: LegalDoc) {
  if (doc !== "terms" && doc !== "privacy") return null;
  const published = await serverApiGet<Schemas["LegalDocument"]>(`/legal/${doc}`, { revalidate: 60 });
  return published && published.version > 0 && published.publishedAt ? published : null;
}

/**
 * `/{lang}/{doc}`: a legal text (terms, privacy, DPA, subprocessors, trust, imprint) from `content/legal/`, in the
 * page's language or, while it has none, in English. A translation says that the English version prevails. The
 * terms and the privacy notice also show the version the platform admin published (the text people accept).
 */
export default async function LegalRoute({ params }: Props) {
  const lang = await siteLang(params);
  const doc = await legalDoc(params);
  const text = content.legal(lang, doc);
  if (!text) notFound();
  const t = await getTranslations("site.legal");
  const tl = await getTranslations("legal");
  const format = await getFormatter();
  const published = await publishedVersion(doc);
  if (!legalTextsLive()) return <PendingLegal lang={lang} doc={doc} title={text.title} published={published} />;
  const english = text.lang !== lang;
  const toc = headingsOf(text.body);
  return (
    <SiteShell lang={lang} section="legal" switchPaths={samePath(`/${doc}`)}>
      <main id="main" className={styles.main} data-testid={`legal-${doc}`}>
        <div className={styles.head}>
          <h1 className={styles.title} lang={text.lang}>
            {text.title}
          </h1>
          {published && (
            <p className={styles.meta} data-testid="legal-version">
              {tl("version", { version: published.version, date: format.dateTime(new Date(published.publishedAt!), { dateStyle: "long" }) })}
            </p>
          )}
          {text.updated && !published && <p className={styles.meta}>{t("updated", { date: format.dateTime(new Date(`${text.updated}T00:00:00Z`), { dateStyle: "long", timeZone: "UTC" }) })}</p>}
        </div>
        {lang !== DEFAULT_SITE_LOCALE && (
          <p className={styles.note} data-testid="legal-language-note">
            {english ? t("englishOnly") : t("englishPrevails")}
            {!english && (
              <>
                <br />
                <a className={styles.link} href={`/${DEFAULT_SITE_LOCALE}/${doc}`} hrefLang={DEFAULT_SITE_LOCALE}>
                  {t("readEnglish")}
                </a>
              </>
            )}
          </p>
        )}
        {toc.length > 3 && (
          <nav aria-labelledby="legal-contents" className={styles.toc}>
            <h2 id="legal-contents" className="label-caps text-muted-foreground">
              {t("contents")}
            </h2>
            <ol className="flex flex-col gap-1">
              {toc.map((h) => (
                <li key={h.id}>
                  <a className={styles.link} href={`#${h.id}`}>
                    {h.text}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        )}
        <article lang={text.lang}>
          <SiteMarkdown
            text={text.body}
            lang={lang}
            className={styles.prose}
            classes={{ link: styles.link, code: styles.code, pre: styles.pre, table: styles.table, tableWrap: styles.tableWrap, quote: styles.quote }}
            blog={(l, slug) => content.blogPath(l, slug)}
          />
        </article>
      </main>
    </SiteShell>
  );
}

/**
 * A legal page while the repository texts are not live (`BOQLET_LEGAL_TEXTS`): the version the platform admin published
 * (terms and privacy, in the language it was written in), else a note that the text is being prepared.
 */
async function PendingLegal({ lang, doc, title, published }: { lang: SiteLocale; doc: LegalDoc; title: string; published: Schemas["LegalDocument"] | null }) {
  const t = await getTranslations("site.legal");
  const tl = await getTranslations("legal");
  const format = await getFormatter();
  return (
    <SiteShell lang={lang} section="legal" switchPaths={samePath(`/${doc}`)}>
      <main id="main" className={styles.main} data-testid={`legal-${doc}`}>
        <div className={styles.head}>
          <h1 className={styles.title}>{title}</h1>
          {published && (
            <p className={styles.meta} data-testid="legal-version">
              {tl("version", { version: published.version, date: format.dateTime(new Date(published.publishedAt!), { dateStyle: "long" }) })}
            </p>
          )}
        </div>
        {published?.body ? (
          <article>
            <SiteMarkdown
              text={published.body}
              lang={lang}
              className={styles.prose}
              classes={{ link: styles.link, code: styles.code, pre: styles.pre, table: styles.table, tableWrap: styles.tableWrap, quote: styles.quote }}
              blog={(l, slug) => content.blogPath(l, slug)}
            />
          </article>
        ) : (
          <p className={styles.lead} data-testid="legal-pending">
            {t.rich("pending", { link: (chunks) => <a className={styles.link} href={`/${lang}/contact`}>{chunks}</a> })}
          </p>
        )}
      </main>
    </SiteShell>
  );
}
