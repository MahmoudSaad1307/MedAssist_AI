#!/bin/sh
set -eu
# App tables remain in medassist; n8n execution/credential metadata uses its own database.
psql -v ON_ERROR_STOP=1 -v owner="$POSTGRES_USER" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -c 'CREATE DATABASE n8n OWNER :"owner";'
