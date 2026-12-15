"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { PADDLE_JS, withParam, type PaddleClient } from "@/lib/paddle";

/** The part of Paddle.js v2 the page uses (https://developer.paddle.com/paddle-js). */
type PaddleEvent = { name?: string };
type PaddleJs = {
  Environment: { set: (environment: "sandbox") => void };
  Initialize: (options: { token: string; eventCallback?: (event: PaddleEvent) => void }) => void;
};

/**
 * Loads Paddle.js (with the page's CSP nonce) and initialises it with the client-side token: Paddle.js opens the
 * checkout for the `_ptxn` transaction in the URL by itself (Paddle's default payment link). A completed checkout goes
 * back to the billing page with `checkout=success`; a closed one goes back without.
 */
export function PaddleCheckout({ paddle, nonce, transaction, back }: { paddle: PaddleClient | null; nonce?: string; transaction: string | null; back: string }) {
  const t = useTranslations("settings.billing.checkoutPage");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!paddle || !transaction) return;
    const start = () => {
      const js = (window as unknown as { Paddle?: PaddleJs }).Paddle;
      if (!js) return setFailed(true);
      if (paddle.environment === "sandbox") js.Environment.set("sandbox");
      js.Initialize({
        token: paddle.token,
        eventCallback: (event) => {
          if (event.name === "checkout.completed") window.location.assign(withParam(back, "checkout", "success"));
          else if (event.name === "checkout.closed") window.location.assign(back);
        },
      });
    };
    if ((window as unknown as { Paddle?: PaddleJs }).Paddle) return start();
    const script = document.createElement("script");
    script.src = PADDLE_JS;
    script.async = true;
    if (nonce) script.nonce = nonce;
    script.onload = start;
    script.onerror = () => setFailed(true);
    document.head.appendChild(script);
  }, [paddle, transaction, nonce, back]);

  const problem = !paddle ? "notConfigured" : !transaction ? "noTransaction" : failed ? "failed" : null;
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-3 px-6 py-16" data-testid="checkout-page" data-state={problem ?? "opening"}>
      <h1 className="text-title font-semibold text-foreground-strong">{t("title")}</h1>
      <p role={problem ? "alert" : "status"} className={problem ? "text-error" : "text-muted-foreground"}>
        {t(problem ?? "opening")}
      </p>
      <Link href={back} className="text-[var(--link)] underline-offset-2 hover:underline" data-testid="checkout-back">
        {t("back")}
      </Link>
    </main>
  );
}
