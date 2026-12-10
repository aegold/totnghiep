package com.thesis.elearning.common.idempotency;

import java.time.LocalDateTime;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface IdempotencyRecordRepository extends JpaRepository<IdempotencyRecord, Long> {

    Optional<IdempotencyRecord> findByIdempotencyKeyAndUserIdAndEndpointAndExpiresAtAfter(
            String idempotencyKey, Long userId, String endpoint, LocalDateTime now);
}
