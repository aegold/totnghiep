package com.thesis.elearning.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.thesis.elearning.config.cache.CacheNames;
import com.thesis.elearning.config.datasource.ReadWriteRoutingDataSource;
import com.thesis.elearning.config.ratelimit.InMemoryRateLimiter;
import com.thesis.elearning.modules.knowledge.dto.CreateNodeRequest;
import com.thesis.elearning.modules.knowledge.entity.Subject;
import com.thesis.elearning.modules.knowledge.repository.SubjectRepository;
import com.thesis.elearning.modules.knowledge.service.KnowledgeNodeService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:ddia_phase2;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
            "app.rate-limit.enabled=true",
            "app.rate-limit.login-per-minute=3"
        })
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class DdiaPhase2ScalingIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private CacheManager cacheManager;
    @Autowired private InMemoryRateLimiter rateLimiter;
    @Autowired private KnowledgeNodeService knowledgeNodeService;
    @Autowired private SubjectRepository subjectRepository;

    private Integer subjectId;

    @BeforeEach
    void setUp() {
        rateLimiter.reset();
        if (subjectId == null) {
            subjectId =
                    subjectRepository
                            .save(
                                    Subject.builder()
                                            .subjectCode("CACHE101")
                                            .subjectName("Caching & Replication")
                                            .build())
                            .getSubjectId();
        }
    }

    @Test
    @DisplayName("RateLimitFilter returns 429 Too Many Requests with Retry-After once limit is exceeded")
    void loginRateLimiterEnforcesWindow() throws Exception {
        final String body = "{\"username\":\"nobody\",\"password\":\"wrong\"}";

        // First 3 attempts are permitted through the filter (fail auth with 401)
        for (int i = 0; i < 3; i++) {
            mvc.perform(
                            post("/auth/login")
                                    .header("X-Forwarded-For", "10.20.30.40")
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(body))
                    .andExpect(status().isUnauthorized())
                    .andExpect(header().string("X-RateLimit-Limit", "3"));
        }

        // 4th attempt within the same minute is rejected with 429 + Retry-After
        mvc.perform(
                        post("/auth/login")
                                .header("X-Forwarded-For", "10.20.30.40")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.errorCode").value("RATE_LIMIT_EXCEEDED"));
    }

    @Test
    @DisplayName("KnowledgeNodeService populates and evicts Spring Cache on read/write")
    void knowledgeGraphCachePopulatesAndEvicts() {
        final Cache cache = cacheManager.getCache(CacheNames.KNOWLEDGE_GRAPH);
        assertThat(cache).isNotNull();
        cache.clear();

        knowledgeNodeService.findAll();
        assertThat(cache.get("nodes")).isNotNull();

        knowledgeNodeService.create(
                new CreateNodeRequest(subjectId, "Caching Strategies", "Read-through cache"));
        assertThat(cache.get("nodes")).isNull();
    }

    @Test
    @DisplayName("ReadWriteRoutingDataSource routes readOnly transactions to REPLICA and writes to PRIMARY")
    void readWriteRoutingSwitchesLookupKey() {
        final class ExposedRouting extends ReadWriteRoutingDataSource {
            Object currentKey() {
                return determineCurrentLookupKey();
            }
        }
        final ExposedRouting routing = new ExposedRouting();

        try {
            TransactionSynchronizationManager.setCurrentTransactionReadOnly(false);
            assertThat(routing.currentKey()).isEqualTo(ReadWriteRoutingDataSource.PRIMARY);

            TransactionSynchronizationManager.setCurrentTransactionReadOnly(true);
            assertThat(routing.currentKey()).isEqualTo(ReadWriteRoutingDataSource.REPLICA);
        } finally {
            TransactionSynchronizationManager.setCurrentTransactionReadOnly(false);
        }
    }
}
