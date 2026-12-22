package com.thesis.elearning.common.seeder;

import com.thesis.elearning.modules.analytics.domain.ScoreBucket;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Idempotent rich-data seeder running after {@link DatabaseSeeder}.
 *
 * <p>Populates a realistic high-school / university-entrance exam-prep (THPT Quốc gia) dataset:
 * 16 users, 4 subjects (Toán, Vật lý, Hóa học, Tiếng Anh), 4 courses, 16 knowledge nodes with DAG
 * prerequisites, 8 chapters, 16 lessons &amp; PDF materials, 24 questions across 3 types, 4
 * published exams, 48 graded submissions, mastery records, learning progress, and materialised
 * {@code exam_analytics_summary} rows.
 */
@Component
@Order(2)
@ConditionalOnProperty(name = "app.seed.enabled", havingValue = "true", matchIfMissing = true)
public class DemoRichDataSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoRichDataSeeder.class);

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final TransactionTemplate transaction;

    public DemoRichDataSeeder(
            final JdbcTemplate jdbc,
            final PasswordEncoder passwordEncoder,
            final TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.transaction = transaction;
    }

    @Override
    public void run(final String... args) {
        try {
            transaction.executeWithoutResult(
                    status -> {
                        cleanupLegacyUniversityDemo();
                        seedAdditionalAccounts();

                        final Long t1 = userId("teacher1");
                        final Long t2 = userId("teacher2");
                        final Long t3 = userId("teacher3");

                        final Long toanId =
                                ensureSubject(
                                        "TOAN",
                                        "Toán học THPT",
                                        "Giải tích, Hàm số, Mũ - Logarit, Tích phân & Hình học Oxyz ôn thi THPT Quốc gia.");
                        final Long lyId =
                                ensureSubject(
                                        "VATLY",
                                        "Vật lý 12 THPT",
                                        "Dao động cơ, Sóng cơ, Dòng điện xoay chiều, Sóng ánh sáng & Lượng tử ánh sáng.");
                        final Long hoaId =
                                ensureSubject(
                                        "HOA",
                                        "Hóa học THPT",
                                        "Este - Lipit, Cacbohidrat, Amin - Polime và Đại cương Kim loại ôn thi Đại học.");
                        final Long anhId =
                                ensureSubject(
                                        "ANH",
                                        "Tiếng Anh THPT",
                                        "Ngữ pháp trọng tâm, Phối hợp thì, Câu điều kiện, Cụm động từ và Đọc hiểu THPT.");

                        final Map<String, Long> nodes =
                                seedNodesAndPrerequisites(toanId, lyId, hoaId, anhId);

                        final Long cToan =
                                ensureCourse(
                                        toanId,
                                        t1,
                                        "Toán 12 — Chinh phục 9+ THPT Quốc gia",
                                        "Hệ thống toàn bộ chuyên đề Giải tích và Hình học Oxyz từ cơ bản đến vận dụng cao.");
                        final Long cLy =
                                ensureCourse(
                                        lyId,
                                        t2,
                                        "Vật lý 12 — Luyện thi Chuyên sâu (Dao động, Sóng & Điện)",
                                        "Tổng ôn công thức trọng tâm và bài tập trắc nghiệm Vật lý 12 thi Đại học.");
                        final Long cHoa =
                                ensureCourse(
                                        hoaId,
                                        t3,
                                        "Hóa học THPT — Tổng ôn Hữu cơ & Vô cơ",
                                        "Chuyên đề Este - Lipit, Cacbohidrat, Amin và Đại cương Kim loại.");
                        final Long cAnh =
                                ensureCourse(
                                        anhId,
                                        t1,
                                        "Tiếng Anh THPT — Ngữ pháp & Đọc hiểu Đạt điểm cao",
                                        "Nắm chắc các thì, câu điều kiện, mệnh đề quan hệ, cụm động từ và kỹ năng đọc hiểu.");

                        seedCurricula(cToan, cLy, cHoa, cAnh, nodes);
                        final Map<String, Long> qVersions = seedQuestions(t1, t2, t3, nodes);

                        final Long eToan =
                                ensureExam(
                                        cToan,
                                        "Đề thi thử THPT Quốc gia — Môn Toán (Lần 1)",
                                        90,
                                        5);
                        final Long eLy =
                                ensureExam(
                                        cLy,
                                        "Đề kiểm tra Chuyên đề Vật lý 12 — Học kỳ I",
                                        50,
                                        5);
                        final Long eHoa =
                                ensureExam(
                                        cHoa,
                                        "Đề tổng ôn Hóa học THPT — Hữu cơ & Kim loại",
                                        50,
                                        5);
                        final Long eAnh =
                                ensureExam(
                                        cAnh,
                                        "Đề luyện thi THPT Quốc gia — Tiếng Anh (Mã đề 101)",
                                        60,
                                        5);

                        attachExamQuestions(eToan, qVersions, "toan_1", "toan_2", "toan_3", "toan_4", "toan_5", "toan_6");
                        attachExamQuestions(eLy, qVersions, "ly_1", "ly_2", "ly_3", "ly_4", "ly_5", "ly_6");
                        attachExamQuestions(eHoa, qVersions, "hoa_1", "hoa_2", "hoa_3", "hoa_4", "hoa_5", "hoa_6");
                        attachExamQuestions(eAnh, qVersions, "anh_1", "anh_2", "anh_3", "anh_4", "anh_5", "anh_6");

                        seedSubmissionsAndSummaries(
                                List.of(eToan, eLy, eHoa, eAnh),
                                Map.of(
                                        eToan, cToan,
                                        eLy, cLy,
                                        eHoa, cHoa,
                                        eAnh, cAnh));

                        seedStudentMasteryAndProgress(nodes, cToan, cLy, cHoa, cAnh);
                    });
            log.info("DemoRichDataSeeder hoàn tất đồng bộ dữ liệu mẫu THPT.");
        } catch (final RuntimeException ex) {
            log.error("DemoRichDataSeeder gặp lỗi: {}", ex.getMessage(), ex);
        }
    }

    /* ------------------------------------------------------------------ */
    /*  One-time Cleanup of Legacy University Demo Seed                    */
    /* ------------------------------------------------------------------ */

    private void cleanupLegacyUniversityDemo() {
        // Delete any course not belonging to the 4 THPT subjects (TOAN, VATLY, HOA, ANH)
        final List<Long> legacyCourseIds =
                jdbc.queryForList(
                        "SELECT c.course_id FROM courses c "
                                + "JOIN subjects s ON s.subject_id = c.subject_id "
                                + "WHERE s.subject_code NOT IN ('TOAN', 'VATLY', 'HOA', 'ANH')",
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

        // Delete any knowledge node not belonging to the 4 THPT subjects
        final List<Long> legacyNodeIds =
                jdbc.queryForList(
                        "SELECT kn.node_id FROM knowledge_nodes kn "
                                + "JOIN subjects s ON s.subject_id = kn.subject_id "
                                + "WHERE s.subject_code NOT IN ('TOAN', 'VATLY', 'HOA', 'ANH')",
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

        jdbc.update("DELETE FROM subjects WHERE subject_code NOT IN ('TOAN', 'VATLY', 'HOA', 'ANH')");
    }

    private static String joinIds(final List<Long> ids) {
        return ids.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    /* ------------------------------------------------------------------ */
    /*  Accounts                                                           */
    /* ------------------------------------------------------------------ */

    private void seedAdditionalAccounts() {
        ensureUser("teacher3", "le.cuong@elearning.edu.vn", "ThS. Lê Mạnh Cường", "123456", 2);
        ensureUser("student6", "hs.tuan@elearning.edu.vn", "Hoàng Anh Tuấn", "123456", 3);
        ensureUser("student7", "hs.thao@elearning.edu.vn", "Ngô Phương Thảo", "123456", 3);
        ensureUser("student8", "hs.duc@elearning.edu.vn", "Bùi Minh Đức", "123456", 3);
        ensureUser("student9", "hs.trang@elearning.edu.vn", "Đỗ Thu Trang", "123456", 3);
        ensureUser("student10", "hs.hung@elearning.edu.vn", "Phan Quang Hùng", "123456", 3);
        ensureUser("student11", "hs.mai@elearning.edu.vn", "Lý Ngọc Mai", "123456", 3);
        ensureUser("student12", "hs.khanh@elearning.edu.vn", "Trịnh Gia Khánh", "123456", 3);
    }

    private void ensureUser(
            final String username,
            final String email,
            final String fullName,
            final String rawPassword,
            final int roleId) {
        Long uid = findLong("SELECT user_id FROM users WHERE username = ?", username);
        if (uid == null) {
            final KeyHolder kh = new GeneratedKeyHolder();
            jdbc.update(
                    con -> {
                        final PreparedStatement ps =
                                con.prepareStatement(
                                        "INSERT INTO users (username, email, password_hash, full_name, is_active, is_deleted) "
                                                + "VALUES (?,?,?,?,1,0)",
                                        Statement.RETURN_GENERATED_KEYS);
                        ps.setString(1, username);
                        ps.setString(2, email);
                        ps.setString(3, passwordEncoder.encode(rawPassword));
                        ps.setString(4, fullName);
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
                        roleId);
        if (hasRole == null || hasRole == 0L) {
            jdbc.update("INSERT INTO user_roles (user_id, role_id) VALUES (?,?)", uid, roleId);
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Subjects & Knowledge Graph                                         */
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

    private Map<String, Long> seedNodesAndPrerequisites(
            final Long toanId, final Long lyId, final Long hoaId, final Long anhId) {
        final Map<String, Long> map = new LinkedHashMap<>();

        // Toán học THPT
        map.put("toan_hamso", ensureNode(toanId, "Khảo sát Hàm số & Đạo hàm", "Tính đơn điệu, cực trị, tiệm cận và GTLN-GTNN"));
        map.put("toan_mulog", ensureNode(toanId, "Hàm số Mũ & Logarit", "Công thức logarit, phương trình và bất phương trình mũ"));
        map.put("toan_tichphan", ensureNode(toanId, "Nguyên hàm & Tích phân", "Bảng nguyên hàm cơ bản, tích phân từng phần và ứng dụng"));
        map.put("toan_oxyz", ensureNode(toanId, "Hình học Không gian Oxyz", "Tọa độ vectơ, phương trình mặt phẳng, đường thẳng và mặt cầu"));
        ensurePrereq(map.get("toan_hamso"), map.get("toan_mulog"));
        ensurePrereq(map.get("toan_mulog"), map.get("toan_tichphan"));
        ensurePrereq(map.get("toan_tichphan"), map.get("toan_oxyz"));

        // Vật lý 12 THPT
        map.put("ly_daodong", ensureNode(lyId, "Dao động điều hòa & Con lắc", "Li độ, vận tốc, gia tốc, con lắc lò xo và con lắc đơn"));
        map.put("ly_songco", ensureNode(lyId, "Sóng cơ & Giao thoa sóng", "Bước sóng, giao thoa hai nguồn cùng pha và sóng dừng"));
        map.put("ly_dienxc", ensureNode(lyId, "Dòng điện xoay chiều RLC", "Tổng trở, độ lệch pha, cộng hưởng điện và công suất"));
        map.put("ly_quang", ensureNode(lyId, "Sóng ánh sáng & Lượng tử", "Giao thoa khe Y-âng, quang điện ngoài và mẫu nguyên tử Bo"));
        ensurePrereq(map.get("ly_daodong"), map.get("ly_songco"));
        ensurePrereq(map.get("ly_songco"), map.get("ly_dienxc"));
        ensurePrereq(map.get("ly_dienxc"), map.get("ly_quang"));

        // Hóa học THPT
        map.put("hoa_este", ensureNode(hoaId, "Este - Lipit & Xà phòng hóa", "Danh pháp, phản ứng thủy phân trong NaOH và chất béo"));
        map.put("hoa_carb", ensureNode(hoaId, "Cacbohidrat (Glucozo - Tinh bột)", "Phản ứng tráng bạc, thủy phân saccarozo và xenlulozo"));
        map.put("hoa_amin", ensureNode(hoaId, "Amin, Amino axit & Polime", "Tính bazơ của amin, lưỡng tính của amino axit và trùng hợp"));
        map.put("hoa_kimloai", ensureNode(hoaId, "Đại cương Kim loại & Điện hóa", "Dãy điện hóa, ăn mòn điện hóa và điều chế kim loại"));
        ensurePrereq(map.get("hoa_este"), map.get("hoa_carb"));
        ensurePrereq(map.get("hoa_carb"), map.get("hoa_amin"));
        ensurePrereq(map.get("hoa_amin"), map.get("hoa_kimloai"));

        // Tiếng Anh THPT
        map.put("anh_thi", ensureNode(anhId, "Các thì & Sự phối hợp thì", "Thì quá khứ tiếp diễn, hiện tại hoàn thành và quá khứ hoàn thành"));
        map.put("anh_dk", ensureNode(anhId, "Câu điều kiện & Đảo ngữ", "Câu điều kiện loại 1, 2, 3, hỗn hợp và cấu trúc đảo ngữ"));
        map.put("anh_mdqh", ensureNode(anhId, "Mệnh đề quan hệ & Rút gọn", "Who, Whom, Which, That và rút gọn V-ing / V3-ed / to-V"));
        map.put("anh_phrasal", ensureNode(anhId, "Cụm động từ & Đọc hiểu THPT", "Phrasal verbs, Collocations thường gặp và kỹ năng đọc hiểu"));
        ensurePrereq(map.get("anh_thi"), map.get("anh_dk"));
        ensurePrereq(map.get("anh_dk"), map.get("anh_mdqh"));
        ensurePrereq(map.get("anh_mdqh"), map.get("anh_phrasal"));

        return map;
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

    /* ------------------------------------------------------------------ */
    /*  Courses & Curricula                                                */
    /* ------------------------------------------------------------------ */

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

    private void seedCurricula(
            final Long cToan,
            final Long cLy,
            final Long cHoa,
            final Long cAnh,
            final Map<String, Long> nodes) {
        // Course 1: Toán
        final Long chToan1 = ensureChapter(cToan, "Chương 1: Hàm số, Đạo hàm & Mũ - Logarit", 1);
        final Long lToan1 = ensureLesson(chToan1, "Bài 1.1: Tính đơn điệu, Cực trị & Tiệm cận hàm số", 1, nodes.get("toan_hamso"));
        ensureMaterial(lToan1, "PDF", "Tài liệu chuyên đề Toán THPT (PDF)", "/uploads/materials/toan_thpt.pdf", null, 12,
                "Hàm số đồng biến khi f'(x) >= 0 và nghịch biến khi f'(x) <= 0 trên khoảng K.");
        final Long lToan2 = ensureLesson(chToan1, "Bài 1.2: Công thức Logarit & Phương trình Mũ", 2, nodes.get("toan_mulog"));
        ensureMaterial(lToan2, "PDF", "Tóm tắt công thức Mũ & Logarit", null, null, null,
                "### Công thức trọng tâm\n- `log_a(b*c) = log_a(b) + log_a(c)`\n- `log_a(b^alpha) = alpha * log_a(b)`\n- Đổi cơ số: `log_a(b) = ln(b)/ln(a)`.");

        final Long chToan2 = ensureChapter(cToan, "Chương 2: Nguyên hàm, Tích phân & Hình học Oxyz", 2);
        final Long lToan3 = ensureLesson(chToan2, "Bài 2.1: Nguyên hàm cơ bản & Ứng dụng Tích phân", 1, nodes.get("toan_tichphan"));
        ensureMaterial(lToan3, "PDF", "Bảng nguyên hàm & Công thức diện tích", null, null, null,
                "Diện tích hình phẳng giới hạn bởi y = f(x) và y = g(x) trên [a, b] là tích phân của |f(x) - g(x)|.");
        final Long lToan4 = ensureLesson(chToan2, "Bài 2.2: Phương trình Mặt phẳng & Đường thẳng Oxyz", 2, nodes.get("toan_oxyz"));
        ensureMaterial(lToan4, "PDF", "Hệ tọa độ Oxyz trọng tâm", null, null, null,
                "Mặt phẳng `Ax + By + Cz + D = 0` có vectơ pháp tuyến `n = (A, B, C)`.");

        // Course 2: Vật lý
        final Long chLy1 = ensureChapter(cLy, "Chương 1: Dao động cơ & Sóng cơ", 1);
        final Long lLy1 = ensureLesson(chLy1, "Bài 1.1: Dao động điều hòa, Vận tốc & Gia tốc", 1, nodes.get("ly_daodong"));
        ensureMaterial(lLy1, "PDF", "Tài liệu chuyên đề Vật lý 12 (PDF)", "/uploads/materials/vat_ly_thpt.pdf", null, 14,
                "Phương trình li độ x = A*cos(omega*t + phi); gia tốc a = -omega^2 * x ngược pha với li độ.");
        final Long lLy2 = ensureLesson(chLy1, "Bài 1.2: Giao thoa sóng cơ & Sóng dừng", 2, nodes.get("ly_songco"));
        ensureMaterial(lLy2, "PDF", "Công thức Giao thoa & Sóng dừng", null, null, null,
                "### Hai nguồn cùng pha\n- Cực đại giao thoa: `d2 - d1 = k * lambda`\n- Sóng dừng 2 đầu cố định: `l = k * lambda / 2`.");

        final Long chLy2 = ensureChapter(cLy, "Chương 2: Điện xoay chiều & Sóng ánh sáng", 2);
        final Long lLy3 = ensureLesson(chLy2, "Bài 2.1: Mạch RLC nối tiếp & Cộng hưởng điện", 1, nodes.get("ly_dienxc"));
        ensureMaterial(lLy3, "PDF", "Tổng trở & Hiện tượng Cộng hưởng", null, null, null,
                "Cộng hưởng điện xảy ra khi `Z_L = Z_C` (`omega^2 * L * C = 1`), khi đó `I_max = U / R` và `cos(phi) = 1`.");
        final Long lLy4 = ensureLesson(chLy2, "Bài 2.2: Giao thoa khe Y-âng & Lượng tử ánh sáng", 2, nodes.get("ly_quang"));
        ensureMaterial(lLy4, "PDF", "Khoảng vân Y-âng & Năng lượng Photon", null, null, null,
                "Khoảng vân `i = lambda * D / a`; năng lượng photon `epsilon = h * c / lambda`.");

        // Course 3: Hóa học
        final Long chHoa1 = ensureChapter(cHoa, "Chương 1: Este - Lipit & Cacbohidrat", 1);
        final Long lHoa1 = ensureLesson(chHoa1, "Bài 1.1: Este no đơn chức & Phản ứng Xà phòng hóa", 1, nodes.get("hoa_este"));
        ensureMaterial(lHoa1, "PDF", "Tài liệu chuyên đề Hóa học THPT (PDF)", "/uploads/materials/hoa_hoc_thpt.pdf", null, 12,
                "Este no, đơn chức, mạch hở có công thức chung C_nH_{2n}O_2 (n >= 2).");
        final Long lHoa2 = ensureLesson(chHoa1, "Bài 1.2: Glucozo, Saccarozo & Thủy phân Tinh bột", 2, nodes.get("hoa_carb"));
        ensureMaterial(lHoa2, "PDF", "Phản ứng đặc trưng của Cacbohidrat", null, null, null,
                "Glucozo và Fructozo đều tham gia phản ứng tráng bạc tạo 2Ag; Saccarozo không tráng bạc.");

        final Long chHoa2 = ensureChapter(cHoa, "Chương 2: Amin - Polime & Đại cương Kim loại", 2);
        final Long lHoa3 = ensureLesson(chHoa2, "Bài 2.1: Amin, Amino axit & Phản ứng trùng hợp", 1, nodes.get("hoa_amin"));
        ensureMaterial(lHoa3, "PDF", "Tính chất bazơ của Amin & Lưỡng tính Amino axit", null, null, null,
                "Amino axit chứa đồng thời nhóm `-NH2` và `-COOH` nên tác dụng được với cả axit và bazơ.");
        final Long lHoa4 = ensureLesson(chHoa2, "Bài 2.2: Dãy điện hóa & Ăn mòn điện hóa kim loại", 2, nodes.get("hoa_kimloai"));
        ensureMaterial(lHoa4, "PDF", "Điều kiện ăn mòn điện hóa & Nhiệt luyện", null, null, null,
                "Ăn mòn điện hóa xảy ra khi có 2 điện cực khác bản chất tiếp xúc nhau trong dung dịch chất điện li.");

        // Course 4: Tiếng Anh
        final Long chAnh1 = ensureChapter(cAnh, "Chương 1: Các thì, Câu điều kiện & Mệnh đề quan hệ", 1);
        final Long lAnh1 = ensureLesson(chAnh1, "Bài 1.1: Phối hợp thì & Câu điều kiện loại 1, 2, 3", 1, nodes.get("anh_thi"));
        ensureMaterial(lAnh1, "PDF", "Tài liệu chuyên đề Tiếng Anh THPT (PDF)", "/uploads/materials/tieng_anh_thpt.pdf", null, 12,
                "Past Continuous + when + Past Simple; By the time + Past Simple, Past Perfect.");
        final Long lAnh2 = ensureLesson(chAnh1, "Bài 1.2: Đảo ngữ câu điều kiện & Rút gọn mệnh đề", 2, nodes.get("anh_dk"));
        ensureMaterial(lAnh2, "PDF", "Cấu trúc Đảo ngữ trọng tâm", null, null, null,
                "Đảo ngữ điều kiện loại 3: `Had + S + (not) + V3/ed, S + would have + V3/ed`.");

        final Long chAnh2 = ensureChapter(cAnh, "Chương 2: Mệnh đề quan hệ, Phrasal Verbs & Đọc hiểu", 2);
        final Long lAnh3 = ensureLesson(chAnh2, "Bài 2.1: Mệnh đề quan hệ & Rút gọn V-ing / V3-ed", 1, nodes.get("anh_mdqh"));
        ensureMaterial(lAnh3, "PDF", "Quy tắc rút gọn Mệnh đề quan hệ", null, null, null,
                "Rút gọn chủ động dùng `V-ing`; rút gọn bị động dùng `V3/ed`; sau số thứ tự dùng `to-V`.");
        final Long lAnh4 = ensureLesson(chAnh2, "Bài 2.2: Phrasal Verbs, Collocations & Kỹ năng Đọc hiểu", 2, nodes.get("anh_phrasal"));
        ensureMaterial(lAnh4, "PDF", "Tổng hợp Phrasal Verbs hay ra thi", null, null, null,
                "`put off` = delay; `look forward to + V-ing`; `turn down` = reject; `take after` = resemble.");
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

    /* ------------------------------------------------------------------ */
    /*  Question Bank (24 THPT questions across 3 types)                   */
    /* ------------------------------------------------------------------ */

    private Map<String, Long> seedQuestions(
            final Long t1, final Long t2, final Long t3, final Map<String, Long> nodes) {
        final Map<String, Long> qv = new LinkedHashMap<>();

        // Toán học (6)
        qv.put("toan_1", ensureMcq(nodes.get("toan_hamso"), t1, 1,
                "Hàm số y = x^3 - 3x + 1 đạt cực tiểu tại điểm nào sau đây?",
                "[{\"id\":\"a\",\"text\":\"x = -1\"},{\"id\":\"b\",\"text\":\"x = 1\"},{\"id\":\"c\",\"text\":\"x = 0\"},{\"id\":\"d\",\"text\":\"x = 2\"}]",
                "[\"b\"]"));
        qv.put("toan_2", ensureMcq(nodes.get("toan_mulog"), t1, 1,
                "Với a là số thực dương tùy ý, giá trị của log_2(8a) bằng bao nhiêu?",
                "[{\"id\":\"a\",\"text\":\"3 + log_2(a)\"},{\"id\":\"b\",\"text\":\"3 * log_2(a)\"},{\"id\":\"c\",\"text\":\"8 + log_2(a)\"},{\"id\":\"d\",\"text\":\"1 + 3*log_2(a)\"}]",
                "[\"a\"]"));
        qv.put("toan_3", ensureFib(nodes.get("toan_tichphan"), t1, 2,
                "Giá trị của tích phân từ 0 đến 2 của hàm số f(x) = 3x^2 dx bằng {{b1}}.",
                "{\"b1\":[\"8\"]}"));
        qv.put("toan_4", ensureOrdering(nodes.get("toan_hamso"), t1, 2,
                "Sắp xếp đúng thứ tự các bước khảo sát sự biến thiên của hàm số:",
                "[{\"id\":\"s1\",\"text\":\"Tìm tập xác định của hàm số\"},{\"id\":\"s2\",\"text\":\"Tính đạo hàm f'(x) và tìm nghiệm f'(x) = 0\"},{\"id\":\"s3\",\"text\":\"Lập bảng biến thiên và kết luận khoảng đơn điệu, cực trị\"}]",
                "[\"s1\",\"s2\",\"s3\"]"));
        qv.put("toan_5", ensureMcq(nodes.get("toan_oxyz"), t1, 2,
                "Trong không gian Oxyz, vectơ pháp tuyến của mặt phẳng (P): 2x - y + 3z - 5 = 0 là:",
                "[{\"id\":\"a\",\"text\":\"(2; 1; 3)\"},{\"id\":\"b\",\"text\":\"(2; -1; 3)\"},{\"id\":\"c\",\"text\":\"(-2; -1; 3)\"},{\"id\":\"d\",\"text\":\"(2; -1; -5)\"}]",
                "[\"b\"]"));
        qv.put("toan_6", ensureMcq(nodes.get("toan_mulog"), t1, 2,
                "Tập nghiệm của phương trình 2^(x+1) = 16 là:",
                "[{\"id\":\"a\",\"text\":\"x = 2\"},{\"id\":\"b\",\"text\":\"x = 3\"},{\"id\":\"c\",\"text\":\"x = 4\"},{\"id\":\"d\",\"text\":\"x = 7\"}]",
                "[\"b\"]"));

        // Vật lý 12 (6)
        qv.put("ly_1", ensureMcq(nodes.get("ly_daodong"), t2, 1,
                "Trong dao động điều hòa x = A*cos(omega*t + phi), gia tốc luôn biến thiên như thế nào so với li độ?",
                "[{\"id\":\"a\",\"text\":\"Cùng pha\"},{\"id\":\"b\",\"text\":\"Ngược pha\"},{\"id\":\"c\",\"text\":\"Sớm pha pi/2\"},{\"id\":\"d\",\"text\":\"Trễ pha pi/2\"}]",
                "[\"b\"]"));
        qv.put("ly_2", ensureMcq(nodes.get("ly_dienxc"), t2, 2,
                "Mạch điện xoay chiều RLC nối tiếp xảy ra hiện tượng cộng hưởng khi nào?",
                "[{\"id\":\"a\",\"text\":\"Z_L = R\"},{\"id\":\"b\",\"text\":\"Z_L = Z_C\"},{\"id\":\"c\",\"text\":\"Z_C = R\"},{\"id\":\"d\",\"text\":\"Z_L > Z_C\"}]",
                "[\"b\"]"));
        qv.put("ly_3", ensureFib(nodes.get("ly_songco"), t2, 2,
                "Một sóng cơ có tần số 50 Hz và tốc độ truyền sóng 200 m/s thì bước sóng bằng {{b1}} mét.",
                "{\"b1\":[\"4\"]}"));
        qv.put("ly_4", ensureOrdering(nodes.get("ly_quang"), t2, 2,
                "Sắp xếp các bức xạ sau theo thứ tự bước sóng tăng dần:",
                "[{\"id\":\"b1\",\"text\":\"Tia X\"},{\"id\":\"b2\",\"text\":\"Ánh sáng tím\"},{\"id\":\"b3\",\"text\":\"Tia hồng ngoại\"}]",
                "[\"b1\",\"b2\",\"b3\"]"));
        qv.put("ly_5", ensureMcq(nodes.get("ly_quang"), t2, 2,
                "Trong thí nghiệm giao thoa ánh sáng Y-âng, khoảng vân i được tính theo công thức nào?",
                "[{\"id\":\"a\",\"text\":\"i = lambda * a / D\"},{\"id\":\"b\",\"text\":\"i = lambda * D / a\"},{\"id\":\"c\",\"text\":\"i = a * D / lambda\"},{\"id\":\"d\",\"text\":\"i = 2 * lambda * D / a\"}]",
                "[\"b\"]"));
        qv.put("ly_6", ensureMcq(nodes.get("ly_daodong"), t2, 1,
                "Chu kì dao động nhỏ của con lắc đơn chiều dài l tại nơi có gia tốc trọng trường g là:",
                "[{\"id\":\"a\",\"text\":\"T = 2*pi * sqrt(g/l)\"},{\"id\":\"b\",\"text\":\"T = 2*pi * sqrt(l/g)\"},{\"id\":\"c\",\"text\":\"T = (1/2*pi) * sqrt(l/g)\"},{\"id\":\"d\",\"text\":\"T = pi * sqrt(l/g)\"}]",
                "[\"b\"]"));

        // Hóa học (6)
        qv.put("hoa_1", ensureMcq(nodes.get("hoa_este"), t3, 1,
                "Công thức tổng quát của este no, đơn chức, mạch hở là:",
                "[{\"id\":\"a\",\"text\":\"C_nH_{2n}O_2 (n >= 2)\"},{\"id\":\"b\",\"text\":\"C_nH_{2n+2}O_2 (n >= 2)\"},{\"id\":\"c\",\"text\":\"C_nH_{2n-2}O_2 (n >= 2)\"},{\"id\":\"d\",\"text\":\"C_nH_{2n}O (n >= 1)\"}]",
                "[\"a\"]"));
        qv.put("hoa_2", ensureMcq(nodes.get("hoa_carb"), t3, 1,
                "Cacbohidrat nào sau đây KHÔNG tham gia phản ứng tráng bạc?",
                "[{\"id\":\"a\",\"text\":\"Glucozo\"},{\"id\":\"b\",\"text\":\"Fructozo\"},{\"id\":\"c\",\"text\":\"Saccarozo\"},{\"id\":\"d\",\"text\":\"Mantozo\"}]",
                "[\"c\"]"));
        qv.put("hoa_3", ensureFib(nodes.get("hoa_este"), t3, 2,
                "Thủy phân hoàn toàn 1 mol etyl axetat (CH3COOC2H5) bằng dung dịch NaOH thu được {{b1}} mol natri axetat.",
                "{\"b1\":[\"1\"]}"));
        qv.put("hoa_4", ensureOrdering(nodes.get("hoa_kimloai"), t3, 2,
                "Sắp xếp các kim loại sau theo chiều tính khử giảm dần (từ mạnh đến yếu):",
                "[{\"id\":\"k1\",\"text\":\"Natri (Na)\"},{\"id\":\"k2\",\"text\":\"Sắt (Fe)\"},{\"id\":\"k3\",\"text\":\"Bạc (Ag)\"}]",
                "[\"k1\",\"k2\",\"k3\"]"));
        qv.put("hoa_5", ensureMcq(nodes.get("hoa_amin"), t3, 2,
                "Chất nào sau đây tác dụng với nước brom tạo kết tủa trắng?",
                "[{\"id\":\"a\",\"text\":\"Metylamin\"},{\"id\":\"b\",\"text\":\"Anilin\"},{\"id\":\"c\",\"text\":\"Glyxin\"},{\"id\":\"d\",\"text\":\"Alanin\"}]",
                "[\"b\"]"));
        qv.put("hoa_6", ensureMcq(nodes.get("hoa_kimloai"), t3, 2,
                "Kim loại nào sau đây có thể điều chế bằng phương pháp nhiệt luyện dùng khí CO khử oxit?",
                "[{\"id\":\"a\",\"text\":\"Na\"},{\"id\":\"b\",\"text\":\"Mg\"},{\"id\":\"c\",\"text\":\"Fe\"},{\"id\":\"d\",\"text\":\"Al\"}]",
                "[\"c\"]"));

        // Tiếng Anh (6)
        qv.put("anh_1", ensureMcq(nodes.get("anh_thi"), t1, 1,
                "When I arrived at the station last night, the train ______ already ______.",
                "[{\"id\":\"a\",\"text\":\"has / left\"},{\"id\":\"b\",\"text\":\"had / left\"},{\"id\":\"c\",\"text\":\"was / leaving\"},{\"id\":\"d\",\"text\":\"is / leaving\"}]",
                "[\"b\"]"));
        qv.put("anh_2", ensureMcq(nodes.get("anh_dk"), t1, 2,
                "______ you studied harder for the entrance exam, you would have passed with flying colors.",
                "[{\"id\":\"a\",\"text\":\"If\"},{\"id\":\"b\",\"text\":\"Were\"},{\"id\":\"c\",\"text\":\"Had\"},{\"id\":\"d\",\"text\":\"Should\"}]",
                "[\"c\"]"));
        qv.put("anh_3", ensureFib(nodes.get("anh_phrasal"), t1, 2,
                "Điền giới từ thích hợp vào cụm từ sau: I am really looking forward {{b1}} hearing from you soon.",
                "{\"b1\":[\"to\"]}"));
        qv.put("anh_4", ensureOrdering(nodes.get("anh_mdqh"), t1, 2,
                "Sắp xếp các cụm từ sau để tạo thành câu hoàn chỉnh đúng ngữ pháp:",
                "[{\"id\":\"w1\",\"text\":\"The book\"},{\"id\":\"w2\",\"text\":\"that I bought yesterday\"},{\"id\":\"w3\",\"text\":\"is very useful for my exam.\"}]",
                "[\"w1\",\"w2\",\"w3\"]"));
        qv.put("anh_5", ensureMcq(nodes.get("anh_phrasal"), t1, 2,
                "Due to the heavy rain, the school had to ______ the outdoor football match until next week.",
                "[{\"id\":\"a\",\"text\":\"put off\"},{\"id\":\"b\",\"text\":\"put out\"},{\"id\":\"c\",\"text\":\"turn on\"},{\"id\":\"d\",\"text\":\"take after\"}]",
                "[\"a\"]"));
        qv.put("anh_6", ensureMcq(nodes.get("anh_mdqh"), t1, 2,
                "The students ______ in the library right now are preparing for the national exam.",
                "[{\"id\":\"a\",\"text\":\"studied\"},{\"id\":\"b\",\"text\":\"studying\"},{\"id\":\"c\",\"text\":\"to study\"},{\"id\":\"d\",\"text\":\"study\"}]",
                "[\"b\"]"));

        return qv;
    }

    private Long ensureMcq(
            final Long nodeId,
            final Long authorId,
            final int difficultyId,
            final String prompt,
            final String optionsJson,
            final String correctIdsJson) {
        final String content =
                String.format("{\"prompt\":%s,\"options\":%s}", jsonString(prompt), optionsJson);
        final String solution = String.format("{\"correctOptionIds\":%s}", correctIdsJson);
        return ensureQuestionAndVersion(nodeId, authorId, difficultyId, "MULTIPLE_CHOICE", content, solution);
    }

    private Long ensureFib(
            final Long nodeId,
            final Long authorId,
            final int difficultyId,
            final String prompt,
            final String acceptedJson) {
        final String content =
                String.format(
                        "{\"prompt\":%s,\"blanks\":[{\"id\":\"b1\",\"placeholder\":\"Nhập câu trả lời\"}]}",
                        jsonString(prompt));
        final String solution = String.format("{\"acceptedAnswers\":%s}", acceptedJson);
        return ensureQuestionAndVersion(nodeId, authorId, difficultyId, "FILL_IN_BLANK", content, solution);
    }

    private Long ensureOrdering(
            final Long nodeId,
            final Long authorId,
            final int difficultyId,
            final String prompt,
            final String itemsJson,
            final String correctOrderJson) {
        final String content =
                String.format("{\"prompt\":%s,\"items\":%s}", jsonString(prompt), itemsJson);
        final String solution = String.format("{\"correctOrder\":%s}", correctOrderJson);
        return ensureQuestionAndVersion(nodeId, authorId, difficultyId, "ORDERING", content, solution);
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

    /* ------------------------------------------------------------------ */
    /*  Exams, Submissions & Materialised Analytics                        */
    /* ------------------------------------------------------------------ */

    private Long ensureExam(
            final Long courseId,
            final String title,
            final int durationMinutes,
            final int maxAttempts) {
        final Long existing =
                findLong("SELECT exam_id FROM exams WHERE course_id = ? AND title = ? AND is_deleted = 0", courseId, title);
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

    private void attachExamQuestions(
            final Long examId, final Map<String, Long> qVersions, final String... keys) {
        // Deduplicate if previous restarts attached duplicate versions for the same order_index
        final Long totalEq =
                jdbc.queryForObject(
                        "SELECT COUNT(*) FROM exam_questions WHERE exam_id = ?",
                        Long.class,
                        examId);
        if (totalEq != null && totalEq > keys.length) {
            jdbc.update(
                    "DELETE FROM submission_answers WHERE submission_id IN "
                            + "(SELECT submission_id FROM exam_submissions WHERE exam_id = ? AND submitted_at IS NULL)",
                    examId);
            jdbc.update(
                    "DELETE FROM exam_submissions WHERE exam_id = ? AND submitted_at IS NULL",
                    examId);
            jdbc.update("DELETE FROM exam_questions WHERE exam_id = ?", examId);
        }
        for (int i = 0; i < keys.length; i++) {
            final Long versionId = qVersions.get(keys[i]);
            if (versionId == null) continue;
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
                        new BigDecimal("2.00"),
                        i + 1);
            }
        }
    }

    private void seedSubmissionsAndSummaries(
            final List<Long> examIds, final Map<Long, Long> examCourseMap) {
        final List<String> students =
                List.of(
                        "student1", "student2", "student3", "student4",
                        "student5", "student6", "student7", "student8",
                        "student9", "student10", "student11", "student12");

        // Score patterns (out of 6 questions * 2.0 = 12.0 points) covering all 4 ScoreBuckets
        final int[] correctCounts = {5, 6, 4, 3, 2, 5, 4, 1, 6, 3, 2, 5};
        final int[] tabSwitches = {0, 0, 1, 2, 4, 0, 1, 6, 0, 1, 5, 0};

        for (final Long examId : examIds) {
            final Long existingSubs =
                    jdbc.queryForObject(
                            "SELECT COUNT(*) FROM exam_submissions WHERE exam_id = ?",
                            Long.class,
                            examId);
            if (existingSubs != null && existingSubs >= 8L) {
                ensureSummaryFromSubmissions(examId, examCourseMap.get(examId));
                continue;
            }

            final List<Long> versionIds =
                    jdbc.queryForList(
                            "SELECT version_id FROM exam_questions WHERE exam_id = ? ORDER BY order_index",
                            Long.class,
                            examId);
            if (versionIds.isEmpty()) continue;

            for (int idx = 0; idx < students.size(); idx++) {
                final Long sid = userId(students.get(idx));
                if (sid == null) continue;
                final Long already =
                        jdbc.queryForObject(
                                "SELECT COUNT(*) FROM exam_submissions WHERE exam_id = ? AND student_id = ?",
                                Long.class,
                                examId,
                                sid);
                if (already != null && already > 0L) continue;

                final LocalDateTime started = LocalDateTime.now().minusDays(12 - idx).minusMinutes(25);
                final LocalDateTime submitted = started.plusMinutes(22);
                final int tabs = tabSwitches[idx];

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

                final int rightTarget = Math.min(versionIds.size(), correctCounts[idx]);
                for (int qIdx = 0; qIdx < versionIds.size(); qIdx++) {
                    final boolean isRight = qIdx < rightTarget;
                    jdbc.update(
                            "INSERT INTO submission_answers (submission_id, version_id, student_response, earned_points, is_correct) "
                                    + "VALUES (?,?,?,?,?)",
                            subId,
                            versionIds.get(qIdx),
                            isRight ? "{\"selectedOptionIds\":[\"correct\"]}" : "{\"selectedOptionIds\":[\"wrong\"]}",
                            isRight ? new BigDecimal("2.00") : BigDecimal.ZERO,
                            isRight ? 1 : 0);
                }
            }
            ensureSummaryFromSubmissions(examId, examCourseMap.get(examId));
        }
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

    private void seedStudentMasteryAndProgress(
            final Map<String, Long> nodes,
            final Long cToan,
            final Long cLy,
            final Long cHoa,
            final Long cAnh) {
        final Long sv1 = userId("student1");
        if (sv1 != null) {
            upsertMastery(sv1, nodes.get("toan_hamso"), 92, 3);
            upsertMastery(sv1, nodes.get("toan_mulog"), 85, 2);
            upsertMastery(sv1, nodes.get("toan_tichphan"), 64, 1);

            upsertMastery(sv1, nodes.get("ly_daodong"), 88, 2);
            upsertMastery(sv1, nodes.get("ly_songco"), 72, 1);

            upsertMastery(sv1, nodes.get("hoa_este"), 90, 2);
            upsertMastery(sv1, nodes.get("hoa_carb"), 58, 1);

            upsertMastery(sv1, nodes.get("anh_thi"), 94, 3);
            upsertMastery(sv1, nodes.get("anh_dk"), 82, 2);
        }

        final List<Long> lessons =
                jdbc.queryForList(
                        "SELECT l.lesson_id FROM lessons l JOIN chapters ch ON ch.chapter_id = l.chapter_id "
                                + "WHERE ch.course_id IN (?,?,?,?) AND l.is_deleted = 0 ORDER BY l.lesson_id LIMIT 8",
                        Long.class,
                        cToan,
                        cLy,
                        cHoa,
                        cAnh);
        for (int sIdx = 1; sIdx <= 6; sIdx++) {
            final Long sid = userId("student" + sIdx);
            if (sid == null) continue;
            for (int lIdx = 0; lIdx < lessons.size(); lIdx++) {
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

    private static String jsonString(final String raw) {
        return "\"" + raw.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }
}
