#!/usr/bin/env bash
# نسخة احتياطية -> استعادة في قاعدة جديدة -> مقارنة عدد الصفوف والأرصدة وسياسات RLS
set -euo pipefail
export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGPASSWORD="${PGPASSWORD:-postgres}"
SRC="${1:-alghadeer}" DST="${1:-alghadeer}_restore" F=$(mktemp)
pg_dump -Fc -d "$SRC" -f "$F"; psql -qd postgres -c "drop database if exists $DST" -c "create database $DST"; pg_restore -d "$DST" --exit-on-error "$F"
Q="select string_agg(t||':'||n, ',' order by t) from (select relname t, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from public.%I', relname), false, true, '')))[1]::text n from pg_class where relnamespace='public'::regnamespace and relkind='r') x"
M="select (select sum(amount) from payment_allocations)||'|'||(select count(*) from pg_policies)||'|'||(select count(*) from pg_class where relrowsecurity)||'|'||(select sum(extensions.st_area(geom)) from property_geometries)"
for q in "$Q" "$M"; do a=$(psql -Atd "$SRC" -c "$q"); b=$(psql -Atd "$DST" -c "$q"); [ "$a" = "$b" ] || { echo "اختلاف بعد الاستعادة"; exit 1; }; done
echo "تطابقت الاستعادة: $a"; psql -qd postgres -c "drop database $DST"; rm "$F"
