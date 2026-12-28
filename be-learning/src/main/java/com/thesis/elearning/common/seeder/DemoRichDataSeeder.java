package com.thesis.elearning.common.seeder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.thesis.elearning.modules.analytics.domain.ScoreBucket;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * JSON-driven, idempotent production/demo seeder running after {@link DatabaseSeeder}.
 *
 * <p>Loads {@code classpath:seed/users.json} and all {@code classpath:seed/subjects/*.json} files to
 * populate the full 9-subject Vietnamese THPT Quốc gia (GDPT 2018) curriculum:
 * Toán, Ngữ văn, Tiếng Anh, Vật lí, Hóa học, Sinh học, Lịch sử, Địa lí, GDKT &amp; Pháp luật.
 */
@Component
@Order(2)
@ConditionalOnProperty(name = "app.seed.enabled", havingValue = "true", matchIfMissing = true)
public class DemoRichDataSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoRichDataSeeder.class);

    private static final Set<String> VALID_SUBJECT_CODES =
            Set.of("TOAN", "NGUVAN", "ANH", "VATLY", "HOA", "SINH", "LICHSU", "DIALI", "GDKTPL");

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final TransactionTemplate transaction;
    private final ObjectMapper objectMapper;

    public DemoRichDataSeeder(
            final JdbcTemplate jdbc,
            final PasswordEncoder passwordEncoder,
            final TransactionTemplate transaction,
            final ObjectMapper objectMapper) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.transaction = transaction;
        this.objectMapper = objectMapper;
    }

    @Override
    public void run(final String... args) {
        try {
            final List<SeedUser> users = loadUsers();
            final List<JsonNode> subjectDocs = loadSubjectDocuments();

            transaction.executeWithoutResult(
                    status -> {
                        cleanupLegacySubjects();
                        seedUsers(users);

                        final Map<String, String> studentTiers = new LinkedHashMap<>();
                        final List<String> studentUsernames = new ArrayList<>();
                        for (final SeedUser u : users) {
                            if (u.roleId() == 3) {
                                studentUsernames.add(u.username());
                                studentTiers.put(u.username(), u.tier() != null ? u.tier() : "AVERAGE");
                            }
                        }

                        final List<Long> allExamIds = new ArrayList<>();
                        final Map<Long, Long> examCourseMap = new LinkedHashMap<>();
                        final Map<String, Long> allNodes = new LinkedHashMap<>();
                        final List<Long> allCourseIds = new ArrayList<>();

                        for (final JsonNode doc : subjectDocs) {
                            seedOneSubject(
                                    doc,
                                    studentUsernames,
                                    studentTiers,
                                    allExamIds,
                                    examCourseMap,
                                    allNodes,
                                    allCourseIds);
                        }

                        seedMasteryAndProgress(allNodes, allCourseIds, studentUsernames, studentTiers);
                    });

            log.info(
                    "DemoRichDataSeeder hoàn tất đồng bộ {} môn học THPT Quốc gia (GDPT 2018).",
                    subjectDocs.size());
        } catch (final RuntimeException | IOException ex) {
            log.error("DemoRichDataSeeder gặp lỗi: {}", ex.getMessage(), ex);
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Resource Loading                                                   */
    /* ------------------------------------------------------------------ */

    private record SeedUser(
            String username,
            String email,
            String fullName,
            String password,
            int roleId,
            String tier) {}

    private List<SeedUser> loadUsers() throws IOException {
        final PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();
        final Resource resource = resolver.getResource("classpath:seed/users.json");
        if (!resource.exists()) {
            log.warn("Không tìm thấy classpath:seed/users.json");
            return List.of();
        }
        try (InputStream is = resource.getInputStream()) {
            final JsonNode root = objectMapper.readTree(is);
            final List<SeedUser> list = new ArrayList<>();
            for (final JsonNode n : root) {
                list.add(
                        new SeedUser(
                                n.path("username").asText(),
                                n.path("email").asText(),
                                n.path("fullName").asText(),
                                n.path("password").asText(),
                                n.path("roleId").asInt(),
                                n.hasNonNull("tier") ? n.get("tier").asText() : null));
            }
            return list;
        }
    }

    private List<JsonNode> loadSubjectDocuments() throws IOException {
        final PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();
        final Resource[] resources = resolver.getResources("classpath:seed/subjects/*.json");
        Arrays.sort(resources, Comparator.comparing(r -> r.getFilename() != null ? r.getFilename() : ""));
        final List<JsonNode> docs = new ArrayList<>();
        for (final Resource r : resources) {
            try (InputStream is = r.getInputStream()) {
                docs.add(objectMapper.readTree(is));
            }
        }
        return docs;
    }

    /* ------------------------------------------------------------------ */
    /*  Cleanup Legacy Non-THPT Subjects (e.g., MMT)                       */
    /* ------------------------------------------------------------------ */

    private void cleanupLegacySubjects() {
        final String inValid =
                VALID_SUBJECT_CODES.stream().map(c -> "'" + c + "'").collect(Collectors.joining(","));

        final List<Long> legacyCourseIds =
                jdbc.queryForList(
                        "SELECT c.course_id FROM courses c "
                                + "JOIN subjects s ON s.subject_id = c.subject_id "
                                + "WHERE s.subject_code NOT IN (" + inValid + ")",
                        Long.class);
        if (!legacyCourseIds.isEmpty()) {
            final String inCourses = joinIds(legacyCourseIds);
            final List<Long> examIds =
                    jdbc.queryForList(
                            "SELECT exam_id FROM exams WHERE course_id IN (" + inCourses + ")",
                            Long.class);
            if (!examIds.isEmpty()) {
                final String inExams = joinIds(examIds);
                jdbc.update(
                        "DELETE FROM submission_answers WHERE submission_id IN "
                                + "(SELECT submission_id FROM exam_submissions WHERE exam_id IN (" + inExams + "))");
                jdbc.update("DELETE FROM exam_submissions WHERE exam_id IN (" + inExams + ")");
                jdbc.update("DELETE FROM exam_questions WHERE exam_id IN (" + inExams + ")");
                jdbc.update("DELETE FROM exam_analytics_summary WHERE exam_id IN (" + inExams + ")");
                jdbc.update("DELETE FROM exams WHERE exam_id IN (" + inExams + ")");
            }
            jdbc.update("DELETE FROM exam_analytics_summary WHERE course_id IN (" + inCourses + ")");

            final List<Long> lessonIds =
                    jdbc.queryForList(
                            "SELECT l.lesson_id FROM lessons l JOIN chapters ch ON ch.chapter_id = l.chapter_id "
                                    + "WHERE ch.course_id IN (" + inCourses + ")",
                            Long.class);
            if (!lessonIds.isEmpty()) {
                final String inLessons = joinIds(lessonIds);
                jdbc.update("DELETE FROM learning_progress WHERE lesson_id IN (" + inLessons + ")");
                jdbc.update("DELETE FROM materials WHERE lesson_id IN (" + inLessons + ")");
                jdbc.update("DELETE FROM lesson_knowledge_nodes WHERE lesson_id IN (" + inLessons + ")");
                jdbc.update("DELETE FROM lessons WHERE lesson_id IN (" + inLessons + ")");
            }
            jdbc.update("DELETE FROM chapters WHERE course_id IN (" + inCourses + ")");
            jdbc.update("DELETE FROM courses WHERE course_id IN (" + inCourses + ")");
        }

        final List<Long> legacyNodeIds =
                jdbc.queryForList(
                        "SELECT kn.node_id FROM knowledge_nodes kn "
                                + "JOIN subjects s ON s.subject_id = kn.subject_id "
                                + "WHERE s.subject_code NOT IN (" + inValid + ")",
                        Long.class);
        if (!legacyNodeIds.isEmpty()) {
            final String inNodes = joinIds(legacyNodeIds);
            final List<Long> versionIds =
                    jdbc.queryForList(
                            "SELECT qv.version_id FROM question_versions qv "
                                    + "JOIN questions q ON q.question_id = qv.question_id "
                                    + "WHERE q.node_id IN (" + inNodes + ")",
                            Long.class);
            if (!versionIds.isEmpty()) {
                final String inVers = joinIds(versionIds);
                jdbc.update("DELETE FROM submission_answers WHERE version_id IN (" + inVers + ")");
                jdbc.update("DELETE FROM exam_questions WHERE version_id IN (" + inVers + ")");
                jdbc.update("DELETE FROM question_versions WHERE version_id IN (" + inVers + ")");
            }
            jdbc.update("DELETE FROM questions WHERE node_id IN (" + inNodes + ")");
            jdbc.update("DELETE FROM knowledge_node_mastery WHERE node_id IN (" + inNodes + ")");
            jdbc.update(
                    "DELETE FROM knowledge_prerequisites WHERE prerequisite_node_id IN (" + inNodes
                            + ") OR dependent_node_id IN (" + inNodes + ")");
            jdbc.update("DELETE FROM lesson_knowledge_nodes WHERE node_id IN (" + inNodes + ")");
            jdbc.update("DELETE FROM knowledge_nodes WHERE node_id IN (" + inNodes + ")");
        }

        jdbc.update("DELETE FROM subjects WHERE subject_code NOT IN (" + inValid + ")");
    }

    /* ------------------------------------------------------------------ */
    /*  Accounts                                                           */
    /* ------------------------------------------------------------------ */

    private void seedUsers(final List<SeedUser> users) {
        for (final SeedUser u : users) {
            Long uid = findLong("SELECT user_id FROM users WHERE username = ?", u.username());
            if (uid == null) {
                final KeyHolder kh = new GeneratedKeyHolder();
                jdbc.update(
                        con -> {
                            final PreparedStatement ps =
                                    con.prepareStatement(
                                            "INSERT INTO users (username, email, password_hash, full_name, is_active, is_deleted) "
                                                    + "VALUES (?,?,?,?,1,0)",
                                            Statement.RETURN_GENERATED_KEYS);
                            ps.setString(1, u.username());
                            ps.setString(2, u.email());
                            ps.setString(3, passwordEncoder.encode(u.password()));
                            ps.setString(4, u.fullName());
                            return ps;
                        },
                        kh);
                uid = kh.getKey().longValue();
            }
            final Long hasRole =
                    jdbc.queryForObject(
                            "SELECT COUNT(*) FROM user_roles WHERE user_id = ? AND role_id = ?",
                            Long.class,
                            uid,
                            u.roleId());
            if (hasRole == null || hasRole == 0L) {
                jdbc.update("INSERT INTO user_roles (user_id, role_id) VALUES (?,?)", uid, u.roleId());
            }
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Seed Single Subject from JSON                                      */
    /* ------------------------------------------------------------------ */

    private void seedOneSubject(
            final JsonNode doc,
            final List<String> studentUsernames,
            final Map<String, String> studentTiers,
            final List<Long> allExamIds,
            final Map<Long, Long> examCourseMap,
            final Map<String, Long> allNodes,
            final List<Long> allCourseIds) {

        final JsonNode subj = doc.path("subject");
        final String code = subj.path("code").asText();
        final String name = subj.path("name").asText();
        final String desc = subj.path("description").asText();
        final String teacherUsername = subj.path("teacherUsername").asText("teacher1");
        final Long teacherId = userId(teacherUsername);
        if (teacherId == null) {
            throw new IllegalStateException("Không tìm thấy giáo viên " + teacherUsername + " cho môn " + code);
        }

        final Long subjectId = ensureSubject(code, name, desc);

        // Knowledge nodes
        final Map<String, Long> nodeMap = new LinkedHashMap<>();
        for (final JsonNode kn : doc.path("nodes")) {
            final String key = kn.path("key").asText();
            final Long nodeId =
                    ensureNode(subjectId, kn.path("name").asText(), kn.path("description").asText());
            nodeMap.put(key, nodeId);
            allNodes.put(key, nodeId);
        }

        // DAG Prerequisites
        for (final JsonNode pre : doc.path("prerequisites")) {
            final Long fromId = nodeMap.get(pre.path("from").asText());
            final Long toId = nodeMap.get(pre.path("to").asText());
            if (fromId != null && toId != null) {
                ensurePrereq(fromId, toId);
            }
        }

        // Course & Curriculum
        final JsonNode courseJson = doc.path("course");
        final Long courseId =
                ensureCourse(
                        subjectId,
                        teacherId,
                        courseJson.path("title").asText(),
                        courseJson.path("description").asText());
        allCourseIds.add(courseId);

        int chapterOrder = 1;
        for (final JsonNode ch : doc.path("chapters")) {
            final Long chapterId = ensureChapter(courseId, ch.path("title").asText(), chapterOrder++);
            int lessonOrder = 1;
            for (final JsonNode ls : ch.path("lessons")) {
                final Long nodeId = nodeMap.get(ls.path("nodeKey").asText());
                final Long lessonId =
                        ensureLesson(chapterId, ls.path("title").asText(), lessonOrder++, nodeId);
                for (final JsonNode mat : ls.path("materials")) {
                    ensureMaterial(
                            lessonId,
                            mat.path("type").asText("DOCUMENT"),
                            mat.path("title").asText(),
                            mat.hasNonNull("fileUrl") ? mat.get("fileUrl").asText() : null,
                            mat.hasNonNull("durationSeconds") ? mat.get("durationSeconds").asInt() : null,
                            mat.hasNonNull("totalSlides") ? mat.get("totalSlides").asInt() : null,
                            mat.hasNonNull("textContent") ? mat.get("textContent").asText() : null);
                }
            }
        }

        // Exams & Questions
        int examIdx = 0;
        for (final JsonNode ex : doc.path("exams")) {
            final Long examId =
                    ensureExam(
                            courseId,
                            ex.path("title").asText(),
                            ex.path("durationMinutes").asInt(50),
                            ex.path("maxAttempts").asInt(5));
            allExamIds.add(examId);
            examCourseMap.put(examId, courseId);

            final List<SeededQuestion> seededQuestions = new ArrayList<>();
            int qOrder = 1;
            for (final JsonNode q : ex.path("questions")) {
                final Long nodeId = nodeMap.get(q.path("nodeKey").asText());
                if (nodeId == null) {
                    throw new IllegalStateException(
                            "nodeKey không tồn tại: " + q.path("nodeKey").asText() + " trong môn " + code);
                }
                final int diffId = q.path("difficultyId").asInt(2);
                final String type = q.path("type").asText("MULTIPLE_CHOICE");
                final String contentJson = q.path("content").toString();
                final String solutionJson = q.path("solution").toString();
                final BigDecimal pts =
                        q.hasNonNull("points")
                                ? new BigDecimal(q.get("points").asText())
                                : new BigDecimal("1.00");

                final Long versionId =
                        ensureQuestionAndVersion(nodeId, teacherId, diffId, type, contentJson, solutionJson);
                ensureExamQuestion(examId, versionId, pts, qOrder++);
                seededQuestions.add(new SeededQuestion(versionId, type, pts, q.path("solution")));
            }

            seedExamSubmissions(
                    examId,
                    courseId,
                    seededQuestions,
                    studentUsernames,
                    studentTiers,
                    code.hashCode() + examIdx * 31);
            examIdx++;
        }

        log.info(
                "Đã đồng bộ môn {} ({} nút kiến thức, {} đề thi).",
                code,
                nodeMap.size(),
                doc.path("exams").size());
    }

    private record SeededQuestion(Long versionId, String type, BigDecimal points, JsonNode solution) {}

    /* ------------------------------------------------------------------ */
    /*  Low-level Idempotent Inserts                                       */
    /* ------------------------------------------------------------------ */

    private Long ensureSubject(final String code, final String name, final String desc) {
        final Long existing = findLong("SELECT subject_id FROM subjects WHERE subject_code = ?", code);
        if (existing != null) {
            return existing;
        }
        final KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    final PreparedStatement ps =
                            con.prepareStatement(
                                    "INSERT INTO subjects (subject_code, subject_name, description) VALUES (?,?,?)",
                                    Statement.RETURN_GENERATED_KEYS);
                    ps.setString(1, code);
                    ps.setString(2, name);
                    ps.setString(3, desc);
                    return ps;
                },
                kh);
        return kh.getKey().longValue();
    }

    private Long ensureNode(final Long subjectId, final String name, final String desc) {
        final Long existing =
                findLong(
                        "SELECT node_id FROM knowledge_nodes WHERE subject_id = ? AND node_name = ?",
                        subjectId,
                        name);
        if (existing != null) {
            return existing;
        }
        final KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    final PreparedStatement ps =
                            con.prepareStatement(
                                    "INSERT INTO knowledge_nodes (subject_id, node_name, description) VALUES (?,?,?)",
                                    Statement.RETURN_GENERATED_KEYS);
                    ps.setLong(1, subjectId);
                    ps.setString(2, name);
                    ps.setString(3, desc);
                    return ps;
                },
                kh);
        return kh.getKey().longValue();
    }

    private void ensurePrereq(final Long prereqId, final Long dependentId) {
        final Long cnt =
                jdbc.queryForObject(
                        "SELECT COUNT(*) FROM knowledge_prerequisites WHERE prerequisite_node_id = ? AND dependent_node_id = ?",
                        Long.class,
                        prereqId,
                        dependentId);
        if (cnt == null || cnt == 0L) {
            jdbc.update(
                    "INSERT INTO knowledge_prerequisites (prerequisite_node_id, dependent_node_id) VALUES (?,?)",
                    prereqId,
                    dependentId);
        }
    }

    private Long ensureCourse(
            final Long subjectId, final Long teacherId, final String title, final String desc) {
        final Long existing =
                findLong("SELECT course_id FROM courses WHERE title = ? AND is_deleted = 0", title);
        if (existing != null) {
            return existing;
        }
        final KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    final PreparedStatement ps =
                            con.prepareStatement(
                                    "INSERT INTO courses (subject_id, teacher_id, title, description, is_published, is_deleted) "
                                            + "VALUES (?,?,?,?,1,0)",
                                    Statement.RETURN_GENERATED_KEYS);
                    ps.setLong(1, subjectId);
                    ps.setLong(2, teacherId);
                    ps.setString(3, title);
                    ps.setString(4, desc);
                    return ps;
                },
                kh);
        return kh.getKey().longValue();
    }

    private Long ensureChapter(final Long courseId, final String title, final int orderIndex) {
        final Long existing =
                findLong(
                        "SELECT chapter_id FROM chapters WHERE course_id = ? AND title = ? AND is_deleted = 0",
                        courseId,
                        title);
        if (existing != null) {
            return existing;
        }
        final KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    final PreparedStatement ps =
                            con.prepareStatement(
                                    "INSERT INTO chapters (course_id, title, order_index, is_deleted) VALUES (?,?,?,0)",
                                    Statement.RETURN_GENERATED_KEYS);
                    ps.setLong(1, courseId);
                    ps.setString(2, title);
                    ps.setInt(3, orderIndex);
                    return ps;
                },
                kh);
        return kh.getKey().longValue();
    }

    private Long ensureLesson(
            final Long chapterId, final String title, final int orderIndex, final Long nodeId) {
        Long lessonId =
                findLong(
                        "SELECT lesson_id FROM lessons WHERE chapter_id = ? AND title = ? AND is_deleted = 0",
                        chapterId,
                        title);
        if (lessonId == null) {
            final KeyHolder kh = new GeneratedKeyHolder();
            jdbc.update(
                    con -> {
                        final PreparedStatement ps =
                                con.prepareStatement(
                                        "INSERT INTO lessons (chapter_id, title, order_index, is_deleted) VALUES (?,?,?,0)",
                                        Statement.RETURN_GENERATED_KEYS);
                        ps.setLong(1, chapterId);
                        ps.setString(2, title);
                        ps.setInt(3, orderIndex);
                        return ps;
                    },
                    kh);
            lessonId = kh.getKey().longValue();
        }
        if (nodeId != null) {
            final Long linked =
                    jdbc.queryForObject(
                            "SELECT COUNT(*) FROM lesson_knowledge_nodes WHERE lesson_id = ? AND node_id = ?",
                            Long.class,
                            lessonId,
                            nodeId);
            if (linked == null || linked == 0L) {
                jdbc.update(
                        "INSERT INTO lesson_knowledge_nodes (lesson_id, node_id) VALUES (?,?)",
                        lessonId,
                        nodeId);
            }
        }
        return lessonId;
    }

    private void ensureMaterial(
            final Long lessonId,
            final String type,
            final String title,
            final String fileUrl,
            final Integer durationSeconds,
            final Integer totalSlides,
            final String textContent) {
        final Long exists =
                jdbc.queryForObject(
                        "SELECT COUNT(*) FROM materials WHERE lesson_id = ? AND title = ?",
                        Long.class,
                        lessonId,
                        title);
        if (exists == null || exists == 0L) {
            jdbc.update(
                    "INSERT INTO materials (lesson_id, material_type, title, file_url, duration_seconds, total_slides, text_content, is_indexed_for_ai) "
                            + "VALUES (?,?,?,?,?,?,?,1)",
                    lessonId,
                    type,
                    title,
                    fileUrl,
                    durationSeconds,
                    totalSlides,
                    textContent);
        }
    }

    private Long ensureQuestionAndVersion(
            final Long nodeId,
            final Long authorId,
            final int difficultyId,
            final String type,
            final String contentPayload,
            final String solutionPayload) {
        final Long existingVersion =
                findLong(
                        "SELECT qv.version_id FROM question_versions qv "
                                + "JOIN questions q ON q.question_id = qv.question_id "
                                + "WHERE q.node_id = ? AND q.question_type = ? AND qv.is_active = 1 "
                                + "AND JSON_CONTAINS(qv.content_payload, CAST(? AS JSON)) "
                                + "AND JSON_CONTAINS(CAST(? AS JSON), qv.content_payload) LIMIT 1",
                        nodeId,
                        type,
                        contentPayload,
                        contentPayload);
        if (existingVersion != null) {
            return existingVersion;
        }
        final KeyHolder qKh = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    final PreparedStatement ps =
                            con.prepareStatement(
                                    "INSERT INTO questions (node_id, author_id, difficulty_id, question_type, is_deleted) VALUES (?,?,?,?,0)",
                                    Statement.RETURN_GENERATED_KEYS);
                    ps.setLong(1, nodeId);
                    ps.setLong(2, authorId);
                    ps.setInt(3, difficultyId);
                    ps.setString(4, type);
                    return ps;
                },
                qKh);
        final long qId = qKh.getKey().longValue();

        final KeyHolder vKh = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    final PreparedStatement ps =
                            con.prepareStatement(
                                    "INSERT INTO question_versions (question_id, version_number, content_payload, solution_payload, is_active) "
                                            + "VALUES (?,1,?,?,1)",
                                    Statement.RETURN_GENERATED_KEYS);
                    ps.setLong(1, qId);
                    ps.setString(2, contentPayload);
                    ps.setString(3, solutionPayload);
                    return ps;
                },
                vKh);
        return vKh.getKey().longValue();
    }

    private Long ensureExam(
            final Long courseId,
            final String title,
            final int durationMinutes,
            final int maxAttempts) {
        final Long existing =
                findLong(
                        "SELECT exam_id FROM exams WHERE course_id = ? AND title = ? AND is_deleted = 0",
                        courseId,
                        title);
        if (existing != null) {
            return existing;
        }
        final KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(
                con -> {
                    final PreparedStatement ps =
                            con.prepareStatement(
                                    "INSERT INTO exams (course_id, title, duration_minutes, max_attempts, is_published, is_deleted) "
                                            + "VALUES (?,?,?,?,1,0)",
                                    Statement.RETURN_GENERATED_KEYS);
                    ps.setLong(1, courseId);
                    ps.setString(2, title);
                    ps.setInt(3, durationMinutes);
                    ps.setInt(4, maxAttempts);
                    return ps;
                },
                kh);
        return kh.getKey().longValue();
    }

    private void ensureExamQuestion(
            final Long examId, final Long versionId, final BigDecimal points, final int orderIndex) {
        final Long exists =
                jdbc.queryForObject(
                        "SELECT COUNT(*) FROM exam_questions WHERE exam_id = ? AND version_id = ?",
                        Long.class,
                        examId,
                        versionId);
        if (exists == null || exists == 0L) {
            jdbc.update(
                    "INSERT INTO exam_questions (exam_id, version_id, points, order_index) VALUES (?,?,?,?)",
                    examId,
                    versionId,
                    points,
                    orderIndex);
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Realistic Submissions & Analytics Summary                          */
    /* ------------------------------------------------------------------ */

    private void seedExamSubmissions(
            final Long examId,
            final Long courseId,
            final List<SeededQuestion> questions,
            final List<String> studentUsernames,
            final Map<String, String> studentTiers,
            final int seedOffset) {
        final Long existingSubs =
                jdbc.queryForObject(
                        "SELECT COUNT(*) FROM exam_submissions WHERE exam_id = ?",
                        Long.class,
                        examId);
        if (existingSubs != null && existingSubs >= 6L) {
            ensureSummaryFromSubmissions(examId, courseId);
            return;
        }
        if (questions.isEmpty()) {
            return;
        }

        // Deterministic subset of 8 students per exam covering all 4 tiers
        final int totalStudents = studentUsernames.size();
        for (int i = 0; i < Math.min(8, totalStudents); i++) {
            final int idx = Math.floorMod(seedOffset + i * 3, totalStudents);
            final String uname = studentUsernames.get(idx);
            final Long sid = userId(uname);
            if (sid == null) continue;

            final Long already =
                    jdbc.queryForObject(
                            "SELECT COUNT(*) FROM exam_submissions WHERE exam_id = ? AND student_id = ?",
                            Long.class,
                            examId,
                            sid);
            if (already != null && already > 0L) continue;

            final String tier = studentTiers.getOrDefault(uname, "AVERAGE");
            final double accuracy =
                    switch (tier) {
                        case "EXCELLENT" -> 0.90;
                        case "GOOD" -> 0.72;
                        case "AVERAGE" -> 0.55;
                        default -> 0.28; // AT_RISK
                    };
            final int tabs =
                    switch (tier) {
                        case "AT_RISK" -> 3 + Math.floorMod(seedOffset + i, 4);
                        case "AVERAGE" -> Math.floorMod(seedOffset + i, 3);
                        default -> 0;
                    };

            final int daysAgo = 1 + Math.floorMod(Math.abs(seedOffset) + i * 2, 20);
            final LocalDateTime started = LocalDateTime.now().minusDays(daysAgo).minusMinutes(38);
            final LocalDateTime submitted = started.plusMinutes(26 + (i % 10));

            final KeyHolder subKh = new GeneratedKeyHolder();
            jdbc.update(
                    con -> {
                        final PreparedStatement ps =
                                con.prepareStatement(
                                        "INSERT INTO exam_submissions (exam_id, student_id, started_at, submitted_at, tab_switch_count) "
                                                + "VALUES (?,?,?,?,?)",
                                        Statement.RETURN_GENERATED_KEYS);
                        ps.setLong(1, examId);
                        ps.setLong(2, sid);
                        ps.setTimestamp(3, Timestamp.valueOf(started));
                        ps.setTimestamp(4, Timestamp.valueOf(submitted));
                        ps.setInt(5, tabs);
                        return ps;
                    },
                    subKh);
            final long subId = subKh.getKey().longValue();

            final int targetCorrect = (int) Math.round(questions.size() * accuracy);
            for (int qIdx = 0; qIdx < questions.size(); qIdx++) {
                final SeededQuestion sq = questions.get(qIdx);
                // Deterministic pseudo-random spread so not only the first N questions are correct
                final boolean isRight =
                        Math.floorMod(qIdx * 7 + idx * 3 + Math.abs(seedOffset), questions.size())
                                < targetCorrect;
                final String responseJson = buildStudentResponse(sq, isRight);
                jdbc.update(
                        "INSERT INTO submission_answers (submission_id, version_id, student_response, earned_points, is_correct) "
                                + "VALUES (?,?,?,?,?)",
                        subId,
                        sq.versionId(),
                        responseJson,
                        isRight ? sq.points() : BigDecimal.ZERO,
                        isRight ? 1 : 0);
            }
        }
        ensureSummaryFromSubmissions(examId, courseId);
    }

    private String buildStudentResponse(final SeededQuestion sq, final boolean isRight) {
        final ObjectNode node = objectMapper.createObjectNode();
        switch (sq.type()) {
            case "MULTIPLE_CHOICE" -> {
                if (isRight && sq.solution().has("correctOptionIds")) {
                    node.set("selectedOptionIds", sq.solution().get("correctOptionIds"));
                } else {
                    node.putArray("selectedOptionIds").add("d");
                }
            }
            case "FILL_IN_BLANK" -> {
                final ObjectNode blanks = node.putObject("blanks");
                if (isRight && sq.solution().has("acceptedAnswers")) {
                    sq.solution()
                            .get("acceptedAnswers")
                            .fields()
                            .forEachRemaining(
                                    e -> {
                                        if (e.getValue().isArray() && !e.getValue().isEmpty()) {
                                            blanks.put(e.getKey(), e.getValue().get(0).asText());
                                        }
                                    });
                } else {
                    blanks.put("b1", "?");
                }
            }
            case "ORDERING" -> {
                if (isRight && sq.solution().has("correctOrder")) {
                    node.set("orderedItemIds", sq.solution().get("correctOrder"));
                } else {
                    node.putArray("orderedItemIds");
                }
            }
            case "MATCHING" -> {
                if (isRight && sq.solution().has("correctPairs")) {
                    node.set("pairs", sq.solution().get("correctPairs"));
                } else {
                    node.putObject("pairs");
                }
            }
            default -> node.putArray("selectedOptionIds");
        }
        return node.toString();
    }

    private void ensureSummaryFromSubmissions(final Long examId, final Long courseId) {
        final List<Map<String, Object>> rows =
                jdbc.queryForList(
                        "SELECT es.submission_id, "
                                + "COALESCE(SUM(sa.earned_points), 0) AS earned, "
                                + "COALESCE(SUM(eq.points), 0) AS max_pts "
                                + "FROM exam_submissions es "
                                + "JOIN exam_questions eq ON eq.exam_id = es.exam_id "
                                + "LEFT JOIN submission_answers sa ON sa.submission_id = es.submission_id AND sa.version_id = eq.version_id "
                                + "WHERE es.exam_id = ? AND es.submitted_at IS NOT NULL "
                                + "GROUP BY es.submission_id",
                        examId);
        if (rows.isEmpty()) return;

        int count = 0;
        BigDecimal totalSum = BigDecimal.ZERO;
        BigDecimal maxSum = BigDecimal.ZERO;
        int bWeak = 0, bAvg = 0, bGood = 0, bExc = 0;

        for (final Map<String, Object> r : rows) {
            final BigDecimal earned = new BigDecimal(r.get("earned").toString());
            final BigDecimal maxPts = new BigDecimal(r.get("max_pts").toString());
            count++;
            totalSum = totalSum.add(earned);
            maxSum = maxSum.add(maxPts);
            final BigDecimal pct =
                    maxPts.compareTo(BigDecimal.ZERO) > 0
                            ? earned.multiply(BigDecimal.valueOf(100))
                                    .divide(maxPts, 2, RoundingMode.HALF_UP)
                            : BigDecimal.ZERO;
            final ScoreBucket bucket = ScoreBucket.of(pct);
            switch (bucket) {
                case WEAK -> bWeak++;
                case AVERAGE -> bAvg++;
                case GOOD -> bGood++;
                case EXCELLENT -> bExc++;
            }
        }

        jdbc.update(
                "INSERT INTO exam_analytics_summary "
                        + "(exam_id, course_id, submission_count, total_score_sum, max_score_sum, bucket_fail, bucket_average, bucket_good, bucket_excellent) "
                        + "VALUES (?,?,?,?,?,?,?,?,?) "
                        + "ON DUPLICATE KEY UPDATE "
                        + "submission_count = VALUES(submission_count), "
                        + "total_score_sum = VALUES(total_score_sum), "
                        + "max_score_sum = VALUES(max_score_sum), "
                        + "bucket_fail = VALUES(bucket_fail), "
                        + "bucket_average = VALUES(bucket_average), "
                        + "bucket_good = VALUES(bucket_good), "
                        + "bucket_excellent = VALUES(bucket_excellent)",
                examId,
                courseId,
                count,
                totalSum,
                maxSum,
                bWeak,
                bAvg,
                bGood,
                bExc);
    }

    /* ------------------------------------------------------------------ */
    /*  Mastery & Learning Progress                                        */
    /* ------------------------------------------------------------------ */

    private void seedMasteryAndProgress(
            final Map<String, Long> allNodes,
            final List<Long> allCourseIds,
            final List<String> studentUsernames,
            final Map<String, String> studentTiers) {
        final List<Long> nodeIds = new ArrayList<>(allNodes.values());

        for (int sIdx = 0; sIdx < studentUsernames.size(); sIdx++) {
            final String uname = studentUsernames.get(sIdx);
            final Long sid = userId(uname);
            if (sid == null) continue;
            final String tier = studentTiers.getOrDefault(uname, "AVERAGE");
            final int base =
                    switch (tier) {
                        case "EXCELLENT" -> 86;
                        case "GOOD" -> 70;
                        case "AVERAGE" -> 52;
                        default -> 30;
                    };

            // Give student1 a rich realistic Skill Tree profile across all 9 subjects
            for (int nIdx = 0; nIdx < nodeIds.size(); nIdx++) {
                if (sIdx > 0 && nIdx % 3 != sIdx % 3) continue;
                final int delta = ((nIdx * 11 + sIdx * 7) % 19) - 9;
                final int score = Math.max(15, Math.min(98, base + delta));
                final int attempts = 1 + ((nIdx + sIdx) % 4);
                upsertMastery(sid, nodeIds.get(nIdx), score, attempts);
            }
        }

        if (allCourseIds.isEmpty()) return;
        final String inCourses = joinIds(allCourseIds);
        final List<Long> lessons =
                jdbc.queryForList(
                        "SELECT l.lesson_id FROM lessons l JOIN chapters ch ON ch.chapter_id = l.chapter_id "
                                + "WHERE ch.course_id IN (" + inCourses + ") AND l.is_deleted = 0 "
                                + "ORDER BY ch.course_id, l.lesson_id",
                        Long.class);
        for (int sIdx = 0; sIdx < Math.min(10, studentUsernames.size()); sIdx++) {
            final Long sid = userId(studentUsernames.get(sIdx));
            if (sid == null) continue;
            for (int lIdx = 0; lIdx < lessons.size(); lIdx++) {
                if ((lIdx + sIdx) % 3 != 0 && sIdx > 1) continue;
                final boolean done = (lIdx + sIdx) % 2 == 0;
                jdbc.update(
                        "INSERT INTO learning_progress (student_id, lesson_id, is_completed, last_watched_seconds) "
                                + "VALUES (?,?,?,?) "
                                + "ON DUPLICATE KEY UPDATE "
                                + "last_watched_seconds = GREATEST(last_watched_seconds, VALUES(last_watched_seconds)), "
                                + "is_completed = (is_completed OR VALUES(is_completed))",
                        sid,
                        lessons.get(lIdx),
                        done ? 1 : 0,
                        done ? 480 : 180);
            }
        }
    }

    private void upsertMastery(
            final Long studentId, final Long nodeId, final int score, final int attempts) {
        if (studentId == null || nodeId == null) return;
        jdbc.update(
                "INSERT INTO knowledge_node_mastery (student_id, node_id, mastery_score, attempts) VALUES (?,?,?,?) "
                        + "ON DUPLICATE KEY UPDATE mastery_score = GREATEST(mastery_score, VALUES(mastery_score))",
                studentId,
                nodeId,
                score,
                attempts);
    }

    /* ------------------------------------------------------------------ */
    /*  Helpers                                                            */
    /* ------------------------------------------------------------------ */

    private Long userId(final String username) {
        return findLong("SELECT user_id FROM users WHERE username = ? AND is_deleted = 0", username);
    }

    private Long findLong(final String sql, final Object... args) {
        final List<Long> list = jdbc.queryForList(sql, Long.class, args);
        return list.isEmpty() ? null : list.get(0);
    }

    private static String joinIds(final List<Long> ids) {
        return ids.stream().map(String::valueOf).collect(Collectors.joining(","));
    }
}
