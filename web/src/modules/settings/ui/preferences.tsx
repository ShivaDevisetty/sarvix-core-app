"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Alert, Button, Card, Field, Input, Select } from "@/components/ui";
import type { Settings, UpdateSettingsRequest } from "@/contract/me";
import { DATE_FORMATS, REGIONS } from "@/contract/regions";

type Prefs = Omit<Settings, "onboardingCompleted">;

const WEEKDAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 6, label: "Saturday" },
];

async function saveSettings(body: UpdateSettingsRequest): Promise<string | undefined> {
  try {
    const res = await fetch("/api/v1/me/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return undefined;
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    return data?.error?.message ?? "Couldn't save your settings.";
  } catch {
    return "Couldn't reach Sarvix. Check your connection and try again.";
  }
}

function timeZones(current: string) {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return all.includes(current) ? all : [current, ...all];
}

/** Region, format and theme controls shared by onboarding and Settings. */
function PreferenceFields({ prefs, onChange }: { prefs: Prefs; onChange: (next: Prefs) => void }) {
  const zones = useMemo(() => timeZones(prefs.timeZone), [prefs.timeZone]);
  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => onChange({ ...prefs, [key]: value });
  const sample = useMemo(() => {
    if (!prefs.currency) return "";
    try {
      return new Intl.NumberFormat(prefs.locale, { style: "currency", currency: prefs.currency }).format(1234567.89);
    } catch {
      return "";
    }
  }, [prefs.locale, prefs.currency]);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Country" hint="Choosing a country fills in the usual formats; you can change any of them.">
        <Select
          value={prefs.country ?? ""}
          required
          onChange={(e) => {
            const region = REGIONS.find((r) => r.country === e.target.value);
            if (!region) return;
            onChange({
              ...prefs,
              country: region.country,
              currency: region.currency,
              locale: region.locale,
              timeZone: prefs.country ? region.timeZone : prefs.timeZone,
              dateFormat: region.dateFormat,
              timeFormat: region.timeFormat,
              weekStart: region.weekStart,
            });
          }}
        >
          <option value="" disabled>
            Choose a country
          </option>
          {REGIONS.map((r) => (
            <option key={r.country} value={r.country}>
              {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Main currency" hint={sample && `Amounts look like ${sample}`}>
        <Select value={prefs.currency ?? ""} required onChange={(e) => set("currency", e.target.value as Prefs["currency"])}>
          <option value="" disabled>
            Choose a currency
          </option>
          {[...new Set(REGIONS.map((r) => r.currency))].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Time zone">
        <Select value={prefs.timeZone} onChange={(e) => set("timeZone", e.target.value)}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll("_", " ")}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Date format">
        <Select value={prefs.dateFormat} onChange={(e) => set("dateFormat", e.target.value as Prefs["dateFormat"])}>
          {DATE_FORMATS.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </Select>
      </Field>
      <Field label="Time format">
        <Select value={prefs.timeFormat} onChange={(e) => set("timeFormat", e.target.value as Prefs["timeFormat"])}>
          <option value="12h">12-hour (2:30 PM)</option>
          <option value="24h">24-hour (14:30)</option>
        </Select>
      </Field>
      <Field label="Week starts on">
        <Select value={prefs.weekStart} onChange={(e) => set("weekStart", Number(e.target.value))}>
          {WEEKDAYS.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Appearance">
        <Select value={prefs.theme} onChange={(e) => set("theme", e.target.value as Prefs["theme"])}>
          <option value="system">Match my device</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </Select>
      </Field>
    </div>
  );
}

function pick(settings: Settings): Prefs {
  const { onboardingCompleted, ...prefs } = settings;
  void onboardingCompleted;
  return prefs;
}

export function OnboardingForm({ name, settings }: { name: string; settings: Settings }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(name);
  const [prefs, setPrefs] = useState<Prefs>(() => {
    const initial = pick(settings);
    // Start from the device's time zone when the account still has the default.
    if (initial.timeZone === "UTC") initial.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    return initial;
  });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        const message = await saveSettings({ ...prefs, displayName, completeOnboarding: true } as UpdateSettingsRequest);
        setPending(false);
        if (message) return setError(message);
        router.replace("/home");
        router.refresh();
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="What should we call you?">
        <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={80} />
      </Field>
      <PreferenceFields prefs={prefs} onChange={setPrefs} />
      <Button type="submit" disabled={pending || !prefs.country || !prefs.currency}>
        {pending ? "Saving…" : "Finish setup"}
      </Button>
    </form>
  );
}

export function PreferencesForm({ name, settings }: { name: string; settings: Settings }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(name);
  const [prefs, setPrefs] = useState<Prefs>(() => pick(settings));
  const [status, setStatus] = useState<{ tone: "error" | "success"; text: string }>();
  const [pending, setPending] = useState(false);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        const message = await saveSettings({ ...prefs, displayName } as UpdateSettingsRequest);
        setPending(false);
        setStatus(message ? { tone: "error", text: message } : { tone: "success", text: "Saved." });
        if (!message) router.refresh();
      }}
    >
      <Card title="Profile and region" description="Used to format dates, times and money across Sarvix.">
        {status && <Alert tone={status.tone}>{status.text}</Alert>}
        <Field label="Display name">
          <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={80} />
        </Field>
        <PreferenceFields prefs={prefs} onChange={setPrefs} />
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </Card>
    </form>
  );
}
