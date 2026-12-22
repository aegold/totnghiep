package com.thesis.elearning.modules.exam.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.common.exception.AppException;
import com.thesis.elearning.common.exception.ErrorCode;
import com.thesis.elearning.modules.course.entity.Course;
import com.thesis.elearning.modules.course.repository.CourseRepository;
import com.thesis.elearning.modules.course.service.CourseService;
import com.thesis.elearning.modules.exam.entity.Exam;
import com.thesis.elearning.modules.exam.entity.ExamQuestion;
import com.thesis.elearning.modules.exam.entity.ExamQuestion.PaperItemId;
import com.thesis.elearning.modules.exam.repository.ExamQuestionRepository;
import com.thesis.elearning.modules.exam.repository.ExamRepository;
import com.thesis.elearning.modules.question.domain.ActorContext;
import com.thesis.elearning.modules.question.dto.CreateQuestionRequest;
import com.thesis.elearning.modules.question.dto.TeacherQuestionDetailResponse;
import com.thesis.elearning.modules.question.entity.QuestionVersion;
import com.thesis.elearning.modules.question.repository.QuestionVersionRepository;
import com.thesis.elearning.modules.question.service.QuestionService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Batch exam authoring for teachers (UC07 / UC09 AI Exam Importer).
 *
 * <p>Persists the exam, creates each approved question via {@link QuestionService}
 * (reusing {@code PayloadLeakageGuard} and version-1 invariants), and attaches
 * {@link ExamQuestion} rows inside a single transaction.
 */
@Service
public class TeacherExamService {

    private final CourseService courseService;
    private final CourseRepository courseRepository;
    private final ExamRepository examRepository;
    private final ExamQuestionRepository examQuestionRepository;
    private final QuestionVersionRepository questionVersionRepository;
    private final QuestionService questionService;
    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;

    public TeacherExamService(
            final CourseService courseService,
            final CourseRepository courseRepository,
            final ExamRepository examRepository,
            final ExamQuestionRepository examQuestionRepository,
            final QuestionVersionRepository questionVersionRepository,
            final QuestionService questionService,
            final JdbcTemplate jdbc,
            final ObjectMapper objectMapper) {
        this.courseService = courseService;
        this.courseRepository = courseRepository;
        this.examRepository = examRepository;
        this.examQuestionRepository = examQuestionRepository;
        this.questionVersionRepository = questionVersionRepository;
        this.questionService = questionService;
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
    }

    @Transactional
    public CreatedExamResponse createExamWithQuestions(
            final CreateExamBatchRequest request, final ActorContext actor) {
        courseService.assertCanManageCourse(request.courseId(), actor);
        final Course course =
                courseRepository
                        .findById(request.courseId())
                        .orElseThrow(
                                () ->
                                        new AppException(
                                                ErrorCode.RESOURCE_NOT_FOUND,
                                                "Không tìm thấy khóa học."));

        final Exam savedExam =
                examRepository.save(
                        Exam.builder()
                                .course(course)
                                .title(request.title().trim())
                                .durationMinutes(request.durationMinutes())
                                .maxAttempts(request.maxAttempts())
                                .published(request.published())
                                .deleted(false)
                                .build());

        BigDecimal totalPoints = BigDecimal.ZERO;
        for (int i = 0; i < request.questions().size(); i++) {
            final BatchQuestionItem item = request.questions().get(i);
            final TeacherQuestionDetailResponse created =
                    questionService.createQuestion(
                            new CreateQuestionRequest(
                                    item.nodeId(),
                                    item.difficultyId(),
                                    item.questionType(),
                                    item.contentPayload(),
                                    item.solutionPayload()),
                            actor.userId());

            final QuestionVersion versionRef =
                    questionVersionRepository.getReferenceById(created.versionId());
            final BigDecimal pts =
                    item.points() != null && item.points().compareTo(BigDecimal.ZERO) > 0
                            ? item.points()
                            : BigDecimal.ONE;
            totalPoints = totalPoints.add(pts);

            examQuestionRepository.save(
                    ExamQuestion.builder()
                            .id(new PaperItemId(savedExam.getExamId(), created.versionId()))
                            .exam(savedExam)
                            .version(versionRef)
                            .points(pts)
                            .orderIndex(i + 1)
                            .build());
        }

        return new CreatedExamResponse(
                savedExam.getExamId(),
                course.getCourseId(),
                savedExam.getTitle(),
                request.questions().size(),
                totalPoints,
                savedExam.isPublished());
    }

