#!/usr/bin/env bash
# Usage: supabase/run_tests.sh  (needs a local Postgres 15+; uses a throwaway database)
set -euo pipefail
cd "$(dirname "$0")"
DB=smartpos_test
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
as_pg "psql -q -c 'drop database if exists $DB' -c 'create database $DB'"
for f in tests/00_supabase_shim.sql migrations/*.sql tests/[1-9]*.sql; do
  echo "→ $f"; as_pg "cd $(pwd) && $PSQL -d $DB -f $f"
done
echo "ALL SQL TESTS PASSED"
