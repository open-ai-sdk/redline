-- Redline Server Migration 0003: Local Auth/RBAC/Sessions/Throttle, Dependency Reviews, OSV Advisories, GitHub App Decorations.

CREATE TABLE IF NOT EXISTS users (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username       TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{2,64}$'),
    display_name   TEXT NOT NULL,
    role           TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    password_hash  TEXT,
    disabled       BOOLEAN NOT NULL DEFAULT false,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sessions (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_sha256  TEXT NOT NULL UNIQUE CHECK (length(session_sha256) = 64),
    user_id         BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    csrf_token      TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_epoch   BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_expires_epoch_idx
    ON sessions (expires_epoch);

CREATE TABLE IF NOT EXISTS sign_in_throttle (
    username             TEXT PRIMARY KEY,
    failures             INTEGER NOT NULL DEFAULT 0,
    window_start_epoch   BIGINT NOT NULL DEFAULT 0,
    blocked_until_epoch  BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS dependency_reviews (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id   BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    purl         TEXT NOT NULL,
    advisory_id  TEXT NOT NULL DEFAULT '*',
    status       TEXT NOT NULL CHECK (status IN ('open', 'accepted', 'false_positive')),
    reason       TEXT,
    actor        TEXT NOT NULL,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, purl, advisory_id)
);

CREATE TABLE IF NOT EXISTS advisories (
    id                  TEXT PRIMARY KEY,
    ecosystem           TEXT NOT NULL,
    package_name        TEXT NOT NULL,
    severity            TEXT NOT NULL CHECK (severity IN ('blocker', 'critical', 'major', 'minor', 'info')),
    summary             TEXT NOT NULL,
    introduced_version  TEXT NOT NULL DEFAULT '',
    fixed_version       TEXT NOT NULL DEFAULT '',
    raw_json            JSONB NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS advisories_by_ecosystem_pkg_idx
    ON advisories (ecosystem, package_name);

CREATE TABLE IF NOT EXISTS advisory_sync (
    ecosystem       TEXT PRIMARY KEY,
    source_url      TEXT NOT NULL,
    advisory_count  BIGINT NOT NULL DEFAULT 0,
    synced_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error      TEXT
);

CREATE TABLE IF NOT EXISTS github_repo_bindings (
    project_id       BIGINT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
    repository       TEXT NOT NULL CHECK (repository ~ '^[a-z0-9._-]{1,100}/[a-z0-9._-]{1,100}$'),
    installation_id  BIGINT,
    updated_by       TEXT NOT NULL,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS github_decorations (
    analysis_id   BIGINT PRIMARY KEY REFERENCES analyses (id) ON DELETE CASCADE,
    project_id    BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    pull_request  BIGINT NOT NULL,
    repository    TEXT NOT NULL,
    head_sha      TEXT NOT NULL,
    state         TEXT NOT NULL
                  CHECK (state IN ('pending', 'posted', 'failed', 'not_posted', 'superseded')),
    attempts      INTEGER NOT NULL DEFAULT 0,
    next_at_epoch BIGINT NOT NULL DEFAULT 0,
    last_error    TEXT,
    check_run_id  BIGINT,
    comment_id    BIGINT,
    queued_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    posted_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS github_decorations_due_idx
    ON github_decorations (next_at_epoch) WHERE state = 'pending';
