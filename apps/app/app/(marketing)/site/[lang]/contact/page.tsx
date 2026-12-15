import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { APP_NAME } from "@/config";
import { ContactForm } from "@/features/contact/contact-form";
import { contactTopic } from "@/features/contact/topics";
import { pagePaths } from "@/features/site/pages";
import { siteMetadata } from "@/features/site/seo";
import { samePath, SiteShell } from "@/features/site/site-shell";
import { siteLang } from "@/features/site/site-page";
import styles from "@/features/site/site.module.css";
import { appUrl } from "@/lib/app-url";
import { serverApiGet } from "@/lib/server-api";

type Props = { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await siteLang(params);
  const t = await getTranslations("site.contact");
  return siteMetadata({ base: appUrl(), lang, paths: await pagePaths("contact"), title: t("metaTitle"), socialTitle: t("metaTitle"), description: t("description") });
}

/** The address people write to: the operator's contact address, else the platform's support address (`GET /support`). */
async function contactEmail(): Promise<string | null> {
  const configured = process.env.BOQLET_LEGAL_CONTACT_EMAIL?.trim();
  if (configured) return configured;
  return (await serverApiGet<{ email?: string | null }>("/support", { revalidate: 300 }))?.email ?? null;
}

/**
 * `/{lang}/contact`: how to reach the people behind boqlet: the contact form (`?topic=pricing` and the like preselect
 * its topic: pricing's Enterprise card, the pilot's access request), and the address as the fallback.
 */
export default async function ContactRoute({ params, searchParams }: Props) {
  const lang = await siteLang(params);
  const t = await getTranslations("site.contact");
  const [email, query] = await Promise.all([contactEmail(), searchParams]);
  const topic = contactTopic(query.topic);
  return (
    <SiteShell lang={lang} section="contact" switchPaths={samePath("/contact")}>
      <main id="main" className={styles.main}>
        <div className={styles.head}>
          <p className="label-caps text-muted-foreground">{t("label")}</p>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.lead}>{t("lead")}</p>
        </div>
        <section className="flex max-w-[62ch] flex-col gap-4" aria-labelledby="contact-form-title" data-testid="contact-form-section">
          <h2 id="contact-form-title" className="label-caps text-muted-foreground">
            {t("formTitle")}
          </h2>
          <ContactForm locale={lang} {...(topic ? { defaultTopic: topic } : {})} />
        </section>
        <section className="flex max-w-[62ch] flex-col gap-2" data-testid="contact-address">
          <h2 className="label-caps text-muted-foreground">{t("email")}</h2>
          <p className="text-[19px]">
            {email
              ? t.rich("emailLine", {
                  email,
                  link: (chunks) => (
                    <a className={styles.link} href={`mailto:${email}`}>
                      {chunks}
                    </a>
                  ),
                })
              : t("noEmail")}
          </p>
        </section>
        <p className="max-w-[62ch] text-muted-foreground">{t("users", { appName: APP_NAME })}</p>
      </main>
    </SiteShell>
  );
}
