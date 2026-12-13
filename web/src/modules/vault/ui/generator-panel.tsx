"use client";

import { useState } from "react";
import { Button, Card, Field, Input } from "@/components/ui";
import { DEFAULT_PASSPHRASE, DEFAULT_PASSWORD, generatePassphrase, generatePassword, generatedBits, type PassphraseOptions, type PasswordOptions } from "../generator";

export function GeneratorPanel() {
  const [kind, setKind] = useState<"password" | "passphrase">("password");
  const [pw, setPw] = useState<PasswordOptions>(DEFAULT_PASSWORD);
  const [pp, setPp] = useState<PassphraseOptions>(DEFAULT_PASSPHRASE);
  const make = () => (kind === "password" ? generatePassword(pw) : generatePassphrase(pp));
  const [value, setValue] = useState(() => generatePassword(DEFAULT_PASSWORD));
  const [copied, setCopied] = useState(false);
  const bits = Math.round(kind === "password" ? generatedBits("password", pw) : generatedBits("passphrase", pp));

  const regenerate = (next?: () => string) => {
    try {
      setValue(next ? next() : make());
      setCopied(false);
    } catch {
      setValue("");
    }
  };

  return (
    <Card title="Password generator" description="Made on this device with a secure random source. Nothing is saved unless you put it in an item.">
      <div className="flex gap-2" role="tablist">
        {(["password", "passphrase"] as const).map((k) => (
          <Button
            key={k}
            role="tab"
            aria-selected={kind === k}
            variant={kind === k ? "primary" : "secondary"}
            onClick={() => {
              setKind(k);
              regenerate(() => (k === "password" ? generatePassword(pw) : generatePassphrase(pp)));
            }}
          >
            {k === "password" ? "Password" : "Passphrase"}
          </Button>
        ))}
      </div>
      <output className="block break-all rounded-lg bg-surface-raised p-4 font-mono text-lg">{value || "Choose at least one kind of character"}</output>
      <p className="text-xs text-muted">About {bits} bits of randomness.</p>
      <div className="flex gap-2">
        <Button onClick={() => regenerate()}>New</Button>
        <Button
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          }}
          disabled={!value}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      {kind === "password" ? (
        <div className="flex flex-col gap-3">
          <Field label={`Length: ${pw.length}`}>
            <input type="range" min={8} max={64} value={pw.length} onChange={(e) => (setPw({ ...pw, length: Number(e.target.value) }), regenerate(() => generatePassword({ ...pw, length: Number(e.target.value) })))} />
          </Field>
          {(
            [
              ["lower", "Lower-case letters"],
              ["upper", "Capital letters"],
              ["digits", "Digits"],
              ["symbols", "Symbols"],
              ["avoidAmbiguous", "Avoid look-alikes (l, 1, O, 0)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={pw[key]}
                onChange={(e) => {
                  const next = { ...pw, [key]: e.target.checked };
                  setPw(next);
                  regenerate(() => generatePassword(next));
                }}
              />
              {label}
            </label>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label={`Words: ${pp.words}`}>
            <input type="range" min={4} max={12} value={pp.words} onChange={(e) => (setPp({ ...pp, words: Number(e.target.value) }), regenerate(() => generatePassphrase({ ...pp, words: Number(e.target.value) })))} />
          </Field>
          <Field label="Separator">
            <Input value={pp.separator} maxLength={3} onChange={(e) => (setPp({ ...pp, separator: e.target.value }), regenerate(() => generatePassphrase({ ...pp, separator: e.target.value })))} />
          </Field>
          {(
            [
              ["capitalize", "Capitalise words"],
              ["addNumber", "Add a number"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={pp[key]}
                onChange={(e) => {
                  const next = { ...pp, [key]: e.target.checked };
                  setPp(next);
                  regenerate(() => generatePassphrase(next));
                }}
              />
              {label}
            </label>
          ))}
        </div>
      )}
    </Card>
  );
}
