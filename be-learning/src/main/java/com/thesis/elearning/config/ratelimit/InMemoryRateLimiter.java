package com.thesis.elearning.config.ratelimit;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * In-memory sliding-window log rate limiter used when Redis is disabled (dev/test).
 */
@Component
@ConditionalOnProperty(
        name = "app.cache.redis.enabled",
        havingValue = "false",
        matchIfMissing = true)
public class InMemoryRateLimiter implements RateLimiter {

    private final ConcurrentHashMap<String, Deque<Long>> buckets = new ConcurrentHashMap<>();

    @Override
    public Decision allow(final String key, final int limit, final Duration window) {
        final long nowMs = System.currentTimeMillis();
        final long windowMs = window.toMillis();
        final Deque<Long> deque = buckets.computeIfAbsent(key, k -> new ArrayDeque<>());

        synchronized (deque) {
            final long cutoff = nowMs - windowMs;
            while (!deque.isEmpty() && deque.peekFirst() <= cutoff) {
                deque.pollFirst();
            }
            if (deque.size() >= limit) {
                final long oldest = deque.peekFirst();
                final long retrySec = Math.max(1L, ((oldest + windowMs) - nowMs + 999L) / 1000L);
                return new Decision(false, 0L, retrySec);
            }
            deque.addLast(nowMs);
            return new Decision(true, Math.max(0L, limit - deque.size()), 0L);
        }
    }

    /** Exposed for deterministic test cleanup. */
    public void reset() {
        buckets.clear();
    }
}
