// Calls the test site's reminder job every 15 minutes (docs/TEST-SITE.md).
// Vercel's free plan only runs scheduled jobs once a day.

type Env = { SITE_URL?: string; CRON_SECRET?: string };

const worker = {
  async scheduled(_controller: unknown, env: Env) {
    if (!env.SITE_URL || !env.CRON_SECRET) throw new Error("SITE_URL and CRON_SECRET must be set");
    const url = new URL("/api/internal/notifications/run", env.SITE_URL);
    if (url.protocol !== "https:") throw new Error("SITE_URL must start with https://");
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
      // Never carry the secret to another address.
      redirect: "manual",
    });
    if (!res.ok) throw new Error(`Reminder run failed: ${res.status}`);
  },
};

export default worker;
