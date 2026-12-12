"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { LIMITS } from "@/lib/limits";

/**
 * Every admin action needs a reason (F19 §4): the dialog asks for the action's own fields and the
 * reason, and stays open until the action succeeds. Errors are told by the app's global handler.
 *
 * Opened by its `trigger`, or (an action in a ⋯ menu, P64) controlled by `open` and `onOpenChange`: a menu item
 * unmounts with its menu, so the dialog lives outside it.
 */
export function ReasonDialog({
  trigger,
  title,
  body,
  children,
  submit,
  onSubmit,
  canSubmit = true,
  testId,
  destructive,
  open: controlledOpen,
  onOpenChange,
}: {
  trigger?: ReactElement;
  title: ReactNode;
  body?: ReactNode;
  children?: ReactNode;
  submit: ReactNode;
  onSubmit: (reason: string) => Promise<unknown>;
  canSubmit?: boolean;
  testId: string;
  destructive?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations("admin.org");
  const tc = useTranslations("common");
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = canSubmit && reason.trim().length > 0 && !busy;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (!next) setReason("");
      }}
    >
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent data-testid={`${testId}-dialog`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ok) return;
            setBusy(true);
            try {
              await onSubmit(reason.trim());
              setOpen(false);
              setReason("");
            } catch {
              // told by the global error handler; the dialog stays open
            } finally {
              setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {body && <DialogDescription>{body}</DialogDescription>}
          </DialogHeader>
          {children}
          <Field id={`${testId}-reason`} label={t("reason")} hint={t("reasonHint")}>
            <Input id={`${testId}-reason`} maxLength={LIMITS.text} value={reason} onChange={(e) => setReason(e.target.value)} required data-testid={`${testId}-reason`} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={!ok} loading={busy} reason={!busy && !reason.trim() && tc("reasonNeeded")} reasonClassName="flex-row-reverse" data-testid={`${testId}-submit`}>
              {submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
