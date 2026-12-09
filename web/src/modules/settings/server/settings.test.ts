import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DATABASE_URL = process.env.DATABASE_URL;
const BASE = "http://localhost:3000";

describe.skipIf(!DATABASE_URL)("settings API", () => {
  let token: string;
  let routes: {
    me: typeof import("@/app/api/v1/me/route");
    settings: typeof import("@/app/api/v1/me/settings/route");
    exp: typeof import("@/app/api/v1/me/export/route");
  };
  const email = `settings-${randomUUID()}@example.test`;

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";
    process.env.HIBP = "off";
    const { getAuth } = await import("@/modules/auth/server/auth");
    const { requireDb } = await import("@/server/db");
    const auth = getAuth();
    const headers = { "content-type": "application/json", origin: BASE, "x-forwarded-for": `10.201.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
    const signUp = await auth.handler(
      new Request(`${BASE}/api/auth/sign-up/email`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Ravi", email, password: "correct horse battery" }),
      }),
    );
    if (signUp.status !== 200) throw new Error(`sign-up failed: ${signUp.status} ${await signUp.text()}`);
    await requireDb().user.update({ where: { email }, data: { emailVerified: true } });
    const signIn = await auth.handler(
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: "POST",
        headers,
        body: JSON.stringify({ email, password: "correct horse battery" }),
      }),
    );
    token = signIn.headers.get("set-auth-token")!;
    routes = {
      me: await import("@/app/api/v1/me/route"),
      settings: await import("@/app/api/v1/me/settings/route"),
      exp: await import("@/app/api/v1/me/export/route"),
    };
  });

  afterAll(async () => {
    const { requireDb } = await import("@/server/db");
    await requireDb().user.deleteMany({ where: { email } });
  });

  const req = (path: string, init: { method?: string; body?: unknown; auth?: boolean; origin?: string } = {}) =>
    new Request(`${BASE}${path}`, {
      method: init.method ?? "GET",
      headers: {
        "content-type": "application/json",
        ...(init.auth === false ? {} : { authorization: `Bearer ${token}` }),
        ...(init.origin ? { origin: init.origin } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });

  it("requires a signed-in user", async () => {
    const res = await routes.me.GET(req("/api/v1/me", { auth: false }));
    expect(res.status).toBe(401);
  });

  it("rejects cookie-style writes from another origin", async () => {
    const res = await routes.settings.PATCH(
      req("/api/v1/me/settings", { method: "PATCH", body: { theme: "dark" }, auth: false, origin: "https://evil.example" }),
    );
    expect(res.status).toBe(403);
  });

  it("starts with onboarding not completed", async () => {
    const body = await (await routes.me.GET(req("/api/v1/me"))).json();
    expect(body.user.email).toBe(email);
    expect(body.settings).toMatchObject({ onboardingCompleted: false, country: null, theme: "system" });
  });

  it("refuses to finish onboarding without country and currency", async () => {
    const res = await routes.settings.PATCH(req("/api/v1/me/settings", { method: "PATCH", body: { completeOnboarding: true } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("onboarding_incomplete");
  });

  it("validates values", async () => {
    for (const body of [{ country: "XX" }, { timeZone: "Mars/Olympus" }, { weekStart: 9 }, { unknown: 1 }]) {
      const res = await routes.settings.PATCH(req("/api/v1/me/settings", { method: "PATCH", body }));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("completes onboarding and updates the display name", async () => {
    const res = await routes.settings.PATCH(
      req("/api/v1/me/settings", {
        method: "PATCH",
        body: {
          displayName: "Ravi K",
          country: "IN",
          currency: "INR",
          locale: "en-IN",
          timeZone: "Asia/Kolkata",
          dateFormat: "DD/MM/YYYY",
          timeFormat: "12h",
          weekStart: 1,
          theme: "dark",
          completeOnboarding: true,
        },
      }),
    );
    expect(res.status).toBe(200);
    const me = await (await routes.me.GET(req("/api/v1/me"))).json();
    expect(me.user.name).toBe("Ravi K");
    expect(me.settings).toMatchObject({ country: "IN", currency: "INR", theme: "dark", onboardingCompleted: true });
  });

  it("exports the account", async () => {
    const res = await routes.exp.GET(req("/api/v1/me/export"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("sarvix-account-");
    const body = await res.json();
    expect(body.format).toBe("sarvix-account-export/1");
    expect(body.user.email).toBe(email);
    expect(body.sessions.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toMatch(/password|token/i);
  });
});
