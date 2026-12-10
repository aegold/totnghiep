package com.thesis.elearning.config.ratelimit;

import java.time.Duration;

/** Abstraction for fixed/sliding-window request rate limiting. */
public interface RateLimiter {

    /**
     * Records a hit for {@code key} and checks whether it stays within {@code limit} over {@code
     * window}.
     */
    Decision allow(String key, int limit, Duration window);

    record Decision(boolean allowed, long remaining, long retryAfterSeconds) {}
}
