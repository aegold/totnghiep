package com.thesis.elearning.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.modules.auth.entity.Role;
import com.thesis.elearning.modules.auth.entity.User;
import com.thesis.elearning.modules.auth.repository.RoleRepository;
import com.thesis.elearning.modules.auth.repository.UserRepository;
import com.thesis.elearning.modules.course.dto.UpdateProgressRequest;
import com.thesis.elearning.modules.course.entity.Chapter;
import com.thesis.elearning.modules.course.entity.Course;
import com.thesis.elearning.modules.course.entity.LearningProgress;
import com.thesis.elearning.modules.course.entity.Lesson;
import com.thesis.elearning.modules.course.repository.ChapterRepository;
import com.thesis.elearning.modules.course.repository.CourseRepository;
import com.thesis.elearning.modules.course.repository.LessonRepository;
import com.thesis.elearning.modules.course.service.LearningProgressService;
import com.thesis.elearning.modules.exam.entity.Exam;
import com.thesis.elearning.modules.exam.entity.ExamQuestion;
import com.thesis.elearning.modules.exam.repository.ExamQuestionRepository;
import com.thesis.elearning.modules.exam.repository.ExamRepository;
import com.thesis.elearning.modules.knowledge.entity.KnowledgeNode;
import com.thesis.elearning.modules.knowledge.entity.Subject;
import com.thesis.elearning.modules.knowledge.repository.KnowledgeNodeRepository;
import com.thesis.elearning.modules.knowledge.repository.SubjectRepository;
import com.thesis.elearning.modules.question.entity.DifficultyLevel;
import com.thesis.elearning.modules.question.entity.Question;
import com.thesis.elearning.modules.question.entity.QuestionVersion;
import com.thesis.elearning.modules.question.repository.DifficultyLevelRepository;
import com.thesis.elearning.modules.question.repository.QuestionRepository;
import com.thesis.elearning.modules.question.repository.QuestionVersionRepository;
import java.math.BigDecimal;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:ddia_phase1;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE")
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class DdiaPhase1ReliabilityIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private UserRepository userRepository;
    @Autowired private RoleRepository roleRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private SubjectRepository subjectRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private ChapterRepository chapterRepository;
    @Autowired private LessonRepository lessonRepository;
    @Autowired private KnowledgeNodeRepository nodeRepository;
    @Autowired private DifficultyLevelRepository difficultyRepository;
    @Autowired private QuestionRepository questionRepository;
    @Autowired private QuestionVersionRepository versionRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private ExamQuestionRepository examQuestionRepository;
    @Autowired private LearningProgressService progressService;

    private Long studentId;
    private Long courseId;
    private Long lessonId;
    private Long examId;
    private Long versionId;
    private String studentToken;

    @BeforeEach
    void setUp() throws Exception {
        if (examId != null) {
            return;
        }
        final Role teacherRole = roleRepository.findByRoleCode("ROLE_TEACHER").orElseThrow();
        final Role studentRole = roleRepository.findByRoleCode("ROLE_STUDENT").orElseThrow();

        final User teacher = userRepository.save(User.builder()
                .username("ddia_gv")
                .email("ddia_gv@test.local")
                .passwordHash(passwordEncoder.encode("Secret123!"))
                .fullName("Giang vien DDIA")
                .roles(Set.of(teacherRole))
                .build());

        final User student = userRepository.save(User.builder()
                .username("ddia_sv")
                .email("ddia_sv@test.local")
                .passwordHash(passwordEncoder.encode("Secret123!"))
                .fullName("Sinh vien DDIA")
                .roles(Set.of(studentRole))
                .build());
        studentId = student.getUserId();

        final Subject subject = subjectRepository.save(Subject.builder()
                .subjectCode("DDIA101")
                .subjectName("Data Systems")
                .build());

        final Course course = courseRepository.save(Course.builder()
                .subject(subject)
                .teacher(teacher)
                .title("DDIA Course")
                .published(true)
                .build());
        courseId = course.getCourseId();

        final Chapter chapter = chapterRepository.save(Chapter.builder()
                .course(course)
                .title("Ch1")
                .orderIndex(1)
                .build());

        final Lesson lesson = lessonRepository.save(Lesson.builder()
                .chapter(chapter)
                .title("L1")
                .orderIndex(1)
                .build());
        lessonId = lesson.getLessonId();

        final KnowledgeNode node = nodeRepository.save(KnowledgeNode.builder()
                .subject(subject)
                .nodeName("Transactions")
                .build());

        final DifficultyLevel easy = difficultyRepository.save(DifficultyLevel.builder()
                .levelCode("EASY")
                .build());

        final Question question = questionRepository.save(Question.builder()
                .node(node)
                .author(teacher)
                .difficulty(easy)
                .questionType("MULTIPLE_CHOICE")
                .build());

        final QuestionVersion qv = versionRepository.save(QuestionVersion.builder()
                .question(question)
                .versionNumber(1)
                .contentPayload(mapper.readTree("{\"prompt\":\"2+2=?\",\"options\":[{\"id\":\"a\",\"text\":\"4\"},{\"id\":\"b\",\"text\":\"5\"}]}"))
                .solutionPayload(mapper.readTree("{\"correctOptionIds\":[\"a\"]}"))
                .active(true)
                .build());
        versionId = qv.getVersionId();

        final Exam exam = examRepository.save(Exam.builder()
                .course(course)
                .title("DDIA Quiz")
                .durationMinutes(30)
                .maxAttempts(1)
                .published(true)
                .build());
        examId = exam.getExamId();

        examQuestionRepository.save(ExamQuestion.builder()
                .id(new ExamQuestion.PaperItemId(examId, versionId))
                .exam(exam)
                .version(qv)
                .points(new BigDecimal("10.00"))
                .orderIndex(1)
                .build());

        final MvcResult loginRes = mvc.perform(post("/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"ddia_sv\",\"password\":\"Secret123!\"}"))
                .andExpect(status().isOk())
                .andReturn();
        final JsonNode loginJson = mapper.readTree(loginRes.getResponse().getContentAsString());
        studentToken = loginJson.path("data").path("tokens").path("accessToken").asText();
    }

    @Test
    @DisplayName("Idempotency-Key replays exact startExam & submitExam result on network retry")
    void idempotencyReplaysStartAndSubmit() throws Exception {
        final String startKey = UUID.randomUUID().toString();
        final MvcResult start1 = mvc.perform(post("/student/exams/" + examId + "/start")
                        .header("Authorization", "Bearer " + studentToken)
                        .header("X-Idempotency-Key", startKey))
                .andExpect(status().isCreated())
                .andReturn();
        final long subId = mapper.readTree(start1.getResponse().getContentAsString())
                .path("data").path("submissionId").asLong();

        // Retry with same key -> same submissionId
        mvc.perform(post("/student/exams/" + examId + "/start")
                        .header("Authorization", "Bearer " + studentToken)
                        .header("X-Idempotency-Key", startKey))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.submissionId").value(subId));

        final String submitKey = UUID.randomUUID().toString();
        final String submitBody = String.format(
                "{\"submissionId\":%d,\"answers\":[{\"versionId\":%d,\"studentResponse\":{\"selectedOptionIds\":[\"a\"]}}],\"tabSwitchCount\":0}",
                subId, versionId);

        final MvcResult submit1 = mvc.perform(post("/student/exams/" + examId + "/submit")
                        .header("Authorization", "Bearer " + studentToken)
                        .header("X-Idempotency-Key", submitKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(submitBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.submissionId").value(subId))
                .andExpect(jsonPath("$.data.maxScore").value(10.0))
                .andReturn();
        final String firstSubmittedAt = mapper.readTree(submit1.getResponse().getContentAsString())
                .path("data").path("submittedAt").asText();

        // Retry submit with same key -> returns exact 200 with identical submittedAt instead of 409
        mvc.perform(post("/student/exams/" + examId + "/submit")
                        .header("Authorization", "Bearer " + studentToken)
                        .header("X-Idempotency-Key", submitKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(submitBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.submissionId").value(subId))
                .andExpect(jsonPath("$.data.maxScore").value(10.0))
                .andExpect(jsonPath("$.data.submittedAt").value(firstSubmittedAt));
    }

    @Test
    @DisplayName("Optimistic locking (@Version) rejects stale concurrent update on Course")
    void optimisticLockPreventsLostUpdate() {
        final Course copyA = courseRepository.findById(courseId).orElseThrow();
        final Course copyB = courseRepository.findById(courseId).orElseThrow();

        copyA.setTitle("Updated by Teacher A");
        courseRepository.saveAndFlush(copyA);

        copyB.setTitle("Stale overwrite by Teacher B");
        assertThatThrownBy(() -> courseRepository.saveAndFlush(copyB))
                .isInstanceOf(ObjectOptimisticLockingFailureException.class);
    }

    @Test
    @DisplayName("LearningProgress atomic upsert is monotonic and idempotent")
    void learningProgressUpsertIsMonotonic() {
        final LearningProgress p1 = progressService.update(
                studentId, lessonId, new UpdateProgressRequest(120, 0));
        assertThat(p1.getLastWatchedSeconds()).isEqualTo(120);
        assertThat(p1.isCompleted()).isFalse();

        // Out-of-order older heartbeat (45s) must NOT overwrite 120s
        final LearningProgress p2 = progressService.update(
                studentId, lessonId, new UpdateProgressRequest(45, 0));
        assertThat(p2.getLastWatchedSeconds()).isEqualTo(120);

        // Completion flag is sticky (OR)
        final LearningProgress p3 = progressService.update(
                studentId, lessonId, new UpdateProgressRequest(130, 1));
        assertThat(p3.isCompleted()).isTrue();
        assertThat(p3.getLastWatchedSeconds()).isEqualTo(130);

        final LearningProgress p4 = progressService.update(
                studentId, lessonId, new UpdateProgressRequest(100, 0));
        assertThat(p4.isCompleted()).isTrue();
        assertThat(p4.getLastWatchedSeconds()).isEqualTo(130);
    }
}
