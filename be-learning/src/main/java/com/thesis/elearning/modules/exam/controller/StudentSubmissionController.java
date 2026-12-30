package com.thesis.elearning.modules.exam.controller;

import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.common.exception.AppException;
import com.thesis.elearning.common.exception.ErrorCode;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Student-facing submission history and graded attempt review endpoints (UC15).
 *
 * <p>Scoped strictly to the authenticated student so one learner can never read
 * another learner's attempt (IDOR protection). Solution payloads are never
 * exposed here.
 */
@RestController
@RequestMapping("/student/submissions")
@PreAuthorize("hasRole('STUDENT')")
public class StudentSubmissionController {

    private final JdbcTemplate jdbc;

    public StudentSubmissionController(final JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping
    public ApiResponse<List<StudentSubmissionSummary>> listMySubmissions(
            final Authentication authentication) {
        final Long studentId = currentUserId(authentication);
        final String sql =
                "SELECT es.submission_id, e.exam_id, e.title AS exam_title, "
                        + "s.subject_code, s.subject_name, "
                        + "COALESCE(SUM(sa.earned_points), 0) AS earned_points, "
                        + "COALESCE(SUM(eq.points), 0) AS max_points, "
                        + "COUNT(DISTINCT eq.version_id) AS question_count, "
                        + "SUM(CASE WHEN sa.is_correct = 1 THEN 1 ELSE 0 END) AS correct_count, "
                        + "es.tab_switch_count, es.started_at, es.submitted_at "
                        + "FROM exam_submissions es "
                        + "JOIN exams e ON e.exam_id = es.exam_id "
                        + "JOIN courses c ON c.course_id = e.course_id "
                        + "JOIN subjects s ON s.subject_id = c.subject_id "
                        + "LEFT JOIN exam_questions eq ON eq.exam_id = e.exam_id "
                        + "LEFT JOIN submission_answers sa ON sa.submission_id = es.submission_id AND sa.version_id = eq.version_id "
                        + "WHERE es.student_id = ? AND es.submitted_at IS NOT NULL "
                        + "GROUP BY es.submission_id, e.exam_id, e.title, s.subject_code, s.subject_name, "
                        + "es.tab_switch_count, es.started_at, es.submitted_at "
                        + "ORDER BY es.submitted_at DESC LIMIT 50";

        final List<StudentSubmissionSummary> rows =
                jdbc.query(
                        sql,
                        (rs, i) -> {
                            final BigDecimal earned = rs.getBigDecimal("earned_points");
                            final BigDecimal max = rs.getBigDecimal("max_points");
                            final double pct =
                                    max != null && max.compareTo(BigDecimal.ZERO) > 0
                                            ? earned.multiply(BigDecimal.valueOf(100))
                                                    .divide(max, 1, RoundingMode.HALF_UP)
                                                    .doubleValue()
                                            : 0.0;
                            final Timestamp started = rs.getTimestamp("started_at");
                            final Timestamp submitted = rs.getTimestamp("submitted_at");
                            return new StudentSubmissionSummary(
                                    rs.getLong("submission_id"),
                                    rs.getLong("exam_id"),
                                    rs.getString("exam_title"),
                                    rs.getString("subject_code"),
                                    rs.getString("subject_name"),
                                    earned.doubleValue(),
                                    max.doubleValue(),
                                    pct,
                                    rs.getInt("correct_count"),
                                    rs.getInt("question_count"),
                                    rs.getInt("tab_switch_count"),
                                    started != null ? started.toInstant().toString() : null,
                                    submitted != null ? submitted.toInstant().toString() : null);
                        },
                        studentId);

        return ApiResponse.success(rows, "Lấy lịch sử làm bài thành công");
    }

    @GetMapping("/{submissionId}")
    public ApiResponse<StudentSubmissionDetail> getSubmissionDetail(
            @PathVariable final Long submissionId, final Authentication authentication) {
        final Long studentId = currentUserId(authentication);

        final List<StudentSubmissionHeader> headers =
                jdbc.query(
                        "SELECT es.submission_id, e.exam_id, e.title AS exam_title, "
                                + "s.subject_code, s.subject_name, es.tab_switch_count, es.started_at, es.submitted_at "
                                + "FROM exam_submissions es "
                                + "JOIN exams e ON e.exam_id = es.exam_id "
                                + "JOIN courses c ON c.course_id = e.course_id "
                                + "JOIN subjects s ON s.subject_id = c.subject_id "
                                + "WHERE es.submission_id = ? AND es.student_id = ? AND es.submitted_at IS NOT NULL",
                        (rs, i) -> {
                            final Timestamp started = rs.getTimestamp("started_at");
                            final Timestamp submitted = rs.getTimestamp("submitted_at");
                            return new StudentSubmissionHeader(
                                    rs.getLong("submission_id"),
                                    rs.getLong("exam_id"),
                                    rs.getString("exam_title"),
                                    rs.getString("subject_code"),
                                    rs.getString("subject_name"),
                                    rs.getInt("tab_switch_count"),
                                    started != null ? started.toInstant().toString() : null,
                                    submitted != null ? submitted.toInstant().toString() : null);
                        },
                        submissionId,
                        studentId);

        if (headers.isEmpty()) {
            throw new AppException(ErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy lượt làm bài này.");
        }
        final StudentSubmissionHeader header = headers.get(0);

        final List<StudentSubmissionItem> items =
                jdbc.query(
                        "SELECT eq.order_index, eq.version_id, q.question_type, eq.points AS max_points, "
                                + "COALESCE(sa.earned_points, 0) AS earned_points, "
                                + "COALESCE(sa.is_correct, 0) AS is_correct, "
                                + "JSON_UNQUOTE(JSON_EXTRACT(qv.content_payload, '$.prompt')) AS prompt, "
                                + "JSON_UNQUOTE(JSON_EXTRACT(qv.solution_payload, '$.explanation')) AS explanation, "
                                + "qv.solution_payload, "
                                + "sa.student_response "
                                + "FROM exam_questions eq "
                                + "JOIN question_versions qv ON qv.version_id = eq.version_id "
                                + "JOIN questions q ON q.question_id = qv.question_id "
                                + "LEFT JOIN submission_answers sa ON sa.submission_id = ? AND sa.version_id = eq.version_id "
                                + "WHERE eq.exam_id = ? "
                                + "ORDER BY eq.order_index, eq.version_id",
                        (rs, i) ->
                                new StudentSubmissionItem(
                                        rs.getInt("order_index"),
                                        rs.getLong("version_id"),
                                        rs.getString("question_type"),
                                        rs.getString("prompt"),
                                        rs.getString("student_response"),
                                        rs.getBigDecimal("earned_points").doubleValue(),
                                        rs.getBigDecimal("max_points").doubleValue(),
                                        rs.getBoolean("is_correct"),
                                        rs.getString("explanation"),
                                        rs.getString("solution_payload")),
                        submissionId,
                        header.examId());

        final double earnedTotal = items.stream().mapToDouble(StudentSubmissionItem::earnedPoints).sum();
        final double maxTotal = items.stream().mapToDouble(StudentSubmissionItem::maxPoints).sum();
        final double pct =
                maxTotal > 0 ? Math.round((earnedTotal * 1000.0) / maxTotal) / 10.0 : 0.0;
        final int correctCount = (int) items.stream().filter(StudentSubmissionItem::correct).count();

        return ApiResponse.success(
                new StudentSubmissionDetail(
                        header.submissionId(),
                        header.examId(),
                        header.examTitle(),
                        header.subjectCode(),
                        header.subjectName(),
                        earnedTotal,
                        maxTotal,
                        pct,
                        correctCount,
                        items.size(),
                        header.tabSwitchCount(),
                        header.startedAt(),
                        header.submittedAt(),
                        items),
                "Lấy chi tiết bài làm thành công");
    }

    private static Long currentUserId(final Authentication authentication) {
        if (authentication == null) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
        try {
            return Long.valueOf(authentication.getName());
        } catch (final NumberFormatException ex) {
            throw new AppException(ErrorCode.INVALID_TOKEN);
        }
    }

    private record StudentSubmissionHeader(
            Long submissionId,
            Long examId,
            String examTitle,
            String subjectCode,
            String subjectName,
            int tabSwitchCount,
            String startedAt,
            String submittedAt) {}

    public record StudentSubmissionSummary(
            Long submissionId,
            Long examId,
            String examTitle,
            String subjectCode,
            String subjectName,
            double earnedPoints,
            double maxPoints,
            double percentage,
            int correctCount,
            int questionCount,
            int tabSwitchCount,
            String startedAt,
            String submittedAt) {}

    public record StudentSubmissionItem(
            int orderIndex,
            Long versionId,
            String questionType,
            String prompt,
            String studentResponse,
            double earnedPoints,
            double maxPoints,
            boolean correct,
            String explanation,
            String solutionPayload) {}

    public record StudentSubmissionDetail(
            Long submissionId,
            Long examId,
            String examTitle,
            String subjectCode,
            String subjectName,
            double earnedPoints,
            double maxPoints,
            double percentage,
            int correctCount,
            int questionCount,
            int tabSwitchCount,
            String startedAt,
            String submittedAt,
            List<StudentSubmissionItem> items) {}
}
