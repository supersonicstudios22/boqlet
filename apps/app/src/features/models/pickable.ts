/**
 * Review E-26 (F03 §8): the versions a version picker offers. An archived version is in no picker, except the one a
 * BoQ (or the picker) already uses: `keep`, so the BoQ keeps showing it and can stay on it.
 */
export function pickableVersions<V extends { id: string; archived?: boolean }>(versions: readonly V[], keep?: string | null): V[] {
  return versions.filter((v) => !v.archived || v.id === keep);
}
