#!/usr/bin/env bash
# Smoke checks against a deployed site (docs/adr/0019): health, the sign-in
# page and one signed-in API call with the dedicated smoke account.
#   smoke.sh <base-url>     (SMOKE_EMAIL and SMOKE_PASSWORD in the environment)
set -euo pipefail
BASE="${1:?base URL}"
: "${SMOKE_EMAIL:?}" "${SMOKE_PASSWORD:?}"
# The Origin header sign-in expects; differs from BASE only behind a proxy.
ORIGIN="${SMOKE_ORIGIN:-$BASE}"
for attempt in 1 2 3; do
  # Several requests, so both versions are likely hit during a split rollout.
  for i in 1 2 3 4 5; do
    curl -fsS "$BASE/api/v1/health" | jq -e '.status == "ok" and .database == "ok"' >/dev/null
  done && break
  [ "$attempt" = 3 ] && { echo "Health check failed" >&2; exit 1; }
  sleep 10
done
curl -fsS -o /dev/null "$BASE/auth/sign-in"
TOKEN=$(curl -fsS -D - -o /dev/null -H "content-type: application/json" -H "origin: $ORIGIN" \
  --data "$(jq -n --arg e "$SMOKE_EMAIL" --arg p "$SMOKE_PASSWORD" '{email:$e,password:$p}')" \
  "$BASE/api/auth/sign-in/email" | tr -d '\r' | awk -F': ' 'tolower($1)=="set-auth-token"{print $2}')
[ -n "$TOKEN" ] || { echo "Smoke sign-in failed" >&2; exit 1; }
[ -n "${GITHUB_ACTIONS:-}" ] && echo "::add-mask::$TOKEN"
curl -fsS -H "authorization: Bearer $TOKEN" "$BASE/api/v1/me/membership" | jq -e '.plan.key' >/dev/null
curl -fsS -X POST -H "authorization: Bearer $TOKEN" -H "origin: $ORIGIN" "$BASE/api/auth/sign-out" >/dev/null || true
echo "Smoke tests passed for $BASE."