    @Transactional(readOnly = true)
    public TeacherExamDetailResponse getExamDetail(final Long examId, final ActorContext actor) {
        final Exam exam =
                examRepository
                        .findById(examId)
                        .filter(e -> !e.isDeleted())
                        .orElseThrow(
                                () ->
                                        new AppException(
                                                ErrorCode.RESOURCE_NOT_FOUND,
                                                "Không tìm thấy đề thi."));
        final Course course = exam.getCourse();
        courseService.assertCanManageCourse(course.getCourseId(), actor);

        final String qSql =
                "SELECT eq.order_index, eq.points, q.question_id, qv.version_id, q.node_id, "
                        + "kn.node_name, q.difficulty_id, q.question_type, qv.content_payload, qv.solution_payload "
                        + "FROM exam_questions eq "
                        + "JOIN question_versions qv ON qv.version_id = eq.version_id "
                        + "JOIN questions q ON q.question_id = qv.question_id "
                        + "LEFT JOIN knowledge_nodes kn ON kn.node_id = q.node_id "
                        + "WHERE eq.exam_id = ? "
                        + "ORDER BY eq.order_index ASC";

        final List<ExamQuestionDetailItem> questions =
                jdbc.query(
                        qSql,
                        (rs, i) ->
                                new ExamQuestionDetailItem(
                                        rs.getInt("order_index"),
                                        rs.getLong("question_id"),
                                        rs.getLong("version_id"),
                                        rs.getLong("node_id"),
                                        rs.getString("node_name"),
                                        rs.getInt("difficulty_id"),
                                        rs.getString("question_type"),
                                        rs.getBigDecimal("points"),
                                        parseJson(rs.getString("content_payload")),
                                        parseJson(rs.getString("solution_payload"))),
                        examId);

        final String sSql =
                "SELECT es.submission_id, u.user_id, u.full_name, u.email, "
                        + "COALESCE(SUM(sa.earned_points), 0) AS earned_points, "
                        + "COALESCE(SUM(eq.points), 0) AS max_points, "
                        + "es.tab_switch_count, es.submitted_at "
                        + "FROM exam_submissions es "
                        + "JOIN users u ON u.user_id = es.student_id "
                        + "LEFT JOIN exam_questions eq ON eq.exam_id = es.exam_id "
                        + "LEFT JOIN submission_answers sa ON sa.submission_id = es.submission_id AND sa.version_id = eq.version_id "
                        + "WHERE es.exam_id = ? AND es.submitted_at IS NOT NULL "
                        + "GROUP BY es.submission_id, u.user_id, u.full_name, u.email, es.tab_switch_count, es.submitted_at "
                        + "ORDER BY es.submitted_at DESC";

        final List<ExamSubmissionSummaryItem> submissions =
                jdbc.query(
                        sSql,
                        (rs, i) -> {
                            final BigDecimal earned = rs.getBigDecimal("earned_points");
                            final BigDecimal max = rs.getBigDecimal("max_points");
                            final double pct =
                                    max != null && max.compareTo(BigDecimal.ZERO) > 0
                                            ? earned.multiply(BigDecimal.valueOf(100))
                                                    .divide(max, 1, RoundingMode.HALF_UP)
                                                    .doubleValue()
                                            : 0.0;
                            final Timestamp ts = rs.getTimestamp("submitted_at");
                            return new ExamSubmissionSummaryItem(
                                    rs.getLong("submission_id"),
                                    rs.getLong("user_id"),
                                    rs.getString("full_name"),
                                    rs.getString("email"),
                                    earned.doubleValue(),
                                    max.doubleValue(),
                                    pct,
                                    rs.getInt("tab_switch_count"),
                                    ts != null ? ts.toInstant().toString() : null);
                        },
                        examId);

        final BigDecimal totalPoints =
                questions.stream()
                        .map(ExamQuestionDetailItem::points)
                        .filter(p -> p != null)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);

        return new TeacherExamDetailResponse(
                exam.getExamId(),
                course.getCourseId(),
                course.getSubject() != null ? course.getSubject().getSubjectCode() : null,
                course.getTitle(),
                exam.getTitle(),
                exam.getDurationMinutes(),
                exam.getMaxAttempts(),
                exam.isPublished(),
                totalPoints,
                questions,
                submissions);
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

    public record ExamQuestionDetailItem(
            int orderIndex,
            Long questionId,
            Long versionId,
            Long nodeId,
            String nodeName,
            int difficultyId,
            String questionType,
            BigDecimal points,
            JsonNode contentPayload,
            JsonNode solutionPayload) {}

    public record ExamSubmissionSummaryItem(
            Long submissionId,
            Long studentId,
            String studentName,
            String studentEmail,
            double earnedPoints,
            double maxPoints,
            double scorePercent,
            int tabSwitchCount,
            String submittedAt) {}

    public record TeacherExamDetailResponse(
            Long examId,
            Long courseId,
            String courseCode,
            String courseTitle,
            String title,
            int durationMinutes,
            int maxAttempts,
            boolean published,
            BigDecimal totalPoints,
            List<ExamQuestionDetailItem> questions,
            List<ExamSubmissionSummaryItem> submissions) {}

    public record BatchQuestionItem(
            Long nodeId,
            Integer difficultyId,
            String questionType,
            BigDecimal points,
            JsonNode contentPayload,
            JsonNode solutionPayload) {}

    public record CreateExamBatchRequest(
            Long courseId,
            String title,
            Integer durationMinutes,
            Integer maxAttempts,
            boolean published,
            List<BatchQuestionItem> questions) {}

    public record CreatedExamResponse(
            Long examId,
            Long courseId,
            String title,
            int questionCount,
            BigDecimal totalPoints,
            boolean published) {}
}
