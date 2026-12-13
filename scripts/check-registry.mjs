#!/usr/bin/env node
// Fails if modules.json is invalid or a tracked source file belongs to no module.
import { execFileSync } from "node:child_process";
import { loadRegistry, matchesAny, validateRegistry, ROOT } from "./lib/registry.mjs";

const registry = loadRegistry();
const errors = validateRegistry(registry);

const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  cwd: ROOT,
  encoding: "utf8",
}).split(/\r?\n/).filter(Boolean);

const SOURCE_ROOTS = ["web/src/", "web/prisma/", "web/scripts/", "mobile/lib/", "mobile/test/", "contract/", "design/"];
for (const f of tracked) {
  if (!SOURCE_ROOTS.some((r) => f.startsWith(r))) continue;
  if (matchesAny(f, registry.docsOnly.paths) || matchesAny(f, registry.global.paths)) continue;
  if (!registry.modules.some((m) => matchesAny(f, m.paths))) {
    errors.push(`Not owned by any module in modules.json: ${f}`);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`modules.json OK: ${registry.modules.length} modules, every source file owned.`);
