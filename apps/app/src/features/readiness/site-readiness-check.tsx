"use client";

import { useHumanCheck } from "@/features/human-check/human-check-context";
import { HumanCheckWidget } from "@/features/human-check/human-check-widget";
import { ReadinessCheck } from "./readiness-check";

/**
 * The readiness check as the public site mounts it (`/{lang}/ifc-check`): the guides link to the site's blog in the
 * page's language (the blog redirects a post's key or English slug to the localized one), and the human check's widget
 * takes the slot when the operator configured a provider. Without one there is no widget, so the check doesn't wait
 * for an answer that never comes (the API then asks for none either).
 */
export function SiteReadinessCheck({ lang, maxMb, signUpHref }: { lang: string; maxMb: number; signUpHref: string }) {
  const { config } = useHumanCheck();
  return (
    <ReadinessCheck
      maxMb={maxMb}
      signUpHref={signUpHref}
      guideHref={(slug) => `/${lang}/blog/${encodeURIComponent(slug)}`}
      humanCheck={config ? (slot) => <HumanCheckWidget onToken={(token) => slot.onChange(token || null)} resetSignal={slot.resetKey} /> : undefined}
    />
  );
}
