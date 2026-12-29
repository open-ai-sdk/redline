#!/bin/sh
# Creates or updates the unprivileged runtime role `redline_app`. Idempotent; runs before every
# migration as the bootstrap/schema-owner role, so password rotation only needs a new secret file.
#
# Connection: standard PG* variables. Passwords: PGPASSWORD_FILE (owner), APP_PASSWORD_FILE (runtime).
set -eu

if [ -n "${PGPASSWORD_FILE:-}" ]; then
    PGPASSWORD=$(cat "$PGPASSWORD_FILE")
    export PGPASSWORD
fi
[ -s "${APP_PASSWORD_FILE:?APP_PASSWORD_FILE is required}" ] || {
    echo "apply-roles: $APP_PASSWORD_FILE is empty or unreadable" >&2
    exit 1
}
export APP_PASSWORD_FILE

psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 <<'SQL'
\set app_password `cat "$APP_PASSWORD_FILE"`
-- Keeps the password statement out of the server log if statement logging is enabled.
SET log_statement = 'none';
SET log_min_error_statement = 'panic';

SELECT 'CREATE ROLE redline_app' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'redline_app')
\gexec
ALTER ROLE redline_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'app_password';

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO redline_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO redline_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO redline_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO redline_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO redline_app;

-- The migration ledger is read-only at runtime. It is created here so the restriction also holds on
-- the first start; `redline-server migrate` uses the same definition.
CREATE TABLE IF NOT EXISTS schema_migrations (
    version      TEXT PRIMARY KEY,
    checksum_hex TEXT NOT NULL,
    applied_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM redline_app;
SQL
echo "apply-roles: redline_app is current"
