import { LocalTime } from "./common";
import { COUNTRY_CODES, CURRENCY_CODES, DATE_FORMATS, THEMES, TIME_FORMATS } from "./regions";
import { z } from "./zod";

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const isLocale = (locale: string) => {
  try {
    return Intl.getCanonicalLocales(locale).length === 1;
  } catch {
    return false;
  }
};

export const Settings = z
  .object({
    country: z.enum(COUNTRY_CODES).nullable(),
    currency: z.enum(CURRENCY_CODES).nullable(),
    locale: z.string().refine(isLocale, "Unknown locale"),
    timeZone: z.string().refine(isTimeZone, "Unknown time zone"),
    dateFormat: z.enum(DATE_FORMATS),
    timeFormat: z.enum(TIME_FORMATS),
    weekStart: z.int().min(0).max(6),
    theme: z.enum(THEMES),
    pushEnabled: z.boolean(),
    quietHoursStart: LocalTime.nullable(),
    quietHoursEnd: LocalTime.nullable(),
    onboardingCompleted: z.boolean(),
  })
  .openapi("Settings");

export type Settings = z.infer<typeof Settings>;

export const UpdateSettingsRequest = Settings.omit({ onboardingCompleted: true })
  .partial()
  .extend({
    displayName: z.string().trim().min(1).max(80).optional(),
    /** Marks onboarding finished; requires country and currency to be set. */
    completeOnboarding: z.literal(true).optional(),
  })
  .strict()
  .openapi("UpdateSettingsRequest");

export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequest>;

export const MeResponse = z
  .object({
    user: z.object({
      id: z.string(),
      name: z.string(),
      email: z.email(),
      emailVerified: z.boolean(),
      twoFactorEnabled: z.boolean(),
      createdAt: z.iso.datetime(),
    }),
    settings: Settings,
  })
  .openapi("MeResponse");

export type MeResponse = z.infer<typeof MeResponse>;

/** Everything Sarvix holds about the account (spec: data export). */
export const AccountExport = z
  .object({
    format: z.literal("sarvix-account-export/1"),
    exportedAt: z.iso.datetime(),
    user: MeResponse.shape.user,
    settings: Settings,
    sessions: z.array(
      z.object({
        createdAt: z.iso.datetime(),
        expiresAt: z.iso.datetime(),
        ipAddress: z.string().nullable(),
        userAgent: z.string().nullable(),
      }),
    ),
  })
  .openapi("AccountExport");

export type AccountExport = z.infer<typeof AccountExport>;
