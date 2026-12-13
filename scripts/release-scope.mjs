#!/usr/bin/env node
// PROD release gate (docs/adr/0019): the modules changed since the last
// production release must all be in the approved list, and any destructive
// migration must be confirmed by name.
//
//   node scripts/release-scope.mjs --sha <commit> --modules a,b|all
//        [--since <ref>] [--confirm-destructive name1,name2]
//
// --since defaults to the newest prod-* tag (or the first commit if none).
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { checkMigration } from "./check-migrations.mjs";
import { detectModules, loadRegistry, ROOT } from "./lib/registry.mjs";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
const list = (s) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export function releaseScope({ changed, approved, migrations, confirmed, registry }) {
  const detected = detectModules(registry, changed);
  const everything = approved.includes("all");
  // Global changes affect every module: only "all" approves them.
  const needed = detected.reason === "global file changed" || detected.unknown.length > 0 ? ["all"] : detected.directlyChanged;
  const missing = everything ? [] : needed.filter((m) => !approved.includes(m));
  const destructive = migrations.filter((m) => m.destructive);
  const unconfirmed = destructive.filter((m) => !confirmed.includes(m.name)).map((m) => m.name);
  const unapproved = destructive.filter((m) => !m.approved).map((m) => m.name);
  return { changedModules: needed, missing, destructive: destructive.map((m) => m.name), unconfirmed, unapproved, ok: missing.length === 0 && unconfirmed.length === 0 && unapproved.length === 0 };
}

if (process.argv[1]?.endsWith("release-scope.mjs")) {
  const sha = opt("sha");
  if (!sha) throw new Error("--sha is required");
  const tags = git("tag", "--list", "prod-*", "--sort=-creatordate").split("\n").filter(Boolean);
  const since = opt("since") ?? tags[0] ?? git("rev-list", "--max-parents=0", sha).split("\n")[0];
  const changed = git("diff", "--name-only", `${since}..${sha}`).split("\n").filter(Boolean);
  const migrationDirs = [...new Set(changed.filter((f) => f.startsWith("web/prisma/migrations/") && f.endsWith("migration.sql")))];
  const migrations = migrationDirs.map((f) => checkMigration(f.split("/").at(-2), git("show", `${sha}:${f}`)));
  const result = releaseScope({
    changed,
    approved: list(opt("modules")),
    migrations,
    confirmed: list(opt("confirm-destructive")),
    registry: loadRegistry(),
  });
  console.log(JSON.stringify({ since, sha, ...result }, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Release scope\n\n- Since: \`${since}\`\n- Changed modules: ${result.changedModules.join(", ") || "none"}\n- Not approved: ${result.missing.join(", ") || "none"}\n- Destructive migrations: ${result.destructive.join(", ") || "none"}${result.unconfirmed.length ? ` (not confirmed: ${result.unconfirmed.join(", ")})` : ""}\n`,
    );
  }
  if (!result.ok) process.exit(1);
}
