package com.thesis.elearning.common.outbox;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/** Immutable domain event written to {@code outbox_events} when an exam is submitted. */
public record ExamSubmittedEvent(
        Long submissionId,
        Long examId,
        Long courseId,
        Long studentId,
        BigDecimal totalScore,
        BigDecimal maxScore,
        int percentage,
        boolean late,
        LocalDateTime submittedAt) {

    public static final String AGGREGATE_TYPE = "EXAM_SUBMISSION";
    public static final String EVENT_TYPE = "EXAM_SUBMITTED";
}
