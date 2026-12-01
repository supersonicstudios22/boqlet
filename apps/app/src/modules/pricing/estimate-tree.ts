import type { Estimate, EstimateLine, EstimateSection } from "./api";

/** A section of the estimate with its own lines and its sub-sections, as the Pricing tab shows them (F20 §2). */
export interface SectionNode {
  section: EstimateSection;
  lines: EstimateLine[];
  children: SectionNode[];
}

/** The section key the API gives a line: its codes from the top level, joined by `/`; `~` without a classification. */
export const sectionPathOf = (line: EstimateLine) => (line.sectionPath?.length ? line.sectionPath.map((s) => s.code).join("/") : "~");

/**
 * The estimate's sections as a tree, in the API's order (parents before their children), each with the lines
 * directly in it. Amounts and subtotals are the API's; nothing is added up here (only the module computes).
 */
export function estimateTree(estimate: Pick<Estimate, "sections" | "lines">): SectionNode[] {
  const byPath = new Map<string, SectionNode>();
  const roots: SectionNode[] = [];
  for (const section of estimate.sections) {
    const node: SectionNode = { section, lines: [], children: [] };
    byPath.set(section.path, node);
    const parent = section.depth > 0 ? byPath.get(section.path.split("/").slice(0, section.depth).join("/")) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  for (const line of estimate.lines) byPath.get(sectionPathOf(line))?.lines.push(line);
  return roots;
}
