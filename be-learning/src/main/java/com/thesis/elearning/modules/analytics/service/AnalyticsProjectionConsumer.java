package com.thesis.elearning.modules.analytics.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.common.outbox.ExamSubmittedEvent;
import com.thesis.elearning.common.outbox.OutboxEvent;
import com.thesis.elearning.common.outbox.OutboxEventHandler;
import com.thesis.elearning.common.outbox.ProcessedEvent;
import com.thesis.elearning.common.outbox.ProcessedEvent.ProcessedEventId;
import com.thesis.elearning.common.outbox.ProcessedEventRepository;
import com.thesis.elearning.config.cache.CacheNames;
import com.thesis.elearning.modules.analytics.entity.ExamAnalyticsSummary;
import com.thesis.elearning.modules.analytics.repository.ExamAnalyticsSummaryRepository;
import java.math.BigDecimal;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Idempotent derived-data projection consumer (DDIA Ch. 11 & Ch. 12).
 *
 * <p>Consumes {@code EXAM_SUBMITTED} events and maintains the materialised {@code
 * exam_analytics_summary} table incrementally. Deduplicates via {@code processed_events} so
 * at-least-once redelivery never double-counts a submission.
 */
@Service
@RequiredArgsConstructor
public class AnalyticsProjectionConsumer implements OutboxEventHandler {

    public static final String CONSUMER_NAME = "analytics-projection";

    private final ProcessedEventRepository processedEventRepository;
    private final ExamAnalyticsSummaryRepository summaryRepository;
    private final ObjectMapper objectMapper;
    private final CacheManager cacheManager;

    @Override
    public boolean supports(final String eventType) {
        return ExamSubmittedEvent.EVENT_TYPE.equals(eventType);
    }

    @Override
    @Transactional
    public void handle(final OutboxEvent outboxEvent) {
        final ProcessedEventId ledgerId =
                new ProcessedEventId(CONSUMER_NAME, outboxEvent.getEventId());
        if (processedEventRepository.existsById(ledgerId)) {
            // Already projected — idempotent no-op.
            return;
        }

        final ExamSubmittedEvent event;
        try {
            event = objectMapper.readValue(outboxEvent.getPayload(), ExamSubmittedEvent.class);
        } catch (final JsonProcessingException ex) {
            throw new IllegalStateException(
                    "Invalid ExamSubmittedEvent payload for eventId=" + outboxEvent.getEventId(),
                    ex);
        }

        final ExamAnalyticsSummary summary =
                summaryRepository
                        .findById(event.examId())
                        .orElseGet(
                                () ->
                                        ExamAnalyticsSummary.builder()
                                                .examId(event.examId())
                                                .courseId(event.courseId())
                                                .submissionCount(0)
                                                .totalScoreSum(BigDecimal.ZERO)
                                                .maxScoreSum(BigDecimal.ZERO)
                                                .bucketFail(0)
                                                .bucketAverage(0)
                                                .bucketGood(0)
                                                .bucketExcellent(0)
                                                .build());

        summary.setSubmissionCount(summary.getSubmissionCount() + 1);
        summary.setTotalScoreSum(summary.getTotalScoreSum().add(event.totalScore()));
        summary.setMaxScoreSum(summary.getMaxScoreSum().add(event.maxScore()));

        final int pct = event.percentage();
        if (pct < 40) {
            summary.setBucketFail(summary.getBucketFail() + 1);
        } else if (pct < 60) {
            summary.setBucketAverage(summary.getBucketAverage() + 1);
        } else if (pct < 80) {
            summary.setBucketGood(summary.getBucketGood() + 1);
        } else {
            summary.setBucketExcellent(summary.getBucketExcellent() + 1);
        }

        summaryRepository.save(summary);
        processedEventRepository.save(ProcessedEvent.builder().id(ledgerId).build());

        evictCache(CacheNames.EXAM_ANALYTICS);
        evictCache(CacheNames.COURSE_ANALYTICS);
    }

    private void evictCache(final String cacheName) {
        final Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }
}
