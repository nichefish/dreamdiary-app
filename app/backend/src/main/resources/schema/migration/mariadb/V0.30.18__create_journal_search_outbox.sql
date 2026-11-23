-- Journal search projection requests. Apply manually after review.
-- Version rows remain after acknowledgement; they contain no journal text or user identifiers.
CREATE TABLE journal_search_outbox (
    journal_entry_id INT NOT NULL PRIMARY KEY COMMENT 'Source Primary entry ID; retained after source deletion',
    requested_version BIGINT NOT NULL DEFAULT 1 COMMENT 'Monotonically increasing projection version',
    indexed_version BIGINT NOT NULL DEFAULT 0 COMMENT 'Last search-visible acknowledged version',
    job_status VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING or SYNCED',
    attempt_count INT NOT NULL DEFAULT 0 COMMENT 'Failures since the latest source change',
    available_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT 'Next eligible attempt',
    last_error_code VARCHAR(40) NULL COMMENT 'Fixed code without external error text',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX idx_journal_search_outbox_pending (job_status, available_at, journal_entry_id),
    CONSTRAINT ck_journal_search_outbox_versions CHECK (
        requested_version > 0 AND indexed_version >= 0 AND indexed_version <= requested_version
    ),
    CONSTRAINT ck_journal_search_outbox_status CHECK (
        (job_status = 'PENDING' AND requested_version > indexed_version)
        OR (job_status = 'SYNCED' AND requested_version = indexed_version)
    ),
    CONSTRAINT ck_journal_search_outbox_attempts CHECK (attempt_count >= 0)
) COMMENT = 'Durable journal search projection requests and acknowledged versions';
