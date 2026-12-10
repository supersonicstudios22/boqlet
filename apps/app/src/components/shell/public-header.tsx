import Link from "next/link";
import { useTranslations } from "next-intl";
import { APP_NAME } from "@/config";
import { cn } from "@/lib/utils";
import { Wordmark } from "./logo";

/** The signed-out pages' small header (P66): the still wordmark, home to the landing page. */
export function PublicHeader({ className }: { className?: string }) {
  const t = useTranslations("landing.nav");
  return (
    <header className={cn("mx-auto flex w-full max-w-3xl px-6 pt-6", className)}>
      <Link href="/" aria-label={t("home", { appName: APP_NAME })}>
        <Wordmark className="text-[22px]" />
      </Link>
    </header>
  );
}
