-- Redline Server Migration 0004: PR run ordering, scan identity, operational scan errors, idempotent Check Runs.

-- `run_id`/`run_attempt` belong to the stored result and detect replays. `newest_run_id` is the newest
-- run seen for the head, with or without a usable result, and orders heads against each other.
ALTER TABLE analyses
    ADD COLUMN run_id          BIGINT CHECK (run_id IS NULL OR run_id >= 1),
    ADD COLUMN run_attempt     BIGINT NOT NULL DEFAULT 1 CHECK (run_attempt >= 1),
    ADD COLUMN newest_run_id   BIGINT CHECK (newest_run_id IS NULL OR newest_run_id >= run_id),
    ADD COLUMN scanner_version TEXT,
    ADD COLUMN profile_sha256  TEXT,
    ADD COLUMN checkout_sha    TEXT,
    ADD COLUMN merge_base_sha  TEXT,
    ADD COLUMN identity_state  TEXT NOT NULL DEFAULT 'unreported'
        CHECK (identity_state IN ('matched', 'mismatched', 'unreported')),
    ADD COLUMN coverage_state  TEXT NOT NULL DEFAULT 'unknown'
        CHECK (coverage_state IN ('unknown', 'reported', 'not_reported', 'malformed', 'unmatched')),
    ADD COLUMN error_kind      TEXT
        CHECK (error_kind IS NULL
               OR error_kind IN ('scan_failed', 'artifact_missing', 'upload_failed', 'checkout_mismatch'));

-- 'error' rows record that a PR head produced no usable scan result. They never carry findings.
ALTER TABLE analyses DROP CONSTRAINT analyses_gate_state_check;
ALTER TABLE analyses ADD CONSTRAINT analyses_gate_state_check
    CHECK (gate_state IN ('passed', 'failed', 'partial', 'error'));
ALTER TABLE analyses ADD CONSTRAINT analyses_error_state_check
    CHECK ((gate_state = 'error') = (error_kind IS NOT NULL));

CREATE INDEX analyses_pr_run_order_idx
    ON analyses (project_id, branch, newest_run_id) WHERE newest_run_id IS NOT NULL;

-- `revision` increments on every requeue so a delivery that raced with triage cannot mark the
-- newer request as posted.
ALTER TABLE github_decorations
    ADD COLUMN revision BIGINT NOT NULL DEFAULT 0;
