import { test } from "node:test";
import assert from "node:assert/strict";
import { detectModules, globToRegExp, loadRegistry, validateRegistry } from "./lib/registry.mjs";

const registry = loadRegistry();

test("globs", () => {
  assert.ok(globToRegExp("docs/**").test("docs/adr/0001.md"));
  assert.ok(globToRegExp("**/*.md").test("README.md"));
  assert.ok(globToRegExp("**/*.md").test("a/b/c.md"));
  assert.ok(!globToRegExp("web/src/*.ts").test("web/src/a/b.ts"));
  assert.ok(globToRegExp("web/src/app/**/cashflow/**").test("web/src/app/(app)/cashflow/page.tsx"));
});

test("registry is valid", () => {
  assert.deepEqual(validateRegistry(registry), []);
});

test("detects cycles and unknown dependencies", () => {
  const bad = {
    modules: [
      { id: "a", paths: ["a/**"], dependsOn: ["b"], platforms: [] },
      { id: "b", paths: ["b/**"], dependsOn: ["a", "zzz"], platforms: [] },
    ],
  };
  const errors = validateRegistry(bad);
  assert.ok(errors.some((e) => e.includes("cycle")));
  assert.ok(errors.some((e) => e.includes("zzz")));
});

test("documentation-only changes skip everything", () => {
  const r = detectModules(registry, ["docs/ROADMAP.md", "README.md"]);
  assert.equal(r.docsOnly, true);
  assert.deepEqual(r.modules, []);
});

test("a module change includes its dependents", () => {
  const r = detectModules(registry, ["web/src/modules/cashflow/engine.ts"]);
  assert.deepEqual(r.directlyChanged, ["cashflow"]);
  for (const dep of ["wealth", "travel", "home", "search"]) assert.ok(r.modules.includes(dep), dep);
  assert.ok(!r.modules.includes("vault"));
  assert.equal(r.web, true);
});

test("database changes cascade to every module that uses it", () => {
  const r = detectModules(registry, ["web/prisma/schema.prisma"]);
  assert.equal(r.database, true);
  assert.ok(r.modules.includes("auth") && r.modules.includes("vault"));
});

test("unregistered and global files fail closed to all modules", () => {
  const all = registry.modules.length;
  assert.equal(detectModules(registry, ["web/src/new-folder/x.ts"]).modules.length, all);
  assert.equal(detectModules(registry, ["pnpm-lock.yaml"]).modules.length, all);
});

test("manual selection adds modules but cannot remove required ones", () => {
  const r = detectModules(registry, ["web/src/modules/notes/a.ts"], { requested: ["vault"] });
  assert.ok(r.modules.includes("notes") && r.modules.includes("vault"));
  assert.throws(() => detectModules(registry, [], { requested: ["nope"] }));
});

import { checkMigration } from "./check-migrations.mjs";

test("additive migrations pass", () => {
  const r = checkMigration("m", 'CREATE TABLE "a" ("id" TEXT);\nALTER TABLE "a" ADD COLUMN "b" TEXT;');
  assert.equal(r.destructive, false);
});

test("destructive migrations need an approval marker", () => {
  const drop = 'ALTER TABLE "users" DROP COLUMN "email";';
  assert.equal(checkMigration("m", drop).destructive, true);
  assert.equal(checkMigration("m", drop).approved, false);
  assert.equal(checkMigration("m", `-- sarvix: destructive-approved column unused since v2\n${drop}`).approved, true);
  assert.equal(checkMigration("m", 'ALTER TABLE "a" ALTER COLUMN "b" TYPE INTEGER;').destructive, true);
  assert.equal(checkMigration("m", "-- DROP TABLE x; is only a comment").destructive, false);
});
