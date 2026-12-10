package com.thesis.elearning.common.outbox;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Writes domain events into {@code outbox_events} within the caller's ACID transaction (DDIA Ch.
 * 11: Transactional Outbox Pattern).
 */
@Service
@RequiredArgsConstructor
public class OutboxService {

    private final OutboxEventRepository outboxEventRepository;
    private final ObjectMapper objectMapper;

    @Transactional(propagation = Propagation.MANDATORY)
    public OutboxEvent enqueueExamSubmitted(final ExamSubmittedEvent event) {
        try {
            final String payload = objectMapper.writeValueAsString(event);
            return outboxEventRepository.save(
                    OutboxEvent.builder()
                            .aggregateType(ExamSubmittedEvent.AGGREGATE_TYPE)
                            .aggregateId(event.submissionId())
                            .eventType(ExamSubmittedEvent.EVENT_TYPE)
                            .payload(payload)
                            .status(OutboxEvent.STATUS_PENDING)
                            .retryCount(0)
                            .build());
        } catch (final JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize ExamSubmittedEvent", ex);
        }
    }
}
