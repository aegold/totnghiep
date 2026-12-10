-- =====================================================================
-- V4 - DDIA Phase 1: Reliability, Concurrency Control & Idempotency
--
-- 1. Optimistic locking (@Version) on courses, exams, questions
--    Prevents lost updates when two teachers/admins edit the same
--    resource concurrently.
--
-- 2. idempotency_records
--    Stores responses for critical write endpoints (startExam, submitExam)
--    keyed by (idempotency_key, user_id, endpoint) so network retries
--    return the exact original result without duplicating work.
--
-- 3. Hot composite indexes for exam concurrency & analytics queries.
-- =====================================================================

ALTER TABLE courses
    ADD COLUMN version BIGINT NOT NULL DEFAULT 0;

ALTER TABLE exams
    ADD COLUMN version BIGINT NOT NULL DEFAULT 0;

ALTER TABLE questions
    ADD COLUMN version BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS idempotency_records (
    record_id       BIGINT       NOT NULL AUTO_INCREMENT,
    idempotency_key VARCHAR(100) NOT NULL,
    user_id         BIGINT       NOT NULL,
    endpoint        VARCHAR(120) NOT NULL,
    http_status     INT          NOT NULL,
    response_body   LONGTEXT     NOT NULL,
    created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at      DATETIME     NOT NULL,

    PRIMARY KEY (record_id),
    UNIQUE KEY uk_idem_key_user_endpoint (idempotency_key, user_id, endpoint),
    KEY idx_idem_expires_at (expires_at)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_unicode_ci
  COMMENT = 'Idempotency store for safe client retries on critical write endpoints';

CREATE INDEX idx_es_exam_student_sub
    ON exam_submissions (exam_id, student_id, submitted_at);

CREATE INDEX idx_sa_version_correct
    ON submission_answers (version_id, is_correct);
