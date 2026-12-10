package com.thesis.elearning.config.ratelimit;

import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Distributed Redis-backed rate limiter used across horizontally scaled API replicas.
 */
@Component
@ConditionalOnProperty(name = "app.cache.redis.enabled", havingValue = "true")
public class RedisRateLimiter implements RateLimiter {

    private final StringRedisTemplate redisTemplate;

    public RedisRateLimiter(final StringRedisTemplate redisTemplate) {
        this.redisTemplate = redisTemplate;
    }

    @Override
    public Decision allow(final String key, final int limit, final Duration window) {
        final String redisKey = "rl:" + key;
        final Long count = redisTemplate.opsForValue().increment(redisKey);
        if (count == null) {
            return new Decision(true, limit, 0L);
        }
        if (count == 1L) {
            redisTemplate.expire(redisKey, window);
        }
        if (count > limit) {
            final Long ttl = redisTemplate.getExpire(redisKey);
            final long retryAfter = (ttl != null && ttl > 0) ? ttl : window.toSeconds();
            return new Decision(false, 0L, retryAfter);
        }
        return new Decision(true, Math.max(0L, limit - count), 0L);
    }
}
