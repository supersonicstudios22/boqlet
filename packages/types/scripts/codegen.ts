/**
 * Regenerates everything the Python engine derives from these types:
 *   packages/types/schema/*.schema.json   JSON Schemas (engine validates presets and requests with them)
 *   engine/ifc_boq/data/families.json     IFC class -> measurement family table
 *   engine/ifc_boq/data/units.json        the unit registry (units.ts)
 * Run after changing any type:  npm run codegen
 */
import { createGenerator } from "ts-json-schema-generator";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FAMILY_INFO, IFC_FAMILIES } from "../src/families";
import { IMPERIAL_DISPLAY, KIND_DIMENSION, UNITS } from "../src/units";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, "..");
const root = resolve(pkg, "../..");

const targets: [file: string, type: string, out: string][] = [
  ["rules.ts", "OurRuleType", "rule-set"],
  ["rules.ts", "ManualItem", "manual-item"],
  ["parsed.ts", "ParsedModel", "parsed-model"],
  ["measured.ts", "MeasuredElement", "measured-element"],
  ["dictionary.ts", "Dictionary", "dictionary"],
  ["dictionary.ts", "ResolutionSettings", "resolution-settings"],
  ["classification.ts", "CodeList", "codelist"],
  ["classification.ts", "ClassificationMap", "classification-map"],
  ["engine.ts", "BoqResult", "boq-result"],
  ["diff.ts", "RunDiff", "run-diff"],
  ["engine.ts", "Decision", "decision"],
  ["engine.ts", "FederationSettings", "federation-settings"],
  ["api.ts", "RunRequest", "run-request"],
  ["readiness.ts", "ReadinessReport", "readiness-report"],
];

mkdirSync(resolve(pkg, "schema"), { recursive: true });

function writeIfChanged(path: string, doc: unknown) {
  const content = JSON.stringify(doc, null, 2) + "\n";
  if (!existsSync(path) || readFileSync(path, "utf8").replaceAll("\r\n", "\n") !== content) {
    writeFileSync(path, content);
  }
}

for (const [file, type, out] of targets) {
  const schema = createGenerator({
    path: resolve(pkg, "src", file),
    tsconfig: resolve(pkg, "tsconfig.json"),
    type,
    skipTypeCheck: true,
  }).createSchema(type);
  writeIfChanged(resolve(pkg, "schema", `${out}.schema.json`), schema);
  console.log(`schema  ${out}.schema.json  (${type})`);
}

const famOut = resolve(root, "engine/ifc_boq/data/families.json");
writeIfChanged(famOut, { IFC_FAMILIES, FAMILY_INFO });
console.log("data    engine/ifc_boq/data/families.json");

const unitsOut = resolve(root, "engine/ifc_boq/data/units.json");
writeIfChanged(unitsOut, { UNITS, KIND_DIMENSION, IMPERIAL_DISPLAY });
console.log("data    engine/ifc_boq/data/units.json");
