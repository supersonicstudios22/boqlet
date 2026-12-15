"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { HUMAN_CHECK_SCRIPTS, type HumanCheckConfig } from "./config";
import { useHumanCheck } from "./human-check-context";

/** The two providers' browser APIs, as far as the widget uses them. */
type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
type FriendlyCaptchaWidget = { reset: () => void; destroy: () => void };
type FriendlyCaptcha = { createWidget: (options: Record<string, unknown>) => FriendlyCaptchaWidget };
type ProviderWindow = Window & { turnstile?: Turnstile; frcaptcha?: FriendlyCaptcha };

const loading = new Map<string, Promise<void>>();

/** Loads the provider's script once per page, with the response's CSP nonce (and Friendly Captcha's integrity hash). */
export function loadHumanCheckScript(config: HumanCheckConfig, nonce?: string): Promise<void> {
  const script = HUMAN_CHECK_SCRIPTS[config.provider];
  const known = loading.get(script.src);
  if (known) return known;
  const promise = new Promise<void>((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = script.src;
    tag.async = true;
    if (nonce) tag.nonce = nonce;
    if (script.module) tag.type = "module";
    if (script.integrity) {
      tag.integrity = script.integrity;
      tag.crossOrigin = "anonymous";
    }
    tag.onload = () => resolve();
    tag.onerror = () => {
      loading.delete(script.src);
      tag.remove();
      reject(new Error("human check script failed to load"));
    };
    document.head.append(tag);
  });
  loading.set(script.src, promise);
  return promise;
}

/**
 * The human check's widget on a public form (sign-up, contact; security.md "Human check"), when the operator
 * configured a provider; nothing otherwise. Reports the provider's answer with `onToken` ("" while there is none: not
 * solved yet, expired or failed). Changing `resetSignal` asks for a new answer (each answer is good for one
 * submission). A line of text says what the check is, and what to do when it can't load.
 */
export function HumanCheckWidget({ onToken, resetSignal = 0 }: { onToken: (token: string) => void; resetSignal?: number }) {
  const { config, nonce } = useHumanCheck();
  const t = useTranslations("common.humanCheck");
  const container = useRef<HTMLDivElement>(null);
  const reset = useRef<(() => void) | null>(null);
  const report = useRef(onToken);
  const [problem, setProblem] = useState<"loadFailed" | "failed" | null>(null);
  const labelId = useId();

  useEffect(() => {
    report.current = onToken;
  }, [onToken]);

  useEffect(() => {
    const element = container.current;
    if (!config || !element) return;
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    loadHumanCheckScript(config, nonce)
      .then(() => {
        if (cancelled) return;
        const view = window as ProviderWindow;
        if (config.provider === "turnstile" && view.turnstile) {
          const turnstile = view.turnstile;
          const id = turnstile.render(element, {
            sitekey: config.siteKey,
            theme: "auto",
            size: "flexible",
            "response-field": false,
            callback: (token: string) => {
              setProblem(null);
              report.current(token);
            },
            "expired-callback": () => report.current(""),
            "timeout-callback": () => report.current(""),
            "error-callback": () => {
              setProblem("failed");
              report.current("");
            },
          });
          reset.current = () => turnstile.reset(id);
          cleanup = () => turnstile.remove(id);
        } else if (config.provider === "friendly-captcha" && view.frcaptcha) {
          const widget = view.frcaptcha.createWidget({ element, sitekey: config.siteKey, apiEndpoint: config.apiEndpoint, startMode: "auto" });
          const complete = (event: Event) => {
            setProblem(null);
            report.current(String((event as CustomEvent<{ response?: string }>).detail?.response ?? ""));
          };
          const expire = () => report.current("");
          const error = () => {
            setProblem("failed");
            report.current("");
          };
          element.addEventListener("frc:widget.complete", complete);
          element.addEventListener("frc:widget.expire", expire);
          element.addEventListener("frc:widget.error", error);
          reset.current = () => widget.reset();
          cleanup = () => {
            element.removeEventListener("frc:widget.complete", complete);
            element.removeEventListener("frc:widget.expire", expire);
            element.removeEventListener("frc:widget.error", error);
            widget.destroy();
          };
        } else {
          setProblem("loadFailed");
        }
      })
      .catch(() => {
        if (!cancelled) setProblem("loadFailed");
      });
    return () => {
      cancelled = true;
      reset.current = null;
      cleanup?.();
      report.current("");
    };
  }, [config, nonce]);

  useEffect(() => {
    if (resetSignal === 0) return;
    report.current("");
    reset.current?.();
  }, [resetSignal]);

  if (!config) return null;
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-1.5" data-testid="human-check">
      <p id={labelId} className="text-muted-foreground">
        {t("label", { provider: config.provider })}
      </p>
      <div ref={container} className="min-h-16" data-testid="human-check-widget" />
      {problem && (
        <p role="alert" className="text-error" data-testid="human-check-problem">
          {t(problem)}
        </p>
      )}
    </div>
  );
}
