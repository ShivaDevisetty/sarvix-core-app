// Local stand-in for the Workers cron trigger: asks the dev server to fire due
// reminders every minute. Run beside `pnpm dev`: pnpm --filter web cron:dev
const url = process.env.CRON_URL ?? "http://localhost:3000/api/internal/notifications/run";
const headers = process.env.CRON_SECRET ? { authorization: `Bearer ${process.env.CRON_SECRET}` } : {};

async function tick() {
  try {
    const res = await fetch(url, { method: "POST", headers });
    const body = await res.json().catch(() => ({}));
    const r = body.reminders;
    console.log(`${new Date().toLocaleTimeString()} ${res.status}${r ? ` fired=${r.fired} pushed=${r.pushed} skipped=${r.skipped}` : ""}`);
  } catch (error) {
    console.log(`${new Date().toLocaleTimeString()} dev server not reachable (${error.cause?.code ?? error.message})`);
  }
}

await tick();
setInterval(tick, 60_000 - (Date.now() % 60_000) || 60_000);
