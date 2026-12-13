// Module registry helpers shared by detect-modules.mjs and check-registry.mjs.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function loadRegistry(file = resolve(ROOT, "modules.json")) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Converts a glob ("**" any depth, "*" within a segment) to a RegExp. */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slash = glob[i + 2] === "/";
        re += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else {
        re += "[^/]*";
      }
    } else if ("\\^$+?.()|{}[]".includes(c)) {
      re += "\\" + c;
    } else {
      re += c;
    }
  }
  return new RegExp(`^${re}$`);
}

export function matchesAny(file, globs) {
  return globs.some((g) => globToRegExp(g).test(file));
}

/** Returns module ids in dependency-safe order, throwing on unknown deps or cycles. */
export function validateRegistry(registry) {
  const errors = [];
  const ids = new Set();
  for (const m of registry.modules) {
    if (ids.has(m.id)) errors.push(`Duplicate module id: ${m.id}`);
    ids.add(m.id);
    if (!Array.isArray(m.paths) || m.paths.length === 0) errors.push(`${m.id}: no paths`);
  }
  for (const m of registry.modules) {
    for (const d of m.dependsOn) {
      if (!ids.has(d)) errors.push(`${m.id}: unknown dependency "${d}"`);
      if (d === m.id) errors.push(`${m.id}: depends on itself`);
    }
  }
  const byId = new Map(registry.modules.map((m) => [m.id, m]));
  const state = new Map();
  const visit = (id, stack) => {
    if (state.get(id) === "done") return;
    if (state.get(id) === "active") {
      errors.push(`Dependency cycle: ${[...stack, id].join(" -> ")}`);
      return;
    }
    state.set(id, "active");
    for (const d of byId.get(id)?.dependsOn ?? []) if (byId.has(d)) visit(d, [...stack, id]);
    state.set(id, "done");
  };
  for (const id of ids) visit(id, []);
  return errors;
}

/**
 * Maps changed files to the modules CI must validate.
 * - docs-only changes run nothing;
 * - global files, or files no module owns, run every module (fail closed);
 * - otherwise the owning modules plus everything that depends on them.
 */
export function detectModules(registry, changedFiles, { forceAll = false, requested = [] } = {}) {
  const all = registry.modules.map((m) => m.id);
  const files = changedFiles.map((f) => f.replace(/\\/g, "/")).filter(Boolean);
  const unknown = [];
  const owned = new Set();
  let global = false;

  for (const f of files) {
    if (matchesAny(f, registry.docsOnly.paths)) continue;
    if (matchesAny(f, registry.global.paths)) { global = true; continue; }
    const owners = registry.modules.filter((m) => matchesAny(f, m.paths));
    if (owners.length === 0) unknown.push(f);
    for (const o of owners) owned.add(o.id);
  }

  for (const r of requested) {
    if (!all.includes(r)) throw new Error(`Unknown module requested: ${r}`);
    owned.add(r);
  }

  const docsOnly = files.length > 0 && files.every((f) => matchesAny(f, registry.docsOnly.paths)) && requested.length === 0 && !forceAll;
  let reason;
  let selected;
  if (forceAll || global || unknown.length > 0) {
    selected = new Set(all);
    reason = forceAll ? "all modules requested" : global ? "global file changed" : `unregistered files: ${unknown.join(", ")}`;
  } else {
    selected = new Set(owned);
    let grew = true;
    while (grew) {
      grew = false;
      for (const m of registry.modules) {
        if (!selected.has(m.id) && m.dependsOn.some((d) => selected.has(d))) {
          selected.add(m.id);
          grew = true;
        }
      }
    }
    reason = docsOnly ? "documentation only" : files.length === 0 ? "no changes" : "changed modules and their dependents";
  }

  const modules = all.filter((id) => selected.has(id));
  const platforms = new Set();
  for (const id of modules) for (const p of registry.modules.find((m) => m.id === id).platforms) platforms.add(p);
  return {
    modules,
    directlyChanged: all.filter((id) => owned.has(id)),
    web: platforms.has("web"),
    mobile: platforms.has("mobile"),
    database: selected.has("database"),
    docsOnly,
    unknown,
    reason,
  };
}
