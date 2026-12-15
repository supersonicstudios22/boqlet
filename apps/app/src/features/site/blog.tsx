import { getFormatter, getTranslations } from "next-intl/server";
import { LANGUAGE_NAMES, type SiteLocale } from "@/i18n/config";
import { cn } from "@/lib/utils";
import { content, type Post } from "./content";
import { LanguageLink } from "./language-link";
import { SiteMarkdown } from "./markdown";
import { sitePath } from "./seo";
import styles from "./site.module.css";

/** A `YYYY-MM-DD` date in the page's language (a date, so no time zone may shift it). */
async function dateText(date: string) {
  const format = await getFormatter();
  return format.dateTime(new Date(`${date}T00:00:00Z`), { dateStyle: "long", timeZone: "UTC" });
}

/** `/{lang}/blog`: the language's posts, newest first; English ones (marked) while the language has few of its own. */
export async function BlogIndex({ lang, entries }: { lang: SiteLocale; entries: { post: Post; english: boolean }[] }) {
  const t = await getTranslations("site.blog");
  return (
    <main id="main" className={styles.main}>
      <div className={styles.head}>
        <p className="label-caps text-muted-foreground">{t("label")}</p>
        <h1 className={styles.title}>{t("title")}</h1>
        <p className={styles.lead}>{t("lead")}</p>
        <p>
          <a className={styles.link} href={`/${lang}/blog/rss.xml`} type="application/rss+xml">
            {t("rss")}
          </a>
        </p>
      </div>
      {entries.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ol className={styles.posts} data-testid="blog-posts">
          {await Promise.all(
            entries.map(async ({ post, english }) => (
              <li key={`${post.lang}/${post.slug}`} className={styles.post}>
                <time className={styles.meta} dateTime={post.date}>
                  {await dateText(post.date)}
                </time>
                <h2 className={styles.postTitle}>
                  <a href={sitePath(post.lang, `/blog/${post.slug}`)} lang={english ? post.lang : undefined} hrefLang={english ? post.lang : undefined}>
                    {post.title}
                  </a>
                  {english && <span className="ml-2 text-[15px] font-normal text-muted-foreground">{t("english")}</span>}
                </h2>
                {post.description && (
                  <p className="text-muted-foreground" lang={english ? post.lang : undefined}>
                    {post.description}
                  </p>
                )}
              </li>
            )),
          )}
        </ol>
      )}
    </main>
  );
}

/** `/{lang}/blog/{slug}`: one post, with its date, tags, the languages it is also written in, and the way on. */
export async function BlogPost({ lang, post, translations }: { lang: SiteLocale; post: Post; translations: Partial<Record<SiteLocale, Post>> }) {
  const t = await getTranslations("site.blog");
  const others = Object.values(translations).filter((p): p is Post => !!p && p.lang !== lang);
  return (
    <main id="main" className={styles.main}>
      <nav aria-label={t("breadcrumb")} className={styles.meta}>
        <a className={styles.link} href={`/${lang}/blog`}>
          {t("all")}
        </a>
      </nav>
      <article className="flex flex-col gap-8">
        <header className={styles.head}>
          <h1 className={styles.title}>{post.title}</h1>
          {post.description && <p className={styles.lead}>{post.description}</p>}
          <p className={cn(styles.meta, "flex flex-wrap gap-x-4")}>
            <time dateTime={post.date}>{t("published", { date: await dateText(post.date) })}</time>
            {post.updated !== post.date && <time dateTime={post.updated}>{t("updated", { date: await dateText(post.updated) })}</time>}
          </p>
          {post.tags.length > 0 && (
            <ul className={styles.tags} aria-label={t("tags")}>
              {post.tags.map((tag) => (
                <li key={tag} className={styles.tag}>
                  {tag}
                </li>
              ))}
            </ul>
          )}
        </header>
        <SiteMarkdown
          text={post.body}
          lang={lang}
          className={styles.prose}
          classes={{ link: styles.link, code: styles.code, pre: styles.pre, table: styles.table, tableWrap: styles.tableWrap, quote: styles.quote }}
          blog={(l, slug) => content.blogPath(l, slug)}
        />
      </article>
      {others.length > 0 && (
        <p className="flex flex-wrap gap-x-3 text-muted-foreground">
          <span>{t("alsoIn")}</span>
          {others.map((p) => (
            <LanguageLink key={p.lang} lang={p.lang} href={sitePath(p.lang, `/blog/${p.slug}`)} current={false} className={styles.link}>
              {LANGUAGE_NAMES[p.lang]}
            </LanguageLink>
          ))}
        </p>
      )}
      <aside className={styles.cta}>
        <h2 className="text-[22px] font-[650]">{t("cta.title")}</h2>
        <p className="text-muted-foreground">{t("cta.body")}</p>
        <p className="flex flex-wrap gap-x-6 gap-y-2">
          <a className={styles.link} href={`/${lang}/pricing`}>
            {t("cta.pricing")}
          </a>
          <a className={styles.link} href={`/${lang}/contact`}>
            {t("cta.contact")}
          </a>
        </p>
      </aside>
    </main>
  );
}
