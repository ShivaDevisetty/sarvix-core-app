#!/usr/bin/env bash
# Restores a backup into an empty, throwaway database and checks it
# (docs/adr/0019).
#   BACKUP_FILE        path to <name>.dump.age (with .sha256 and .json beside it)
#   BACKUP_AGE_KEY     age private key (identity file contents)
#   RESTORE_URL        empty database to restore into (never production)
#   STORAGE_TOKEN_KEY  optional: also check one sealed token opens
set -euo pipefail
: "${BACKUP_FILE:?BACKUP_FILE is not set}"
: "${BACKUP_AGE_KEY:?BACKUP_AGE_KEY is not set}"
: "${RESTORE_URL:?RESTORE_URL is not set}"
case "$RESTORE_URL" in
  *localhost*|*127.0.0.1*|*@postgres:*) ;;
  *) echo "Refusing: RESTORE_URL must be a local throwaway database" >&2; exit 1 ;;
esac
DIR=$(dirname "$BACKUP_FILE")
BASE=$(basename "$BACKUP_FILE" .dump.age)
URL="${RESTORE_URL%%\?schema=*}"

(cd "$DIR" && sha256sum --check --status "$BASE.sha256") || { echo "Checksum mismatch" >&2; exit 1; }
KEY_FILE=$(mktemp); trap 'rm -f "$KEY_FILE"' EXIT
printf '%s\n' "$BACKUP_AGE_KEY" > "$KEY_FILE"
age --decrypt --identity "$KEY_FILE" "$BACKUP_FILE" | pg_restore --no-owner --no-privileges --exit-on-error --dbname "$URL"

fail=0
want=$(jq '.migrations' "$DIR/$BASE.json")
got=$(psql "$URL" --no-psqlrc -tAc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL")
[ "$want" = "$got" ] || { echo "Migrations: expected $want, restored $got" >&2; fail=1; }
for table in $(jq -r '.exact | keys[]' "$DIR/$BASE.json"); do
  want=$(jq ".exact[\"$table\"]" "$DIR/$BASE.json")
  got=$(psql "$URL" --no-psqlrc -tAc "SELECT count(*) FROM \"$table\"")
  [ "$want" = "$got" ] || { echo "$table: expected $want rows, restored $got" >&2; fail=1; }
  echo "$table: $got rows"
done
if [ -n "${STORAGE_TOKEN_KEY:-}" ] && [ -n "${WEB_DIR:-}" ]; then
  (cd "$WEB_DIR" && DATABASE_URL="$RESTORE_URL" pnpm -s storage:rotate --check) || fail=1
fi
[ "$fail" = 0 ] && echo "Restore test passed for $BASE." || { echo "Restore test FAILED for $BASE." >&2; exit 1; }
