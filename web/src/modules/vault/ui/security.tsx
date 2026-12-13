"use client";

import { useState } from "react";
import { Alert, Button, Card, Chip } from "@/components/ui";
import { api, messageOf } from "@/lib/api-client";
import { BreachChecker } from "../breach";
import { CATEGORY_TEMPLATES, type ItemSecret } from "../items";
import { revealAll } from "../session";
import { estimateStrength } from "../strength";
import type { Row } from "./use-vault-data";
import { useViewPassword } from "./view-prompt";

type Finding = { id: string; title: string; problems: string[] };
type Report = { checked: number; weak: number; reused: number; breached: number; noTwoFactor: number; old: number; breachOffline: boolean; findings: Finding[]; score: number };

const OLD_DAYS = 365;

/**
 * Checks every password on this device (spec: Security Center). Passwords are
 * decrypted in memory only for the check; the breach lookup sends the first
 * 5 characters of each password's SHA-1 hash, never the password.
 */
export function SecurityCenter({ rows, onOpen }: { rows: Row[]; onOpen: (id: string) => void }) {
  const askView = useViewPassword();
  const [report, setReport] = useState<Report | null>(null);
  const [checkBreaches, setCheckBreaches] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = () =>
    askView("Enter your view password to check every password in the Vault on this device.", async (pw) => {
      setBusy(true);
      setError(undefined);
      try {
        const all = await revealAll(pw, "security_check");
        all.viewWrapKey.fill(0);
        const live = rows.filter((r) => !r.deletedAt && !r.archived);
        const secrets = new Map(all.items.map((i) => [i.id, i.secret as ItemSecret]));
        const usage = new Map<string, number>();
        for (const r of live) {
          const s = secrets.get(r.id);
          if (s?.password) usage.set(s.password, (usage.get(s.password) ?? 0) + 1);
          s?.history.forEach((h) => usage.set(h.password, (usage.get(h.password) ?? 0) + 0.5));
        }
        const checker = new BreachChecker();
        let breachOffline = false;
        const findings: Finding[] = [];
        const counts = { weak: 0, reused: 0, breached: 0, noTwoFactor: 0, old: 0 };
        let checked = 0;
        for (const r of live) {
          const s = secrets.get(r.id);
          if (!s?.password || !CATEGORY_TEMPLATES[r.category].password) continue;
          checked++;
          const problems: string[] = [];
          const strength = estimateStrength(s.password);
          if (strength.score < 3) {
            counts.weak++;
            problems.push(`${strength.label} password`);
          }
          if ((usage.get(s.password) ?? 0) > 1) {
            counts.reused++;
            problems.push("Used for more than one item, or used before");
          }
          if (checkBreaches) {
            const n = await checker.count(s.password);
            if (n === null) breachOffline = true;
            else if (n > 0) {
            counts.breached++;
            problems.push(`Seen in ${n.toLocaleString()} data breaches`);
          }
          }
          if (!r.browse.twoFactor && r.browse.url) {
            counts.noTwoFactor++;
            problems.push("No two-step verification recorded");
          }
          const age = r.passwordChangedAt ? (Date.now() - Date.parse(r.passwordChangedAt)) / 86_400_000 : 0;
          if (age > OLD_DAYS) {
            counts.old++;
            problems.push(`Not changed for ${Math.floor(age / 30)} months`);
          }
          if (problems.length) findings.push({ id: r.id, title: r.browse.title, problems });
        }
        secrets.clear();
        usage.clear();
        // Score: start at 100; weak, reused and breached weigh most.
        const penalty = checked ? ((counts.breached * 3 + counts.reused * 2 + counts.weak * 2 + counts.old + counts.noTwoFactor * 0.5) / (checked * 3)) * 100 : 0;
        const score = Math.max(0, Math.round(100 - penalty));
        findings.sort((a, b) => b.problems.length - a.problems.length);
        setReport({ checked, ...counts, breachOffline, findings, score });
        if (counts.weak || counts.reused || counts.breached) {
          void api("/api/v1/vault/security-alert", { method: "POST", body: { weak: counts.weak, reused: counts.reused, breached: counts.breached } }).catch(() => undefined);
        }
        return true;
      } catch (e) {
        setError(messageOf(e));
      } finally {
        setBusy(false);
      }
    });

  return (
    <div className="flex flex-col gap-4">
      <Card
        title="Security check"
        description="Finds weak, reused and breached passwords and accounts without two-step verification. The check runs on this device; results are not stored."
      >
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={checkBreaches} onChange={(e) => setCheckBreaches(e.target.checked)} />
          <span>
            Check known data breaches with Have I Been Pwned. Only the first 5 characters of a one-way hash of each password are sent; the password never leaves
            this device.
          </span>
        </label>
        {error && <Alert tone="error">{error}</Alert>}
        <Button onClick={run} disabled={busy} className="self-start">
          {busy ? "Checking…" : report ? "Check again" : "Run the security check"}
        </Button>
      </Card>

      {report && (
        <Card title={`Score: ${report.score} / 100`} description={`${report.checked} passwords checked.`}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(
              [
                ["Breached", report.breached],
                ["Reused", report.reused],
                ["Weak", report.weak],
                ["Over a year old", report.old],
                ["No two-step", report.noTwoFactor],
              ] as const
            ).map(([label, n]) => (
              <div key={label} className="rounded-xl border border-border p-3 text-center">
                <p className={`text-2xl font-semibold ${n ? "text-danger" : ""}`}>{n}</p>
                <p className="text-xs text-muted">{label}</p>
              </div>
            ))}
          </div>
          {report.breachOffline && <Alert tone="info">The breach service could not be reached, so some passwords were not checked for breaches.</Alert>}
          <p className="text-xs text-muted">
            How the score works: it starts at 100 and drops most for breached, reused and weak passwords, less for old passwords and missing two-step
            verification.
          </p>
          {report.findings.length === 0 ? (
            <Alert tone="success">No problems found.</Alert>
          ) : (
            <ul className="flex flex-col gap-2">
              {report.findings.map((f) => (
                <li key={f.id}>
                  <button type="button" onClick={() => onOpen(f.id)} className="flex w-full flex-col gap-1 rounded-xl border border-border p-3 text-left hover:bg-surface-raised">
                    <span className="font-medium">{f.title}</span>
                    <span className="flex flex-wrap gap-1">
                      {f.problems.map((p) => (
                        <Chip key={p} tone={/breach|more than one|weak/i.test(p) ? "danger" : "default"}>
                          {p}
                        </Chip>
                      ))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
