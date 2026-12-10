package com.thesis.elearning.common.outbox;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.connection.stream.StreamRecords;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Polls {@code outbox_events} for {@code PENDING} records, publishes them to Redis Streams (when
 * Redis is enabled), and dispatches them to in-process {@link OutboxEventHandler} consumers.
 */
@Component
public class OutboxRelayScheduler {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelayScheduler.class);
    private static final String STREAM_KEY = "stream:exam-events";
    private static final int MAX_RETRIES = 5;

    private final OutboxEventRepository outboxEventRepository;
    private final List<OutboxEventHandler> handlers;
    private final ObjectProvider<StringRedisTemplate> redisTemplateProvider;
    private final boolean redisEnabled;
    private final boolean relayEnabled;

    public OutboxRelayScheduler(
            final OutboxEventRepository outboxEventRepository,
            final List<OutboxEventHandler> handlers,
            final ObjectProvider<StringRedisTemplate> redisTemplateProvider,
            @Value("${app.cache.redis.enabled:false}") final boolean redisEnabled,
            @Value("${app.outbox.relay-enabled:true}") final boolean relayEnabled) {
        this.outboxEventRepository = outboxEventRepository;
        this.handlers = handlers;
        this.redisTemplateProvider = redisTemplateProvider;
        this.redisEnabled = redisEnabled;
        this.relayEnabled = relayEnabled;
    }

    @Scheduled(fixedDelayString = "${app.outbox.poll-ms:2000}")
    @Transactional
    public void scheduledRelay() {
        if (!relayEnabled) {
            return;
        }
        relayPendingBatch();
    }

    /**
     * Relays up to 50 pending outbox events and returns the number successfully published.
     *
     * <p>Exposed directly so integration tests can invoke relay deterministically without sleeping.
     */
    @Transactional
    public int relayPendingBatch() {
        final List<OutboxEvent> pending =
                outboxEventRepository.findTop50WithLockByStatusOrderByCreatedAtAsc(
                        OutboxEvent.STATUS_PENDING);
        int published = 0;

        for (final OutboxEvent event : pending) {
            try {
                if (redisEnabled) {
                    publishToRedisStream(event);
                }
                for (final OutboxEventHandler handler : handlers) {
                    if (handler.supports(event.getEventType())) {
                        handler.handle(event);
                    }
                }
                event.setStatus(OutboxEvent.STATUS_PUBLISHED);
                event.setPublishedAt(LocalDateTime.now());
                outboxEventRepository.save(event);
                published++;
            } catch (final Exception ex) {
                final int retries = event.getRetryCount() + 1;
                event.setRetryCount(retries);
                if (retries >= MAX_RETRIES) {
                    event.setStatus(OutboxEvent.STATUS_FAILED);
                }
                outboxEventRepository.save(event);
                log.warn(
                        "Failed to relay outbox eventId={} (attempt {}/{}): {}",
                        event.getEventId(),
                        retries,
                        MAX_RETRIES,
                        ex.getMessage());
            }
        }
        return published;
    }

    private void publishToRedisStream(final OutboxEvent event) {
        final StringRedisTemplate redis = redisTemplateProvider.getIfAvailable();
        if (redis == null) {
            return;
        }
        final Map<String, String> fields =
                Map.of(
                        "eventId", String.valueOf(event.getEventId()),
                        "aggregateType", event.getAggregateType(),
                        "aggregateId", String.valueOf(event.getAggregateId()),
                        "eventType", event.getEventType(),
                        "payload", event.getPayload());
        redis.opsForStream().add(StreamRecords.string(fields).withStreamKey(STREAM_KEY));
    }
}
