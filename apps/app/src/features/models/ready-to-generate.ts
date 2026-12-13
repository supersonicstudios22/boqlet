/** The few fields of a model the hints below read. */
interface ModelLike {
  id: string;
  name: string;
  latestVersion?: { id: string; status: string } | null;
  latestAttempt?: { status: string } | null;
}

/** The few fields of a BoQ the hints below read: its working version's models. */
interface BoqLike {
  archived?: boolean;
  currentRevision: { inputs: { models: readonly { modelId: string }[] } };
}

/**
 * Ease of use (plan §6, Models): the models with a ready version that no active BoQ uses yet, so their row (and the
 * project overview) offers "Generate a BoQ" from that version. A model a BoQ already takes gets its newer versions
 * through the BoQ ("new version available"), not through a new BoQ.
 */
export function readyToGenerate<M extends ModelLike>(models: readonly M[], boqs: readonly BoqLike[]): M[] {
  const used = new Set(boqs.filter((b) => !b.archived).flatMap((b) => b.currentRevision.inputs.models.map((m) => m.modelId)));
  return models.filter((m) => m.latestVersion?.status === "ready" && !used.has(m.id));
}

/** The models whose newest file is still being read (queued or processing), with no ready version to use meanwhile. */
export function beingRead<M extends ModelLike>(models: readonly M[]): M[] {
  return models.filter((m) => !m.latestVersion && (m.latestAttempt?.status === "queued" || m.latestAttempt?.status === "processing"));
}
