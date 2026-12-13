// Build step for the free test site on Vercel (docs/TEST-SITE.md). Checks the
// settings, applies database migrations, then builds. Prints names of missing
// settings, never values.
import { spawnSync } from "node:child_process";

const env = process.env;
const problems = [];

// Previews would share the one test database, so only `--prod` deploys build.
if (!env.VERCEL_ENV) problems.push('Turn on "Enable access to System Environment Variables" in the Vercel project settings.');
else if (env.VERCEL_ENV !== "production") problems.push("Deploy with `vercel deploy --prod`; preview deployments are turned off.");

for (const name of ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "CRON_SECRET", "STORAGE_TOKEN_KEY", "RESEND_API_KEY", "MAIL_FROM"]) {
  if (!env[name]) problems.push(`${name} is not set.`);
}
if (env.APP_ENV !== "production") problems.push("APP_ENV must be production, so the test site gets the same protections.");
if (env.CRON_INTERVAL_MINUTES !== "15") problems.push("CRON_INTERVAL_MINUTES must be 15, matching web/test-cron/wrangler.jsonc.");

if (problems.length > 0) {
  console.error(`Not building:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}

function run(command, extraEnv = {}) {
  const { status } = spawnSync(command, { stdio: "inherit", shell: true, env: { ...env, ...extraEnv } });
  if (status !== 0) process.exit(status ?? 1);
}

// Migrations take a session lock, which Neon's pooled address does not support.
run("pnpm db:deploy", { DATABASE_URL: env.DATABASE_URL_UNPOOLED || env.DATABASE_URL });
run("pnpm build");
