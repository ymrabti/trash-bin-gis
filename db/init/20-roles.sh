#!/bin/bash
# Runs once, after the postgis image's own init. One database role per authorization tier:
# GeoServer connects with a different role per workspace, so PostgreSQL itself enforces
# "read only" / "read + create" / "read + create + update + delete".
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v ro_pw="$GS_RO_PASSWORD" -v contrib_pw="$GS_CONTRIB_PASSWORD" \
  -v editor_pw="$GS_EDITOR_PASSWORD" -v webapp_pw="$WEBAPP_DB_PASSWORD" <<'SQL'
CREATE ROLE gs_ro      LOGIN PASSWORD :'ro_pw';
CREATE ROLE gs_contrib LOGIN PASSWORD :'contrib_pw';
CREATE ROLE gs_editor  LOGIN PASSWORD :'editor_pw';
CREATE ROLE webapp     LOGIN PASSWORD :'webapp_pw';
SQL
