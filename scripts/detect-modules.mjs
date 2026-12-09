#!/usr/bin/env node
// Usage:
//   node scripts/detect-modules.mjs --base <sha> [--head <sha>] [--modules a,b] [--all]
//   git diff --name-only ... | node scripts/detect-modules.mjs --stdin
// Prints a JSON summary; in GitHub Actions also writes step outputs.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { detectModules, loadRegistry, ROOT } from "./lib/registry.mjs";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

let files;
if (args.includes("--stdin")) {
  files = readFileSync(0, "utf8").split(/\r?\n/);
} else {
  const base = opt("base");
  const head = opt("head") ?? "HEAD";
  files = base
    ? execFileSync("git", ["diff", "--name-only", `${base}...${head}`], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/)
    : [];
}

const requested = (opt("modules") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const forceAll = args.includes("--all") || requested.includes("all") || (!args.includes("--stdin") && !opt("base"));
const result = detectModules(loadRegistry(), files, {
  forceAll,
  requested: requested.filter((r) => r !== "all"),
});

console.log(JSON.stringify(result, null, 2));

if (process.env.GITHUB_OUTPUT) {
  const out = [
    `modules=${result.modules.join(",")}`,
    `web=${result.web}`,
    `mobile=${result.mobile}`,
    `database=${result.database}`,
    `docs_only=${result.docsOnly}`,
    `reason=${result.reason}`,
  ];
  appendFileSync(process.env.GITHUB_OUTPUT, out.join("\n") + "\n");
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Module selection\n\n- Reason: ${result.reason}\n- Directly changed: ${result.directlyChanged.join(", ") || "none"}\n- Validated: ${result.modules.join(", ") || "none"}\n- Web: ${result.web}, Mobile: ${result.mobile}, Database: ${result.database}\n`,
  );
}
