#!/bin/sh
# Prueba schema.sql, seed.sql y los permisos en un PostgreSQL desechable (imita auth y storage de Supabase).
set -eu
cd "$(dirname "$0")"
BIN=/Applications/Postgres.app/Contents/Versions/latest/bin
DIR=$(mktemp -d /tmp/letart-pg.XXXXXX)
export LC_ALL=C
"$BIN/initdb" -D "$DIR/data" -U postgres -E UTF8 >/dev/null
"$BIN/pg_ctl" -D "$DIR/data" -o "-k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null
trap '"$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null; echo "base temporal detenida: $DIR"' EXIT
sql() { "$BIN/psql" -h "$DIR" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
sql -f stubs.sql
sql -f schema.sql
sql -f migracion-02-proceso.sql
sql -f migracion-03-temas.sql
sql -f seed.sql
sql -f seed.sql
sql -f permisos.test.sql
echo "OK: esquema, seed y permisos"
