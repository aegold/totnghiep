package com.thesis.elearning.modules.teacher.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
 * Lightweight read-only teacher overview endpoints for student rosters and
 * recent submissions across the signed-in teacher's courses.
 */
@RestController
@RequestMapping("/teacher")
@PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
public class TeacherOverviewController {

    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;

    public TeacherOverviewController(final JdbcTemplate jdbc, final ObjectMapper objectMapper) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
    }

    @GetMapping("/students")
    public ApiResponse<List<TeacherStudentRow>> listStudents(final Authentication authentication) {
        final Long teacherId = currentUserId(authentication);
        final boolean isAdmin =
                authentication.getAuthorities().stream()
                        .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));

        final String sql =
                "SELECT u.user_id, u.username, u.full_name, u.email, "
                        + "COUNT(DISTINCT es.submission_id) AS submission_count, "
                        + "COALESCE(SUM(sa.earned_points), 0) AS total_earned, "
                        + "COALESCE(SUM(eq.points), 0) AS total_max "
                        + "FROM exam_submissions es "
                        + "JOIN exams e ON e.exam_id = es.exam_id "
                        + "JOIN courses c ON c.course_id = e.course_id "
                        + "JOIN users u ON u.user_id = es.student_id "
                        + "LEFT JOIN exam_questions eq ON eq.exam_id = e.exam_id "
                        + "LEFT JOIN submission_answers sa ON sa.submission_id = es.submission_id AND sa.version_id = eq.version_id "
                        + "WHERE es.submitted_at IS NOT NULL AND c.is_deleted = 0 AND u.is_deleted = 0 "
                        + (isAdmin ? "" : "AND c.teacher_id = ? ")
                        + "GROUP BY u.user_id, u.username, u.full_name, u.email "
                        + "ORDER BY u.full_name";

        final List<TeacherStudentRow> rows =
                isAdmin
                        ? jdbc.query(sql, (rs, i) -> mapStudent(rs))
                        : jdbc.query(sql, (rs, i) -> mapStudent(rs), teacherId);

        return ApiResponse.success(rows, "Lấy danh sách học sinh thành công");
    }

    @GetMapping("/grading")
    public ApiResponse<List<TeacherSubmissionRow>> listSubmissions(
            final Authentication authentication) {
        final Long teacherId = currentUserId(authentication);
        final boolean isAdmin =
                authentication.getAuthorities().stream()
                        .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));

        final String sql =
                "SELECT es.submission_id, e.exam_id, e.title AS exam_title, "
                        + "s.subject_code, u.full_name, u.email, "
                        + "COALESCE(SUM(sa.earned_points), 0) AS earned_points, "
                        + "COALESCE(SUM(eq.points), 0) AS max_points, "
                        + "es.tab_switch_count, es.submitted_at "
                        + "FROM exam_submissions es "
                        + "JOIN exams e ON e.exam_id = es.exam_id "
                        + "JOIN courses c ON c.course_id = e.course_id "
                        + "JOIN subjects s ON s.subject_id = c.subject_id "
                        + "JOIN users u ON u.user_id = es.student_id "
                        + "LEFT JOIN exam_questions eq ON eq.exam_id = e.exam_id "
                        + "LEFT JOIN submission_answers sa ON sa.submission_id = es.submission_id AND sa.version_id = eq.version_id "
                        + "WHERE es.submitted_at IS NOT NULL AND c.is_deleted = 0 AND u.is_deleted = 0 "
                        + (isAdmin ? "" : "AND c.teacher_id = ? ")
                        + "GROUP BY es.submission_id, e.exam_id, e.title, s.subject_code, u.full_name, u.email, es.tab_switch_count, es.submitted_at "
                        + "ORDER BY es.submitted_at DESC LIMIT 60";

        final List<TeacherSubmissionRow> rows =
                isAdmin
                        ? jdbc.query(sql, (rs, i) -> mapSubmission(rs))
                        : jdbc.query(sql, (rs, i) -> mapSubmission(rs), teacherId);

        return ApiResponse.success(rows, "Lấy danh sách bài nộp thành công");
    }

    @GetMapping("/grading/{submissionId}")
    public ApiResponse<TeacherSubmissionDetail> getSubmissionDetail(
            @PathVariable final Long submissionId, final Authentication authentication) {
        final Long teacherId = currentUserId(authentication);
        final boolean isAdmin =
                authentication.getAuthorities().stream()
                        .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));

        final String headerSql =
                "SELECT es.submission_id, e.exam_id, e.title AS exam_title, s.subject_code, "
                        + "u.full_name, u.email, es.tab_switch_count, es.submitted_at "
                        + "FROM exam_submissions es "
                        + "JOIN exams e ON e.exam_id = es.exam_id "
                        + "JOIN courses c ON c.course_id = e.course_id "
                        + "JOIN subjects s ON s.subject_id = c.subject_id "
                        + "JOIN users u ON u.user_id = es.student_id "
                        + "WHERE es.submission_id = ? "
                        + (isAdmin ? "" : "AND c.teacher_id = ? ");

        final List<TeacherSubmissionDetailHeader> headers =
                isAdmin
                        ? jdbc.query(headerSql, (rs, i) -> mapHeader(rs), submissionId)
                        : jdbc.query(headerSql, (rs, i) -> mapHeader(rs), submissionId, teacherId);

        if (headers.isEmpty()) {
            throw new AppException(ErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy bài nộp.");
        }
        final TeacherSubmissionDetailHeader h = headers.get(0);

        final String ansSql =
                "SELECT eq.order_index, eq.version_id, q.question_type, qv.content_payload, qv.solution_payload, "
                        + "sa.student_response, COALESCE(sa.earned_points, 0) AS earned_points, "
                        + "eq.points AS max_points, COALESCE(sa.is_correct, 0) AS is_correct "
                        + "FROM exam_questions eq "
                        + "JOIN question_versions qv ON qv.version_id = eq.version_id "
                        + "JOIN questions q ON q.question_id = qv.question_id "
                        + "LEFT JOIN submission_answers sa ON sa.submission_id = ? AND sa.version_id = eq.version_id "
                        + "WHERE eq.exam_id = ? "
                        + "ORDER BY eq.order_index ASC";

        final List<TeacherSubmissionAnswerItem> answers =
                jdbc.query(
                        ansSql,
                        (rs, i) ->
                                new TeacherSubmissionAnswerItem(
                                        rs.getInt("order_index"),
                                        rs.getLong("version_id"),
                                        rs.getString("question_type"),
                                        parseJson(rs.getString("content_payload")),
                                        parseJson(rs.getString("solution_payload")),
                                        parseJson(rs.getString("student_response")),
                                        rs.getDouble("earned_points"),
                                        rs.getDouble("max_points"),
                                        rs.getBoolean("is_correct")),
                        submissionId,
                        h.examId());

        final double totalEarned =
                answers.stream().mapToDouble(TeacherSubmissionAnswerItem::earnedPoints).sum();
        final double totalMax =
                answers.stream().mapToDouble(TeacherSubmissionAnswerItem::maxPoints).sum();
        final double pct = totalMax > 0 ? Math.round((totalEarned * 1000.0) / totalMax) / 10.0 : 0.0;

        return ApiResponse.success(
                new TeacherSubmissionDetail(
                        h.submissionId(),
                        h.examId(),
                        h.examTitle(),
                        h.subjectCode(),
                        h.studentName(),
                        h.studentEmail(),
                        totalEarned,
                        totalMax,
                        pct,
                        h.tabSwitchCount(),
                        h.submittedAt(),
                        answers),
                "Lấy chi tiết bài làm thành công");
    }

    @GetMapping("/questions")
    public ApiResponse<List<TeacherQuestionSummaryRow>> listQuestions(
            final Authentication authentication) {
        final Long teacherId = currentUserId(authentication);
        final boolean isAdmin =
                authentication.getAuthorities().stream()
                        .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));

        final String sql =
                "SELECT q.question_id, qv.version_id, q.node_id, kn.node_name, s.subject_code, "
                        + "q.difficulty_id, q.question_type, qv.content_payload, q.created_at "
                        + "FROM questions q "
                        + "JOIN question_versions qv ON qv.question_id = q.question_id AND qv.is_active = 1 "
                        + "LEFT JOIN knowledge_nodes kn ON kn.node_id = q.node_id "
                        + "LEFT JOIN subjects s ON s.subject_id = kn.subject_id "
                        + "WHERE q.is_deleted = 0 "
                        + (isAdmin ? "" : "AND q.author_id = ? ")
                        + "ORDER BY q.question_id DESC LIMIT 100";

        final List<TeacherQuestionSummaryRow> rows =
                isAdmin
                        ? jdbc.query(sql, (rs, i) -> mapQuestionSummary(rs))
                        : jdbc.query(sql, (rs, i) -> mapQuestionSummary(rs), teacherId);

        return ApiResponse.success(rows, "Lấy ngân hàng câu hỏi thành công");
    }

    private static TeacherStudentRow mapStudent(final java.sql.ResultSet rs)
            throws java.sql.SQLException {
        final BigDecimal earned = rs.getBigDecimal("total_earned");
        final BigDecimal max = rs.getBigDecimal("total_max");
        final double pct =
                max != null && max.compareTo(BigDecimal.ZERO) > 0
                        ? earned.multiply(BigDecimal.valueOf(100))
                                .divide(max, 1, RoundingMode.HALF_UP)
                                .doubleValue()
                        : 0.0;
        return new TeacherStudentRow(
                rs.getLong("user_id"),
                rs.getString("username"),
                rs.getString("full_name"),
                rs.getString("email"),
                rs.getInt("submission_count"),
                pct);
    }

    private static TeacherSubmissionRow mapSubmission(final java.sql.ResultSet rs)
            throws java.sql.SQLException {
        final BigDecimal earned = rs.getBigDecimal("earned_points");
        final BigDecimal max = rs.getBigDecimal("max_points");
        final double pct =
                max != null && max.compareTo(BigDecimal.ZERO) > 0
                        ? earned.multiply(BigDecimal.valueOf(100))
                                .divide(max, 1, RoundingMode.HALF_UP)
                                .doubleValue()
                        : 0.0;
        final Timestamp ts = rs.getTimestamp("submitted_at");
        return new TeacherSubmissionRow(
                rs.getLong("submission_id"),
                rs.getLong("exam_id"),
                rs.getString("exam_title"),
                rs.getString("subject_code"),
                rs.getString("full_name"),
                rs.getString("email"),
                earned.doubleValue(),
                max.doubleValue(),
                pct,
                rs.getInt("tab_switch_count"),
                ts != null ? ts.toInstant().toString() : null);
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

    private JsonNode parseJson(final String raw) {
        if (raw == null || raw.isBlank()) {
            return objectMapper.createObjectNode();
        }
        try {
            return objectMapper.readTree(raw);
        } catch (final Exception ex) {
            return objectMapper.createObjectNode();
        }
    }

    private static TeacherSubmissionDetailHeader mapHeader(final java.sql.ResultSet rs)
            throws java.sql.SQLException {
        final Timestamp ts = rs.getTimestamp("submitted_at");
        return new TeacherSubmissionDetailHeader(
                rs.getLong("submission_id"),
                rs.getLong("exam_id"),
                rs.getString("exam_title"),
                rs.getString("subject_code"),
                rs.getString("full_name"),
                rs.getString("email"),
                rs.getInt("tab_switch_count"),
                ts != null ? ts.toInstant().toString() : null);
    }

    private TeacherQuestionSummaryRow mapQuestionSummary(final java.sql.ResultSet rs)
            throws java.sql.SQLException {
        final JsonNode content = parseJson(rs.getString("content_payload"));
        final String prompt = content.hasNonNull("prompt") ? content.get("prompt").asText() : "";
        final Timestamp ts = rs.getTimestamp("created_at");
        return new TeacherQuestionSummaryRow(
                rs.getLong("question_id"),
                rs.getLong("version_id"),
                rs.getLong("node_id"),
                rs.getString("node_name"),
                rs.getString("subject_code"),
                rs.getInt("difficulty_id"),
                rs.getString("question_type"),
                prompt,
                ts != null ? ts.toInstant().toString() : null);
    }

    private record TeacherSubmissionDetailHeader(
            Long submissionId,
            Long examId,
            String examTitle,
            String subjectCode,
            String studentName,
            String studentEmail,
            int tabSwitchCount,
            String submittedAt) {}

    public record TeacherSubmissionAnswerItem(
            int orderIndex,
            Long versionId,
            String questionType,
            JsonNode contentPayload,
            JsonNode solutionPayload,
            JsonNode studentAnswerPayload,
            double earnedPoints,
            double maxPoints,
            boolean correct) {}

    public record TeacherSubmissionDetail(
            Long submissionId,
            Long examId,
            String examTitle,
            String subjectCode,
            String studentName,
            String studentEmail,
            double earnedPoints,
            double maxPoints,
            double scorePercent,
            int tabSwitchCount,
            String submittedAt,
            List<TeacherSubmissionAnswerItem> answers) {}

    public record TeacherQuestionSummaryRow(
            Long questionId,
            Long versionId,
            Long nodeId,
            String nodeName,
            String subjectCode,
            int difficultyId,
            String questionType,
            String prompt,
            String createdAt) {}

    public record TeacherStudentRow(
            Long userId,
            String username,
            String fullName,
            String email,
            int submissionCount,
            double avgScorePercent) {}

    public record TeacherSubmissionRow(
            Long submissionId,
            Long examId,
            String examTitle,
            String subjectCode,
            String studentName,
            String studentEmail,
            double earnedPoints,
            double maxPoints,
            double scorePercent,
            int tabSwitchCount,
            String submittedAt) {}
}
