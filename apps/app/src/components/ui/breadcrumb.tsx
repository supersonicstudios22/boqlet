"use client";

import { Fragment } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

/** A typographic mark, not words: the same in every language. */
const SEPARATOR = "›";

export interface Crumb {
  label: string;
  href?: string;
}

/**
 * Where a deep page sits (review C-47, UX-020): "Duplex (sample) › Models › Duplex architecture › v1". The last
 * crumb is the page itself (`aria-current`); the others link up.
 */
export function Breadcrumb({ items }: { items: Crumb[] }) {
  const t = useTranslations("shell");
  return (
    <nav aria-label={t("breadcrumb")} data-testid="breadcrumb">
      <ol className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={`${i}-${c.label}`}>
              <li className="min-w-0 truncate">
                {c.href && !last ? (
                  <Link href={c.href} className="hover:text-foreground hover:underline">
                    {c.label}
                  </Link>
                ) : (
                  <span aria-current={last ? "page" : undefined} className={last ? "text-foreground" : undefined}>
                    {c.label}
                  </span>
                )}
              </li>
              {!last && (
                <li aria-hidden className="select-none">
                  {SEPARATOR}
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
