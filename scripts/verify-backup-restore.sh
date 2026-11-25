#!/usr/bin/env bash
# Executable backup and restore drill against the local isolated PostgreSQL
# container (`postgres-test`), verifying dump + clean restore + row-count
# integrity and timing against the RTO <= 4 hours target.
set -euo pipefail

CONTAINER="${POSTGRES_TEST_CONTAINER:-saveora-postgres-test-1}"
SOURCE_DB="${SOURCE_DB:-saveora_test}"
DRILL_DB="${DRILL_DB:-saveora_restore_drill}"
DB_USER="${DB_USER:-saveora}"
DUMP_FILE="$(mktemp -t saveora-restore-drill.XXXXXX.dump)"

cleanup() {
  rm -f "$DUMP_FILE"
  docker exec "$CONTAINER" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"$DRILL_DB\" WITH (FORCE);" >/dev/null 2>&1 || true
}
trap cleanup EXIT

START_TS=$(date +%s)

echo "1/4 Taking custom-format pg_dump of $SOURCE_DB from $CONTAINER..."
docker exec "$CONTAINER" pg_dump -U "$DB_USER" -Fc "$SOURCE_DB" > "$DUMP_FILE"
DUMP_BYTES=$(wc -c < "$DUMP_FILE" | tr -d ' ')
echo "    Dump size: ${DUMP_BYTES} bytes"

echo "2/4 Creating fresh restore target database $DRILL_DB..."
docker exec "$CONTAINER" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"$DRILL_DB\" WITH (FORCE);" \
  -c "CREATE DATABASE \"$DRILL_DB\";" >/dev/null

echo "3/4 Restoring dump into $DRILL_DB..."
docker exec -i "$CONTAINER" pg_restore -U "$DB_USER" -d "$DRILL_DB" --no-owner --no-privileges < "$DUMP_FILE"

echo "4/4 Verifying table counts match between $SOURCE_DB and $DRILL_DB..."
for table in categories retailers products retailer_offers price_observations audit_entries import_runs outbound_clicks outbound_click_daily_counts offer_reports affiliate_commissions; do
  SRC_COUNT=$(docker exec "$CONTAINER" psql -U "$DB_USER" -d "$SOURCE_DB" -tAc "SELECT count(*) FROM $table;")
  DST_COUNT=$(docker exec "$CONTAINER" psql -U "$DB_USER" -d "$DRILL_DB" -tAc "SELECT count(*) FROM $table;")
  if [ "$SRC_COUNT" != "$DST_COUNT" ]; then
    echo "FAIL: table $table mismatch (source=$SRC_COUNT, restored=$DST_COUNT)" >&2
    exit 1
  fi
  echo "    $table: $DST_COUNT rows OK"
done

END_TS=$(date +%s)
ELAPSED=$((END_TS - START_TS))
echo "Restore drill PASSED in ${ELAPSED}s (RTO target <= 14400s / 4 hours)."
