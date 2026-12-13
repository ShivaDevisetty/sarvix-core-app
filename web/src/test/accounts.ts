// Creates verified, signed-in test accounts against the local database, for
// integration tests that call route handlers directly.
import { randomUUID } from "node:crypto";

export const BASE = "http://localhost:3000";

export type TestAccount = {
  email: string;
  userId: string;
  token: string;
  /** Request with this account's bearer token. */
  req: (path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }) => Request;
};

const randomIp = () => `10.${200 + Math.floor(Math.random() * 50)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

export async function createTestAccount(prefix = "test"): Promise<TestAccount> {
  process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";
  process.env.HIBP = "off";
  const { getAuth } = await import("@/modules/auth/server/auth");
  const { requireDb } = await import("@/server/db");
  const auth = getAuth();
  const email = `${prefix}-${randomUUID()}@example.test`;
  const password = "correct horse battery";
  const headers = { "content-type": "application/json", origin: BASE, "x-forwarded-for": randomIp() };
  const signUp = await auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, { method: "POST", headers, body: JSON.stringify({ name: "Test User", email, password }) }),
  );
  if (signUp.status !== 200) throw new Error(`sign-up failed: ${signUp.status} ${await signUp.text()}`);
  const user = await requireDb().user.update({ where: { email }, data: { emailVerified: true } });
  const signIn = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/email`, { method: "POST", headers, body: JSON.stringify({ email, password }) }),
  );
  const token = signIn.headers.get("set-auth-token");
  if (!token) throw new Error(`sign-in failed: ${signIn.status}`);
  return {
    email,
    userId: user.id,
    token,
    req: (path, init = {}) =>
      new Request(`${BASE}${path}`, {
        method: init.method ?? "GET",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...init.headers },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
  };
}

export async function deleteTestAccounts(...accounts: Array<TestAccount | undefined>) {
  const { requireDb } = await import("@/server/db");
  await requireDb().user.deleteMany({ where: { email: { in: accounts.filter(Boolean).map((a) => a!.email) } } });
}

/** Route context with dynamic params, as Next.js passes it. */
export const ctx = <P extends Record<string, string>>(params: P = {} as P) => ({ params: Promise.resolve(params) });
