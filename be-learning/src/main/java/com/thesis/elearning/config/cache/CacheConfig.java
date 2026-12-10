package com.thesis.elearning.config.cache;

import java.time.Duration;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.concurrent.ConcurrentMapCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.serializer.GenericJackson2JsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext;

/**
 * Dual-mode caching configuration (DDIA Phase 2).
 *
 * <ul>
 *   <li>When {@code app.cache.redis.enabled=true}, backs Spring Cache with Redis using per-cache
 *       TTLs (15m for exam papers and course outlines, 30m for the knowledge DAG, 60s for
 *       analytics dashboards).</li>
 *   <li>Otherwise, falls back to an in-process {@link ConcurrentMapCacheManager} so local runs
 *       without Redis and the H2 test profile still exercise the exact same cache annotations.</li>
 * </ul>
 */
@Configuration
@EnableCaching
public class CacheConfig {

    @Bean
    @ConditionalOnProperty(name = "app.cache.redis.enabled", havingValue = "true")
    public CacheManager redisCacheManager(final RedisConnectionFactory connectionFactory) {
        final RedisCacheConfiguration defaults =
                RedisCacheConfiguration.defaultCacheConfig()
                        .disableCachingNullValues()
                        .entryTtl(Duration.ofMinutes(10))
                        .serializeValuesWith(
                                RedisSerializationContext.SerializationPair.fromSerializer(
                                        new GenericJackson2JsonRedisSerializer()));

        final Map<String, RedisCacheConfiguration> perCache =
                Map.of(
                        CacheNames.EXAM_PAPER, defaults.entryTtl(Duration.ofMinutes(15)),
                        CacheNames.COURSE_OUTLINE, defaults.entryTtl(Duration.ofMinutes(15)),
                        CacheNames.KNOWLEDGE_GRAPH, defaults.entryTtl(Duration.ofMinutes(30)),
                        CacheNames.COURSE_ANALYTICS, defaults.entryTtl(Duration.ofSeconds(60)),
                        CacheNames.EXAM_ANALYTICS, defaults.entryTtl(Duration.ofSeconds(60)));

        return RedisCacheManager.builder(connectionFactory)
                .cacheDefaults(defaults)
                .withInitialCacheConfigurations(perCache)
                .build();
    }

    @Bean
    @ConditionalOnProperty(
            name = "app.cache.redis.enabled",
            havingValue = "false",
            matchIfMissing = true)
    public CacheManager fallbackCacheManager() {
        return new ConcurrentMapCacheManager(
                CacheNames.EXAM_PAPER,
                CacheNames.COURSE_OUTLINE,
                CacheNames.KNOWLEDGE_GRAPH,
                CacheNames.COURSE_ANALYTICS,
                CacheNames.EXAM_ANALYTICS);
    }
}
