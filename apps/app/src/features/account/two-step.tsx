"use client";

/**
 * Review D-47: two-step sign-in on the account page. Adding an authenticator app shows its key (and the
 * `otpauth://` link) to type or open in the app, asks for the code it shows, and then shows ten recovery codes once.
 * With it on: new recovery codes, or turning it off, each need a current code.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { InlineError } from "@/components/errors/inline-error";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { LoadingLines } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";

const KEY = ["me", "mfa"] as const;

export function TwoStepSignIn() {
  const t = useTranslations("account.twoStep");
  const message = useErrorMessage();
  const client = useQueryClient();
  const status = useQuery({ queryKey: KEY, queryFn: async () => (await api.GET("/me/mfa")).data! });
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [action, setAction] = useState<"disable" | "regenerate" | null>(null);
  const done = () => {
    setCode("");
    void client.invalidateQueries({ queryKey: KEY });
  };
  const start = useMutation({
    mutationFn: async () => (await api.POST("/me/mfa")).data!,
    onSuccess: (s) => {
      setSetup(s);
      setCodes(null);
    },
  });
  const confirm = useMutation({
    mutationFn: async () => (await api.POST("/me/mfa/confirm", { body: { code: code.trim() } })).data!,
    onSuccess: (r) => {
      setSetup(null);
      setCodes(r.recoveryCodes);
      done();
    },
  });
  const act = useMutation({
    mutationFn: async () => {
      if (action === "disable") {
        await api.POST("/me/mfa/disable", { body: { code: code.trim() } });
        return null;
      }
      return (await api.POST("/me/mfa/recovery-codes", { body: { code: code.trim() } })).data!.recoveryCodes;
    },
    onSuccess: (r) => {
      setCodes(r);
      setAction(null);
      done();
    },
  });
  const failure = start.error ?? confirm.error ?? act.error;
  const on = status.data?.enabled === true;
  return (
    // P64: a panel of the account page; the anchor (`#two-step`, the hold's link) on a wrapper, as a panel takes no id.
    <div id="two-step" className="scroll-mt-4">
      <Panel title={t("title")} bodyClassName="flex flex-col gap-3" data-testid="two-step">
        {/* On or off is said once the answer is here: "Off" while loading is wrong for a person who has it on (QA BUG-101). */}
        {status.isPending && <LoadingLines lines={2} />}
        {status.isError && <InlineError error={status.error} onRetry={() => status.refetch()} />}
        {status.data && <p className="text-muted-foreground">{on ? t("on", { left: status.data.recoveryCodesLeft ?? 0 }) : t("off")}</p>}
        {codes && (
          <div className="flex flex-col gap-2 border-l-2 border-[var(--status-attention)] pl-3" data-testid="two-step-codes">
            <p>{t("codesIntro")}</p>
            <ul className="grid grid-cols-2 gap-1 font-mono sm:grid-cols-5">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        {status.data && !on && !setup && (
          <Button className="self-start" variant="outline" onClick={() => start.mutate()} loading={start.isPending} data-testid="two-step-start">
            {t("start")}
          </Button>
        )}
        {!on && setup && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              confirm.mutate();
            }}
          >
            <p>{t("addKey")}</p>
            <p className="font-mono break-all" data-testid="two-step-secret">{setup.secret}</p>
            <a className="text-link hover:underline" href={setup.uri} data-testid="two-step-uri">
              {t("openInApp")}
            </a>
            <label className="flex flex-col gap-1">
              <span className="label-caps text-muted-foreground">{t("code")}</span>
              <Input className="w-40 font-mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} data-testid="two-step-code" />
            </label>
            <Button type="submit" className="self-start" disabled={code.trim().length < 6} loading={confirm.isPending} data-testid="two-step-confirm">
              {t("confirm")}
            </Button>
          </form>
        )}
        {on && (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (action) act.mutate();
            }}
          >
            <label className="flex flex-col gap-1">
              <span className="label-caps text-muted-foreground">{t("codeOrRecovery")}</span>
              <Input className="w-48 font-mono" autoComplete="one-time-code" maxLength={64} value={code} onChange={(e) => setCode(e.target.value)} data-testid="two-step-current" />
            </label>
            <Button type="submit" variant="outline" onClick={() => setAction("regenerate")} disabled={act.isPending || !code.trim()} loading={act.isPending && action === "regenerate"} data-testid="two-step-regenerate">
              {t("regenerate")}
            </Button>
            <Button type="submit" variant="outline" onClick={() => setAction("disable")} disabled={act.isPending || !code.trim()} loading={act.isPending && action === "disable"} data-testid="two-step-disable">
              {t("disable")}
            </Button>
          </form>
        )}
        {failure ? (
          <p role="alert" className="text-error">
            {message(failure)}
          </p>
        ) : null}
      </Panel>
    </div>
  );
}
