-- Redline Server Migration 0001: Core Projects, Branches, Analyses, Issues, Taint Steps, Metrics, Dependencies.
-- Executed inside a transaction under pg_advisory_lock with SHA-256 checksum verification.

CREATE TABLE IF NOT EXISTS projects (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    key          TEXT NOT NULL UNIQUE CHECK (key ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
    name         TEXT NOT NULL,
    main_branch  TEXT NOT NULL DEFAULT 'main',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS branches (
    id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id           BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    name                 TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
    is_pull_request      BOOLEAN NOT NULL DEFAULT false,
    pull_request_number  BIGINT,
    pull_request_base    TEXT,
    latest_analysis_id   BIGINT,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, name)
);

CREATE TABLE IF NOT EXISTS analyses (
    id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id             BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    branch                 TEXT NOT NULL CHECK (length(branch) BETWEEN 1 AND 255),
    commit_sha             TEXT NOT NULL CHECK (commit_sha ~ '^[0-9a-f]{7,64}$'),
    version                TEXT,
    pull_request           BIGINT CHECK (pull_request IS NULL OR pull_request >= 1),
    pull_request_base      TEXT,
    head_sha               TEXT CHECK (head_sha IS NULL OR head_sha ~ '^[0-9a-f]{40,64}$'),
    repository             TEXT,
    dependencies_recorded  BOOLEAN NOT NULL DEFAULT true,
    files_scanned          BIGINT NOT NULL DEFAULT 0,
    incomplete_files       BIGINT NOT NULL DEFAULT 0,
    skipped_files          BIGINT NOT NULL DEFAULT 0,
    worker_crashes         BIGINT NOT NULL DEFAULT 0,
    gate_state             TEXT NOT NULL CHECK (gate_state IN ('passed', 'failed', 'partial')),
    gate_json              JSONB NOT NULL,
    warnings_json          JSONB NOT NULL DEFAULT '[]'::jsonb,
    token_id               BIGINT,
    received_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    received_epoch         BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM now())::bigint),
    UNIQUE (project_id, branch, commit_sha)
);

CREATE INDEX IF NOT EXISTS analyses_by_project_branch_idx
    ON analyses (project_id, branch, id DESC);
CREATE INDEX IF NOT EXISTS analyses_pr_retention_idx
    ON analyses (received_epoch) WHERE pull_request IS NOT NULL;

CREATE TABLE IF NOT EXISTS issues (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id         BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    branch             TEXT NOT NULL,
    fingerprint        TEXT NOT NULL CHECK (length(fingerprint) = 64),
    rule_id            TEXT NOT NULL,
    severity           TEXT NOT NULL CHECK (severity IN ('blocker', 'critical', 'major', 'minor', 'info')),
    category           TEXT NOT NULL CHECK (category IN ('bug', 'vulnerability', 'code_smell')),
    status             TEXT NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open', 'confirmed', 'accepted', 'false_positive', 'fixed')),
    reason             TEXT,
    assignee           TEXT,
    message            TEXT NOT NULL,
    path               TEXT NOT NULL,
    line               INTEGER NOT NULL CHECK (line >= 1),
    col                INTEGER NOT NULL CHECK (col >= 1),
    end_line           INTEGER NOT NULL CHECK (end_line >= line),
    end_col            INTEGER NOT NULL CHECK (end_col >= 1),
    effort_minutes     INTEGER NOT NULL CHECK (effort_minutes >= 0),
    is_new             BOOLEAN NOT NULL DEFAULT true,
    snippet            JSONB NOT NULL,
    first_analysis_id  BIGINT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
    last_analysis_id   BIGINT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
    fixed_analysis_id  BIGINT REFERENCES analyses (id) ON DELETE SET NULL,
    UNIQUE (project_id, branch, fingerprint)
);

CREATE INDEX IF NOT EXISTS issues_by_project_branch_idx
    ON issues (project_id, branch, status);

CREATE TABLE IF NOT EXISTS taint_steps (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    issue_id    BIGINT NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    step_order  INTEGER NOT NULL,
    file_path   TEXT NOT NULL,
    line        INTEGER NOT NULL CHECK (line >= 1),
    col         INTEGER NOT NULL CHECK (col >= 1),
    end_line    INTEGER NOT NULL CHECK (end_line >= line),
    end_col     INTEGER NOT NULL CHECK (end_col >= 1),
    kind        TEXT NOT NULL,
    message     TEXT NOT NULL,
    snippet     JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS taint_steps_by_issue_idx
    ON taint_steps (issue_id, step_order);

CREATE TABLE IF NOT EXISTS metrics (
    analysis_id       BIGINT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
    metric_key        TEXT NOT NULL,
    value_scaled_100  BIGINT NOT NULL,
    PRIMARY KEY (analysis_id, metric_key)
);

CREATE TABLE IF NOT EXISTS dependencies (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_id        BIGINT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
    project_id         BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    ecosystem          TEXT NOT NULL,
    name               TEXT NOT NULL,
    version            TEXT NOT NULL,
    purl               TEXT NOT NULL,
    direct             BOOLEAN NOT NULL DEFAULT false,
    license            TEXT NOT NULL DEFAULT '',
    lockfile_path      TEXT NOT NULL,
    advisory_status    TEXT NOT NULL DEFAULT 'clean'
                       CHECK (advisory_status IN ('clean', 'vulnerable', 'unchecked')),
    max_severity       TEXT,
    advisory_ids_json  JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS dependencies_by_analysis_idx
    ON dependencies (analysis_id);
