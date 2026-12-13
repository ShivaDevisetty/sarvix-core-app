#!/usr/bin/env bash
# Encrypted Postgres backup (docs/adr/0019).
#   DATABASE_URL          database to dump (read-only use)
#   BACKUP_AGE_RECIPIENT  age public key; only its private key can decrypt
#   OUT_DIR               where to write files (default ./backup-out)
# Writes <name>.dump.age, <name>.sha256 (of the encrypted file) and
# <name>.json (table row counts, for the restore test). Never writes the
# unencrypted dump to disk.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT is not set}"
OUT_DIR="${OUT_DIR:-backup-out}"
mkdir -p "$OUT_DIR"
NAME="${BACKUP_NAME:-sarvix-$(date -u +%Y%m%dT%H%M%SZ)}"
# pg_dump does not accept Prisma's ?schema= parameter.
URL="${DATABASE_URL%%\?schema=*}"

pg_dump --format=custom --no-owner --no-privileges "$URL" \
  | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" > "$OUT_DIR/$NAME.dump.age"
(cd "$OUT_DIR" && sha256sum "$NAME.dump.age" > "$NAME.sha256")

psql "$URL" --no-psqlrc --tuples-only --no-align --command "
  SELECT json_build_object(
    'name', '$NAME',
    'createdAt', now(),
    'migrations', (SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL),
    'counts', (SELECT json_object_agg(relname, n_live_tup) FROM pg_stat_user_tables)
  )" > "$OUT_DIR/$NAME.json"
# Exact counts for the tables the restore test checks.
for table in users notes tasks events storage_connections; do
  count=$(psql "$URL" --no-psqlrc --tuples-only --no-align --command "SELECT count(*) FROM \"$table\"" 2>/dev/null || echo 0)
  tmp=$(mktemp)
  jq --arg t "$table" --argjson c "$count" '.exact[$t] = $c' "$OUT_DIR/$NAME.json" > "$tmp" && mv "$tmp" "$OUT_DIR/$NAME.json"
done
echo "name=$NAME"
echo "Backup $NAME written ($(du -h "$OUT_DIR/$NAME.dump.age" | cut -f1))."
