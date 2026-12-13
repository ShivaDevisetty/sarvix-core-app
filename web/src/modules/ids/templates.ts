/**
 * My IDs templates (contract/id-templates.json, shared with Flutter): the
 * generic document types, with country-specific names, number formats and
 * whether the document expires.
 */
import type { IdType } from "@/contract/vault";
import { ID_TEMPLATES_DATA } from "./templates.g";

export type IdField = { key: string; label: string; secret?: boolean };
export type IdTemplate = { label: string; number: string; expires: boolean; mrz: boolean; pattern?: string; fields: IdField[] };

type TypeData = { label: string; number: string; expires: boolean; mrz?: boolean; fields: readonly IdField[] };
type Override = Partial<Omit<TypeData, "fields">> & { pattern?: string };
type CountryData = { name: string; alpha3: string; types: Partial<Record<IdType, Override>> };

const TYPES = ID_TEMPLATES_DATA.types as unknown as Record<IdType, TypeData>;
const COUNTRIES = ID_TEMPLATES_DATA.countries as unknown as Record<string, CountryData>;

export const TEMPLATE_COUNTRIES: { code: string; name: string }[] = Object.entries(COUNTRIES)
  .map(([code, c]) => ({ code, name: c.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function templateFor(type: IdType, country: string): IdTemplate {
  const base = TYPES[type];
  const o = COUNTRIES[country]?.types[type] ?? {};
  return {
    label: o.label ?? base.label,
    number: o.number ?? base.number,
    expires: o.expires ?? base.expires,
    mrz: o.mrz ?? base.mrz ?? false,
    pattern: o.pattern,
    fields: [...base.fields],
  };
}

export const typeLabel = (type: IdType) => TYPES[type].label;

/** Checks a number against the country's format, ignoring spaces and dashes the pattern does not expect. */
export function numberLooksValid(template: IdTemplate, value: string): boolean | null {
  if (!template.pattern || !value) return null;
  const re = new RegExp(template.pattern);
  return re.test(value.trim().toUpperCase()) || re.test(value.replace(/[\s-]/g, "").toUpperCase());
}

/** MRZ issuing-state codes to two-letter country codes, for the countries with templates. */
export function countryFromMrz(alpha3: string): string | undefined {
  const code = alpha3.replace(/</g, "");
  return Object.entries(COUNTRIES).find(([, c]) => c.alpha3 === code)?.[0];
}

/** All countries the browser knows, for documents outside the templates. */
export function allCountries(locale?: string): { code: string; name: string }[] {
  const names = new Intl.DisplayNames(locale ? [locale] : undefined, { type: "region" });
  const out: { code: string; name: string }[] = [];
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      try {
        const name = names.of(code);
        if (name && name !== code) out.push({ code, name });
      } catch {
        // not a region
      }
    }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}
