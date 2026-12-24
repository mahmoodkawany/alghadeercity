#!/usr/bin/env bash
# يعيد إنشاء قاعدة محلية ويطبق كل الهجرات والبيانات التجريبية. الاستعمال: tests/local/reset.sh [db]
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${1:-alghadeer}"; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGPASSWORD="${PGPASSWORD:-postgres}"
q() { psql -v ON_ERROR_STOP=1 -q "$@"; }
q -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
q -d "$DB" -f tests/local/bootstrap.sql
for f in supabase/migrations/*.sql; do echo "→ $(basename "$f")"; q -d "$DB" -1 -f "$f"; done
if [ "${SEED:-1}" = 1 ]; then echo "→ seed"; q -d "$DB" -1 -f supabase/seed.sql; echo "→ seed_services"; PGOPTIONS="-c app.demo_password=Demo-12345!" q -d "$DB" -1 -f supabase/seed_services.sql; echo "→ seed_security"; q -d "$DB" -1 -f supabase/seed_security.sql; fi
