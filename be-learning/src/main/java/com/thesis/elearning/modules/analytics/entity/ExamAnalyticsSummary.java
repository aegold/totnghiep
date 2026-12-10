package com.thesis.elearning.modules.analytics.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.ColumnDefault;

/**
 * Materialised derived analytics summary per exam (DDIA Ch. 12: Derived Data).
 *
 * <p>Updated incrementally by {@code AnalyticsProjectionConsumer} from {@code EXAM_SUBMITTED}
 * outbox events so dashboard reads can be served in O(1) without scanning all submission rows.
 */
@Entity
@Table(name = "exam_analytics_summary")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ExamAnalyticsSummary {

    @Id
    @Column(name = "exam_id")
    private Long examId;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @ColumnDefault("0")
    @Column(name = "submission_count", nullable = false)
    @Builder.Default
    private Integer submissionCount = 0;

    @ColumnDefault("0.00")
    @Column(name = "total_score_sum", nullable = false, precision = 12, scale = 2)
    @Builder.Default
    private BigDecimal totalScoreSum = BigDecimal.ZERO;

    @ColumnDefault("0.00")
    @Column(name = "max_score_sum", nullable = false, precision = 12, scale = 2)
    @Builder.Default
    private BigDecimal maxScoreSum = BigDecimal.ZERO;

    @ColumnDefault("0")
    @Column(name = "bucket_fail", nullable = false)
    @Builder.Default
    private Integer bucketFail = 0;

    @ColumnDefault("0")
    @Column(name = "bucket_average", nullable = false)
    @Builder.Default
    private Integer bucketAverage = 0;

    @ColumnDefault("0")
    @Column(name = "bucket_good", nullable = false)
    @Builder.Default
    private Integer bucketGood = 0;

    @ColumnDefault("0")
    @Column(name = "bucket_excellent", nullable = false)
    @Builder.Default
    private Integer bucketExcellent = 0;

    @ColumnDefault("CURRENT_TIMESTAMP")
    @Column(name = "updated_at", nullable = false, insertable = false, updatable = false)
    private LocalDateTime updatedAt;
}
