import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AccountExport, MeResponse, Settings, UpdateSettingsRequest } from "@/contract/me";
import type { SessionUser } from "@/modules/auth/server/session";

type SettingsRow = Awaited<ReturnType<PrismaClient["userSettings"]["upsert"]>>;

export function toSettings(row: SettingsRow): Settings {
  return {
    country: row.country as Settings["country"],
    currency: row.currency as Settings["currency"],
    locale: row.locale,
    timeZone: row.timeZone,
    dateFormat: row.dateFormat as Settings["dateFormat"],
    timeFormat: row.timeFormat as Settings["timeFormat"],
    weekStart: row.weekStart,
    theme: row.theme as Settings["theme"],
    pushEnabled: row.pushEnabled,
    quietHoursStart: row.quietHoursStart,
    quietHoursEnd: row.quietHoursEnd,
    onboardingCompleted: row.onboardingCompletedAt !== null,
  };
}

/** Settings row for a user; created on first use if the sign-up hook missed it. */
export async function loadSettings(db: PrismaClient, userId: string) {
  return db.userSettings.upsert({ where: { userId }, create: { userId }, update: {} });
}

export async function getMe(db: PrismaClient, user: SessionUser): Promise<MeResponse> {
  const settings = await loadSettings(db, user.id);
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      createdAt: new Date(user.createdAt).toISOString(),
    },
    settings: toSettings(settings),
  };
}

export class SettingsError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function updateSettings(
  db: PrismaClient,
  userId: string,
  input: UpdateSettingsRequest,
): Promise<Settings> {
  const { displayName, completeOnboarding, ...fields } = input;
  const current = await loadSettings(db, userId);

  if (completeOnboarding) {
    const country = fields.country ?? current.country;
    const currency = fields.currency ?? current.currency;
    if (!country || !currency) {
      throw new SettingsError("onboarding_incomplete", "Choose a country and currency to finish onboarding");
    }
  }

  const [row] = await db.$transaction([
    db.userSettings.update({
      where: { userId },
      data: {
        ...fields,
        ...(completeOnboarding && !current.onboardingCompletedAt ? { onboardingCompletedAt: new Date() } : {}),
      },
    }),
    ...(displayName ? [db.user.update({ where: { id: userId }, data: { name: displayName } })] : []),
  ]);
  return toSettings(row);
}

/**
 * Profile, settings and sign-in history. Vault and My IDs data are left out on
 * purpose: they are encrypted on the device and are exported only through the
 * Vault backup, which needs both Vault passwords (docs/adr/0014).
 */
export async function exportAccount(db: PrismaClient, user: SessionUser): Promise<AccountExport> {
  const me = await getMe(db, user);
  const sessions = await db.session.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, expiresAt: true, ipAddress: true, userAgent: true },
  });
  return {
    format: "sarvix-account-export/1",
    exportedAt: new Date().toISOString(),
    user: me.user,
    settings: me.settings,
    sessions: sessions.map((s) => ({
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
    })),
  };
}
