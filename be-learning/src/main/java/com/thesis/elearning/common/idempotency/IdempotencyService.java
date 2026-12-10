package com.thesis.elearning.common.idempotency;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Persists and replays responses keyed by {@code (X-Idempotency-Key, userId, endpoint)}.
 *
 * <p>Stores the response inside the same database transaction as the business mutation so a
 * rollback discards both and a commit guarantees that any client retry after a timeout receives
 * the exact original payload instead of re-executing or failing with a duplicate error.
 */
@Service
@RequiredArgsConstructor
public class IdempotencyService {

    private static final Logger log = LoggerFactory.getLogger(IdempotencyService.class);
    private static final Duration DEFAULT_TTL = Duration.ofHours(24);
    private static final int MAX_KEY_LENGTH = 100;

    private final IdempotencyRecordRepository repository;
    private final ObjectMapper objectMapper;

    public static String normalizeKey(final String rawKey) {
        if (rawKey == null || rawKey.isBlank()) {
            return null;
        }
        final String trimmed = rawKey.trim();
        return trimmed.length() <= MAX_KEY_LENGTH ? trimmed : trimmed.substring(0, MAX_KEY_LENGTH);
    }

    @Transactional(readOnly = true)
    public <T> Optional<CachedResult<T>> find(
            final String rawKey, final Long userId, final String endpoint, final Class<T> type) {
        final String key = normalizeKey(rawKey);
        if (key == null || userId == null) {
            return Optional.empty();
        }
        return repository
                .findByIdempotencyKeyAndUserIdAndEndpointAndExpiresAtAfter(
                        key, userId, endpoint, LocalDateTime.now())
                .flatMap(
                        rec -> {
                            try {
                                final T body = objectMapper.readValue(rec.getResponseBody(), type);
                                return Optional.of(new CachedResult<>(rec.getHttpStatus(), body));
                            } catch (final JsonProcessingException ex) {
                                log.warn(
                                        "Failed to deserialize idempotency payload for key={}: {}",
                                        key,
                                        ex.getMessage());
                                return Optional.empty();
                            }
                        });
    }

    @Transactional
    public void save(
            final String rawKey,
            final Long userId,
            final String endpoint,
            final int httpStatus,
            final Object payload) {
        final String key = normalizeKey(rawKey);
        if (key == null || userId == null || payload == null) {
            return;
        }
        try {
            final String json = objectMapper.writeValueAsString(payload);
            final LocalDateTime now = LocalDateTime.now();
            repository.save(
                    IdempotencyRecord.builder()
                            .idempotencyKey(key)
                            .userId(userId)
                            .endpoint(endpoint)
                            .httpStatus(httpStatus)
                            .responseBody(json)
                            .expiresAt(now.plus(DEFAULT_TTL))
                            .build());
        } catch (final DataIntegrityViolationException ex) {
            // Concurrent duplicate request with the same key already committed its record.
            log.debug("Idempotency record already exists for key={} endpoint={}", key, endpoint);
        } catch (final JsonProcessingException ex) {
            log.warn("Could not serialize idempotency payload for key={}: {}", key, ex.getMessage());
        }
    }

    public record CachedResult<T>(int httpStatus, T body) {}
}
