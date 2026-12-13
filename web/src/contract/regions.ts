import { z } from "./zod";

export const DATE_FORMATS = ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"] as const;
export const TIME_FORMATS = ["12h", "24h"] as const;
export const THEMES = ["system", "light", "dark"] as const;

/**
 * Supported countries (docs/ROADMAP.md, target countries) with the defaults
 * onboarding suggests. Every value can be changed by the user afterwards.
 */
export const REGIONS = [
  { country: "IN", name: "India", currency: "INR", locale: "en-IN", timeZone: "Asia/Kolkata", dateFormat: "DD/MM/YYYY", timeFormat: "12h", weekStart: 1 },
  { country: "US", name: "United States", currency: "USD", locale: "en-US", timeZone: "America/New_York", dateFormat: "MM/DD/YYYY", timeFormat: "12h", weekStart: 0 },
  { country: "PH", name: "Philippines", currency: "PHP", locale: "en-PH", timeZone: "Asia/Manila", dateFormat: "MM/DD/YYYY", timeFormat: "12h", weekStart: 0 },
  { country: "AE", name: "United Arab Emirates", currency: "AED", locale: "en-AE", timeZone: "Asia/Dubai", dateFormat: "DD/MM/YYYY", timeFormat: "12h", weekStart: 1 },
  { country: "ID", name: "Indonesia", currency: "IDR", locale: "id-ID", timeZone: "Asia/Jakarta", dateFormat: "DD/MM/YYYY", timeFormat: "24h", weekStart: 1 },
  { country: "GB", name: "United Kingdom", currency: "GBP", locale: "en-GB", timeZone: "Europe/London", dateFormat: "DD/MM/YYYY", timeFormat: "24h", weekStart: 1 },
  { country: "BR", name: "Brazil", currency: "BRL", locale: "pt-BR", timeZone: "America/Sao_Paulo", dateFormat: "DD/MM/YYYY", timeFormat: "24h", weekStart: 0 },
  { country: "MY", name: "Malaysia", currency: "MYR", locale: "en-MY", timeZone: "Asia/Kuala_Lumpur", dateFormat: "DD/MM/YYYY", timeFormat: "12h", weekStart: 1 },
  { country: "CA", name: "Canada", currency: "CAD", locale: "en-CA", timeZone: "America/Toronto", dateFormat: "YYYY-MM-DD", timeFormat: "12h", weekStart: 0 },
  { country: "AU", name: "Australia", currency: "AUD", locale: "en-AU", timeZone: "Australia/Sydney", dateFormat: "DD/MM/YYYY", timeFormat: "12h", weekStart: 1 },
  { country: "MX", name: "Mexico", currency: "MXN", locale: "es-MX", timeZone: "America/Mexico_City", dateFormat: "DD/MM/YYYY", timeFormat: "24h", weekStart: 0 },
  { country: "SA", name: "Saudi Arabia", currency: "SAR", locale: "en-SA", timeZone: "Asia/Riyadh", dateFormat: "DD/MM/YYYY", timeFormat: "12h", weekStart: 0 },
  { country: "VN", name: "Vietnam", currency: "VND", locale: "vi-VN", timeZone: "Asia/Ho_Chi_Minh", dateFormat: "DD/MM/YYYY", timeFormat: "24h", weekStart: 1 },
  { country: "ZA", name: "South Africa", currency: "ZAR", locale: "en-ZA", timeZone: "Africa/Johannesburg", dateFormat: "YYYY-MM-DD", timeFormat: "24h", weekStart: 0 },
  { country: "SG", name: "Singapore", currency: "SGD", locale: "en-SG", timeZone: "Asia/Singapore", dateFormat: "DD/MM/YYYY", timeFormat: "12h", weekStart: 0 },
] as const satisfies ReadonlyArray<{
  country: string;
  name: string;
  currency: string;
  locale: string;
  timeZone: string;
  dateFormat: (typeof DATE_FORMATS)[number];
  timeFormat: (typeof TIME_FORMATS)[number];
  weekStart: number;
}>;

export const COUNTRY_CODES = REGIONS.map((r) => r.country) as [string, ...string[]];
export const CURRENCY_CODES = [...new Set(REGIONS.map((r) => r.currency))] as [string, ...string[]];

export const Region = z
  .object({
    country: z.string().length(2),
    name: z.string(),
    currency: z.string().length(3),
    locale: z.string(),
    timeZone: z.string(),
    dateFormat: z.enum(DATE_FORMATS),
    timeFormat: z.enum(TIME_FORMATS),
    weekStart: z.int().min(0).max(6),
  })
  .openapi("Region");

export const RegionsResponse = z.object({ regions: z.array(Region) }).openapi("RegionsResponse");
