-- Redline Server Migration 0002: Rule Profiles, Custom TOML Rules, Quality Gates, API Tokens, Issue Audit Events.

CREATE TABLE IF NOT EXISTS rule_profiles (
    id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id           BIGINT NOT NULL UNIQUE REFERENCES projects (id) ON DELETE CASCADE,
    name                 TEXT NOT NULL DEFAULT 'default',
    disabled_rules_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS custom_rules (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id   BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    rule_id      TEXT NOT NULL,
    lang         TEXT NOT NULL,
    severity     TEXT NOT NULL,
    category     TEXT NOT NULL,
    title        TEXT NOT NULL,
    toml_source  TEXT NOT NULL,
    enabled      BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, rule_id)
);

CREATE TABLE IF NOT EXISTS quality_gates (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id          BIGINT NOT NULL UNIQUE REFERENCES projects (id) ON DELETE CASCADE,
    name                TEXT NOT NULL DEFAULT 'Redline Way',
    conditions_json     JSONB NOT NULL,
    fail_on_incomplete  BOOLEAN NOT NULL DEFAULT false,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_tokens (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name            TEXT NOT NULL,
    token_type      TEXT NOT NULL CHECK (token_type IN ('project_analysis', 'user', 'global_analysis')),
    project_key     TEXT,
    owner_username  TEXT NOT NULL,
    token_prefix    TEXT NOT NULL,
    token_sha256    TEXT NOT NULL UNIQUE CHECK (length(token_sha256) = 64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_epoch   BIGINT,
    last_used_at    TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,
    revoked_by      TEXT
);

CREATE INDEX IF NOT EXISTS api_tokens_project_idx
    ON api_tokens (project_key);

CREATE TABLE IF NOT EXISTS issue_events (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    issue_id    BIGINT NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    actor       TEXT NOT NULL,
    field       TEXT NOT NULL CHECK (field IN ('status', 'assignee')),
    old_value   TEXT,
    new_value   TEXT,
    reason      TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS issue_events_by_issue_idx
    ON issue_events (issue_id, id);
