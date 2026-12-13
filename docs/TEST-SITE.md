# Free test site

A hosted copy of the web app for trying it out, at no cost: Vercel Hobby for the
app, Neon Free for the database and a small Cloudflare Worker for reminders. The
reasons are in [ADR 0002](adr/0002-hosting-and-environments.md).

**Limits**
- Use made-up data only. Neon Free keeps 6 hours of history and there are no
  other backups.
- Vercel Hobby is for personal, non-commercial use. Do not give it to customers.
- Reminders can arrive up to 15 minutes late, and Google Calendar syncs about
  every 15 to 30 minutes.
- Without your own domain, Resend only delivers to the address you signed up
  with, so only that address can create an account.
- My Files needs a Google or Microsoft OAuth client. The development storage is
  switched off here.

## 1. Create the accounts

1. **Neon:** the project is in AWS US East (Ohio), so `web/vercel.json` runs the
   app in Vercel's matching region, `cle1`. Change both together: a database far
   from the app makes every page slow. Copy both connection strings: the pooled
   one and the direct one.
2. **Vercel:** sign up for the Hobby plan.
3. **Cloudflare:** sign up for the Free plan.
4. **Resend:** sign up and create an API key.

## 2. Create the Vercel project

Run from the repository root, not from `web`:

```
pnpm dlx vercel login
pnpm dlx vercel link
```

Answer no if it offers to connect the Git repository. In the Vercel dashboard,
open the project's settings:

- **Root Directory:** `web`. Keep "Include files outside the root directory in
  the Build Step" on.
- **Node.js version:** 22 or later.
- **Environment Variables:** turn on "Enable access to System Environment
  Variables", then add these for **Production** only:

| Name | Value |
|---|---|
| `APP_ENV` | `production` |
| `DATABASE_URL` | Neon's pooled connection string |
| `DATABASE_URL_UNPOOLED` | Neon's direct connection string (used for migrations) |
| `BETTER_AUTH_SECRET` | a new random value |
| `STORAGE_TOKEN_KEY` | a different new random value |
| `CRON_SECRET` | a different new random value |
| `BETTER_AUTH_URL` | the site address, such as `https://your-project.vercel.app` |
| `CRON_INTERVAL_MINUTES` | `15` |
| `RESEND_API_KEY` | from Resend |
| `MAIL_FROM` | `Sarvix Core <onboarding@resend.dev>` |
| `ADMIN_EMAILS` | your own address |
| `REGISTRATION_MODE` | `open` until you have an account, then `invite` |

Make each random value with:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Never reuse values from production or from `web/.env`.

## 3. Deploy

```
pnpm dlx vercel deploy --prod
```

The build checks the settings above, applies the database migrations and then
builds. It stops with a list if something is missing. Pushing to GitHub never
deploys. On the Hobby plan, Vercel may refuse a deployment whose latest commit
was written by someone other than the account's owner.

## 4. Start the reminder timer

```
pnpm --filter web exec wrangler login
pnpm --filter web exec wrangler deploy --config test-cron/wrangler.jsonc
pnpm --filter web exec wrangler secret put SITE_URL --config test-cron/wrangler.jsonc
pnpm --filter web exec wrangler secret put CRON_SECRET --config test-cron/wrangler.jsonc
```

`SITE_URL` is the same as `BETTER_AUTH_URL`, and `CRON_SECRET` is the value set
on Vercel.

## 5. Check it

1. Create your account, confirm the email and sign in.
2. Set up two-step sign-in, open `/admin`, and set registration to invite only.
3. Open the device list in Settings. It should show your own public IP address.
4. Check that a made-up address can't get around the sign-in limit. This tries a
   fake account seven times, and the last tries should print `429`:

   ```powershell
   $site = "https://your-project.vercel.app"
   1..7 | ForEach-Object { curl.exe -s -o NUL -w "%{http_code}\n" -X POST "$site/api/auth/sign-in/email" -H "content-type: application/json" -H "origin: $site" -H "x-vercel-forwarded-for: 203.0.113.$_" -H "x-forwarded-for: 203.0.113.$_" --data-raw '{\"email\":\"nobody@example.com\",\"password\":\"not-a-real-password\"}' }
   ```

5. Set a reminder a few minutes ahead and wait for the next quarter hour.

## Remove it

Delete the Vercel project, the Neon project and the `sarvix-test-cron` Worker in
their dashboards.
