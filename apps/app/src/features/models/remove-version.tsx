"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { api } from "@/api/client";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";

/**
 * "Remove this version" for a failed attempt (review C-39, DEC-51): `DELETE /model-versions/{id}`. The number
 * stays used (renumbering would break notifications and the audit); its failed parse leaves Needs you too.
 */
export function RemoveVersion({
  versionId,
  modelId,
  number,
  onRemoved,
  variant = "outline",
}: {
  versionId: string;
  modelId: string;
  number: number;
  onRemoved?: () => void;
  variant?: "outline" | "ghost";
}) {
  const t = useTranslations("models.failed");
  const message = useErrorMessage();
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: async () => api.DELETE("/model-versions/{versionId}", { params: { path: { versionId } } }),
    onSuccess: async () => {
      client.removeQueries({ queryKey: ["modelVersion", versionId] });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["models"] }),
        client.invalidateQueries({ queryKey: ["modelVersions", modelId] }),
        client.invalidateQueries({ queryKey: ["model", modelId] }),
        client.invalidateQueries({ queryKey: ["attention"] }),
      ]);
      toast.success(t("removed", { number }));
      onRemoved?.();
    },
    onError: (error) => toast.error(message(error)),
  });
  return (
    <ConfirmDialog
      trigger={
        <Button variant={variant} data-testid={`remove-version-${number}`}>
          {t("remove")}
        </Button>
      }
      title={t("removeTitle", { number })}
      body={t("removeBody", { number })}
      confirm={t("remove")}
      destructive
      testId="remove-version-confirm"
      onConfirm={() => remove.mutateAsync()}
    />
  );
}
