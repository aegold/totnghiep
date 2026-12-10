-- =====================================================================
-- V5 - DDIA Phase 3: Transactional Outbox & Derived Data Projections
--
-- 1. outbox_events
--    Written inside the same ACID transaction as exam submission so
--    domain events are never lost even when the message broker is down.
--
-- 2. processed_events
--    Per-consumer deduplication ledger guaranteeing idempotent
--    (effectively-once) event handling under at-least-once delivery.
--
-- 3. exam_analytics_summary
--    Materialised summary projection updated asynchronously by
--    AnalyticsProjectionConsumer for O(1) dashboard reads.
-- =====================================================================

CREATE TABLE IF NOT EXISTS outbox_events (
    event_id       BIGINT       NOT NULL AUTO_INCREMENT,
    aggregate_type VARCHAR(50)  NOT NULL,
    aggregate_id   BIGINT       NOT NULL,
    event_type     VARCHAR(80)  NOT NULL,
    payload        LONGTEXT     NOT NULL,
    status         VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
    retry_count    INT          NOT NULL DEFAULT 0,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at   DATETIME     NULL,

    PRIMARY KEY (event_id),
    KEY idx_outbox_status_created (status, created_at)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_unicode_ci
  COMMENT = 'Transactional outbox for reliable asynchronous domain event publishing';

CREATE TABLE IF NOT EXISTS processed_events (
    consumer_name VARCHAR(80) NOT NULL,
    event_id      BIGINT      NOT NULL,
    processed_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (consumer_name, event_id)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_unicode_ci
  COMMENT = 'Idempotent consumer ledger preventing duplicate projection updates';

CREATE TABLE IF NOT EXISTS exam_analytics_summary (
    exam_id          BIGINT        NOT NULL,
    course_id        BIGINT        NOT NULL,
    submission_count INT           NOT NULL DEFAULT 0,
    total_score_sum  DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    max_score_sum    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    bucket_fail      INT           NOT NULL DEFAULT 0,
    bucket_average   INT           NOT NULL DEFAULT 0,
    bucket_good      INT           NOT NULL DEFAULT 0,
    bucket_excellent INT           NOT NULL DEFAULT 0,
    updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (exam_id),
    KEY idx_eas_course (course_id)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_unicode_ci
  COMMENT = 'Derived materialised analytics summary per exam (DDIA Ch. 12)';
