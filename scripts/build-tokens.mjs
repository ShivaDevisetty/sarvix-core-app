#!/usr/bin/env node
// Generates platform token files from design/tokens.json.
//   web/src/app/tokens.css         CSS variables (light, dark, system)
//   mobile/lib/theme/tokens.g.dart Dart constants
// `--check` exits non-zero if either generated file is stale (used in CI).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tokens = JSON.parse(readFileSync(resolve(root, "design/tokens.json"), "utf8"));

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const camel = (s) => s.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const dartName = (s) => (/^\d/.test(s) ? `s${s}` : camel(s));
const HEADER = "GENERATED FROM design/tokens.json BY scripts/build-tokens.mjs. DO NOT EDIT.";

export function buildCss(t) {
  const colorVars = (scheme) =>
    Object.entries(t.color[scheme]).map(([k, v]) => `  --color-${kebab(k)}: ${v};`).join("\n");
  const scale = (prefix, obj) =>
    Object.entries(obj).map(([k, v]) => `  --${prefix}-${k}: ${v / 16}rem;`).join("\n");
  return `/* ${HEADER} */
:root {
  color-scheme: light dark;
  --font-family: "${t.font.family}", ${t.font.fallback};
${scale("font-size", t.fontSize)}
${scale("space", t.spacing)}
${Object.entries(t.radius).map(([k, v]) => `  --radius-${k}: ${v}px;`).join("\n")}
${colorVars("light")}
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
${colorVars("dark").replace(/^/gm, "  ")}
  }
}

:root[data-theme="dark"] {
${colorVars("dark")}
}
`;
}

export function buildDart(t) {
  const hex = (v) => `Color(0xFF${v.slice(1).toUpperCase()})`;
  const colorClass = (name, scheme) =>
    `class ${name} {\n  const ${name}._();\n${Object.entries(t.color[scheme])
      .map(([k, v]) => `  static const ${dartName(k)} = ${hex(v)};`)
      .join("\n")}\n}`;
  const numClass = (name, obj) =>
    `class ${name} {\n  const ${name}._();\n${Object.entries(obj)
      .map(([k, v]) => `  static const double ${dartName(k)} = ${v};`)
      .join("\n")}\n}`;
  return `// ${HEADER}
// ignore_for_file: constant_identifier_names

import 'package:flutter/painting.dart';

${colorClass("SarvixLightColors", "light")}

${colorClass("SarvixDarkColors", "dark")}

${numClass("SarvixFontSize", t.fontSize)}

${numClass("SarvixSpacing", t.spacing)}

${numClass("SarvixRadius", t.radius)}

class SarvixFonts {
  const SarvixFonts._();
  static const family = '${t.font.family}';
}

const sarvixIconStyles = <String>[${t.iconStyles.map((s) => `'${s}'`).join(", ")}];
`;
}

const outputs = [
  ["web/src/app/tokens.css", buildCss(tokens)],
  ["mobile/lib/theme/tokens.g.dart", buildDart(tokens)],
];

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const check = process.argv.includes("--check");
  let stale = false;
  for (const [rel, content] of outputs) {
    const file = resolve(root, rel);
    if (check) {
      let current = "";
      try { current = readFileSync(file, "utf8").replace(/\r\n/g, "\n"); } catch {}
      if (current !== content) { console.error(`${rel} is out of date. Run \`pnpm tokens\`.`); stale = true; }
    } else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
      console.log(`Wrote ${rel}`);
    }
  }
  if (stale) process.exit(1);
}
