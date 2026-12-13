#!/usr/bin/env node
// Flags destructive SQL in new or changed Prisma migrations
// (spec: Migration Safety Validation, Destructive Migration Protection).
// A migration may only drop or rewrite data if it carries the line
//   -- sarvix: destructive-approved <reason>
// which makes the intent explicit in review. The PROD pipeline asks for a
// separate approval for any migration that has it.
//
// Usage: node scripts/check-migrations.mjs [--base <git ref>]
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { ROOT } from "./lib/registry.mjs";

const MIGRATIONS = "web/prisma/migrations";

export const DESTRUCTIVE = [
  /\bDROP\s+(TABLE|SCHEMA|DATABASE|COLUMN|TYPE|INDEX)\b/i,
  /\bTRUNCATE\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bALTER\s+TABLE\b[^;]*\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i,
  /\bALTER\s+TABLE\b[^;]*\bRENAME\b/i,
  /\bALTER\s+TYPE\b[^;]*\bDROP\s+VALUE\b/i,
];
const APPROVAL = /^--\s*sarvix:\s*destructive-approved\s+\S/m;

export function findDestructive(sql) {
  const withoutComments = sql.replace(/--.*$/gm, "");
  return DESTRUCTIVE.filter((re) => re.test(withoutComments)).map((re) => re.source);
}

export function checkMigration(name, sql) {
  const hits = findDestructive(sql);
  return { name, destructive: hits.length > 0, approved: APPROVAL.test(sql), hits };
}

function changedMigrationFiles(base) {
  if (!base) {
    const dir = resolve(ROOT, MIGRATIONS);
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => join(MIGRATIONS, d.name, "migration.sql"));
  }
  return execFileSync("git", ["diff", "--name-only", "--diff-filter=AM", `${base}...HEAD`, "--", MIGRATIONS], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split(/\r?\n/)
    .filter((f) => f.endsWith("migration.sql"));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(ROOT, "scripts/check-migrations.mjs")) {
  const i = process.argv.indexOf("--base");
  const base = i >= 0 ? process.argv[i + 1] : undefined;
  const results = changedMigrationFiles(base)
    .filter((f) => existsSync(resolve(ROOT, f)))
    .map((f) => checkMigration(f, readFileSync(resolve(ROOT, f), "utf8")));
  let failed = false;
  for (const r of results) {
    if (r.destructive && !r.approved) {
      failed = true;
      console.error(`::error file=${r.name}::Destructive SQL without approval marker (${r.hits.join(", ")})`);
    } else if (r.destructive) {
      console.log(`::warning file=${r.name}::Approved destructive migration; PROD needs separate approval.`);
    }
  }
  console.log(`Checked ${results.length} migration(s).`);
  if (failed) process.exit(1);
}
