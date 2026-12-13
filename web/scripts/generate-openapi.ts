// Writes ../contract/openapi.json from the Zod contract.
// `--check` fails instead of writing when the committed file is out of date.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOpenApiDocument } from "../src/contract/openapi";

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, "../../contract/openapi.json");
const next = JSON.stringify(buildOpenApiDocument(), null, 2) + "\n";

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8").replace(/\r\n/g, "\n");
  } catch {
    // missing file counts as out of date
  }
  if (current !== next) {
    console.error("contract/openapi.json is out of date. Run `pnpm --filter web contract`.");
    process.exit(1);
  }
  console.log("contract/openapi.json is up to date.");
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, next);
  console.log(`Wrote ${target}`);
}
