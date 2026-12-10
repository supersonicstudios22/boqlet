#!/usr/bin/env node
// Check a translated message catalogue against English (review D-08): `node scripts/check-locale.mjs <locale> [namespace...]`.
// For every namespace file in messages/<locale>: the same keys as messages/en (no missing, no extra), every value a
// string where English has a string, and each message keeps English's ICU structure: the same arguments, the same
// rich-text tags, the same `select` options; a `plural` keeps `other` and may add the categories its language needs
// (Serbian: one, few, other). Strings English reads raw (help.json's Markdown) are compared for their links only.
// Exit 1 with one line per problem; used by the unit test `src/__tests__/locale-catalogues.test.ts` too.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "messages");

function leaves(value, prefix = "", out = new Map()) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) leaves(v, prefix ? `${prefix}.${k}` : k, out);
  } else out.set(prefix, value);
  return out;
}

/** The ICU shape of a message: argument names with their kind, tags, select options, plural `other`. */
function shape(message) {
  const args = new Set();
  const tags = new Set();
  const selects = new Map();
  const plurals = new Map();
  const visit = (nodes) => {
    for (const n of nodes) {
      if (n.type === TYPE.argument || n.type === TYPE.number || n.type === TYPE.date || n.type === TYPE.time) args.add(`${n.value}:${n.type}`);
      if (n.type === TYPE.tag) {
        tags.add(n.value);
        visit(n.children);
      }
      if (n.type === TYPE.select) {
        args.add(`${n.value}:select`);
        selects.set(n.value, Object.keys(n.options).sort().join("|"));
        for (const o of Object.values(n.options)) visit(o.value);
      }
      if (n.type === TYPE.plural) {
        args.add(`${n.value}:plural`);
        plurals.set(n.value, Object.keys(n.options));
        for (const o of Object.values(n.options)) visit(o.value);
      }
    }
  };
  visit(parse(message, { ignoreTag: false }));
  return { args, tags, selects, plurals };
}

const links = (s) => [...s.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).sort().join(" ");
const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

/** Problems of one namespace file, as strings. */
export async function checkNamespace(locale, file) {
  const problems = [];
  const en = leaves(JSON.parse(await readFile(path.join(root, "en", file), "utf8")));
  let tr;
  try {
    tr = leaves(JSON.parse(await readFile(path.join(root, locale, file), "utf8")));
  } catch (e) {
    return [`${file}: ${e.code === "ENOENT" ? "missing file" : `not valid JSON (${e.message})`}`];
  }
  for (const key of en.keys()) if (!tr.has(key)) problems.push(`${file} ${key}: missing`);
  for (const key of tr.keys()) if (!en.has(key)) problems.push(`${file} ${key}: not in English`);
  for (const [key, source] of en) {
    const target = tr.get(key);
    if (target === undefined) continue;
    if (typeof source !== typeof target) {
      problems.push(`${file} ${key}: ${typeof target}, English has ${typeof source}`);
      continue;
    }
    if (typeof source !== "string") continue;
    if (source.trim() !== "" && target.trim() === "") problems.push(`${file} ${key}: empty`);
    let s;
    try {
      s = shape(source);
    } catch {
      // Read raw by the app (Markdown, no ICU): keep its links.
      if (links(source) !== links(target)) problems.push(`${file} ${key}: links differ from English`);
      continue;
    }
    let t;
    try {
      t = shape(target);
    } catch (e) {
      problems.push(`${file} ${key}: not a valid ICU message (${e.message})`);
      continue;
    }
    if (!same(s.args, t.args)) problems.push(`${file} ${key}: arguments [${[...t.args]}] differ from English [${[...s.args]}]`);
    if (!same(s.tags, t.tags)) problems.push(`${file} ${key}: tags [${[...t.tags]}] differ from English [${[...s.tags]}]`);
    for (const [name, options] of s.selects) {
      if (t.selects.get(name) !== options) problems.push(`${file} ${key}: select {${name}} options must be ${options}`);
    }
    for (const [name, options] of t.plurals) {
      if (!options.includes("other")) problems.push(`${file} ${key}: plural {${name}} has no "other"`);
      const exact = (s.plurals.get(name) ?? []).filter((o) => o.startsWith("="));
      for (const o of exact) if (!options.includes(o)) problems.push(`${file} ${key}: plural {${name}} lost ${o}`);
    }
  }
  return problems;
}

export async function checkLocale(locale, namespaces) {
  const files = namespaces?.length ? namespaces.map((n) => `${n}.json`) : (await readdir(path.join(root, "en"))).filter((f) => f.endsWith(".json"));
  return (await Promise.all(files.map((f) => checkNamespace(locale, f)))).flat();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [locale, ...namespaces] = process.argv.slice(2);
  if (!locale) {
    console.error("usage: node scripts/check-locale.mjs <locale> [namespace...]");
    process.exit(2);
  }
  const problems = await checkLocale(locale, namespaces);
  for (const p of problems) console.log(p);
  console.log(problems.length ? `[i18n] ${locale}: ${problems.length} problem(s)` : `[i18n] ${locale}: OK`);
  process.exit(problems.length ? 1 : 0);
}
