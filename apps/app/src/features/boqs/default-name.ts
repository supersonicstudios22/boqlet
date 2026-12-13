/**
 * The name a new BoQ starts with (ease-of-use plan §6): "{models} – {date}", editable. Up to `max` model names, then
 * "+n" for the rest; no models, the date alone. Pure: the dialog passes the translated pieces.
 */
export function defaultBoqName(models: readonly string[], date: string, pieces: { joined: (names: string, more: number) => string; named: (models: string, date: string) => string }, max = 2): string {
  const names = models.map((m) => m.trim()).filter(Boolean);
  if (names.length === 0) return date;
  const shown = names.slice(0, max).join(", ");
  return pieces.named(pieces.joined(shown, names.length - Math.min(names.length, max)), date);
}
