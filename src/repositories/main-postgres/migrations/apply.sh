#!/bin/sh
# One-shot migration runner (research R4): applies each .sql file in order,
# once, tracked in _migrations; each file runs in a single transaction.
set -eu

# The compose one-shot mounts the files at /migrations; CI and local runs
# point MIGRATIONS_DIR at src/repositories/main-postgres/migrations.
MIGRATIONS_DIR=${MIGRATIONS_DIR:-/migrations}

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c \
  "CREATE TABLE IF NOT EXISTS _migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"

for file in "$MIGRATIONS_DIR"/*.sql; do
  name=$(basename "$file" .sql)
  applied=$(psql "$DATABASE_URL" -tAc "SELECT 1 FROM _migrations WHERE name = '$name'")
  if [ "$applied" = "1" ]; then
    echo "skip $name (applied)"
  else
    echo "apply $name"
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q --single-transaction \
      -f "$file" \
      -c "INSERT INTO _migrations(name) VALUES ('$name');"
  fi
done
echo "migrations up to date"
