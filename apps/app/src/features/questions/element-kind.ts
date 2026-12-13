import type { EngineMessage } from "@/i18n/engine-message";

/**
 * Element kinds in words, not IFC class names (ease-of-use plan F9, §6 Questions): the questions say "Slabs and
 * floors", never `IfcSlab`. Pure; the hook that reads the names catalogue is `useElementKind` (questions-tab).
 */

const IFC_CLASS = /^Ifc[A-Z]\w*$/;
const IFC_TOKEN = /\bIfc[A-Z]\w*\b/g;

/**
 * Readable words from an IFC class, as the engine's `LABEL()` writes them (expr.py): "IfcBuildingElementProxy" →
 * "Building element proxy", "IfcPipeSegment" → "Pipe segment". Anything that isn't an IFC class is split the same way.
 */
export function readableClass(cls: string): string {
  const s = (IFC_CLASS.test(cls) ? cls.slice(3) : cls).replace(/(?<=[a-z0-9])(?=[A-Z])/g, " ").replace(/_/g, " ").trim();
  return s.slice(0, 1).toUpperCase() + s.slice(1).toLowerCase();
}

/** An element kind's name: the catalogue's friendly name (`models.report.classes`) when it has one, else its words. */
export function elementKindName(cls: string, known?: (cls: string) => string | undefined): string {
  return known?.(cls) ?? readableClass(cls);
}

/**
 * A question's message with its element kinds in words: `params.ifcClass` (and each copy's class of a copy conflict)
 * for the catalogue text, and every IFC class token in the engine's English fallback.
 */
export function withElementKinds<M extends EngineMessage>(m: M, name: (cls: string) => string): M {
  const params = m.params ? { ...m.params } : m.params;
  if (params) {
    if (typeof params.ifcClass === "string") params.ifcClass = name(params.ifcClass);
    if (Array.isArray(params.copies))
      params.copies = (params.copies as unknown[]).map((c) => {
        const cls = c && typeof c === "object" ? (c as Record<string, unknown>).ifcClass : undefined;
        return typeof cls === "string" ? { ...(c as Record<string, unknown>), ifcClass: name(cls) } : c;
      });
  }
  return { ...m, params, message: m.message.replace(IFC_TOKEN, (cls) => name(cls)) };
}
