package com.thesis.elearning.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.common.outbox.OutboxEvent;
import com.thesis.elearning.common.outbox.OutboxEventRepository;
import com.thesis.elearning.common.outbox.OutboxRelayScheduler;
import com.thesis.elearning.modules.analytics.entity.ExamAnalyticsSummary;
import com.thesis.elearning.modules.analytics.repository.ExamAnalyticsSummaryRepository;
import com.thesis.elearning.modules.analytics.service.AnalyticsProjectionConsumer;
import com.thesis.elearning.modules.auth.entity.Role;
import com.thesis.elearning.modules.auth.entity.User;
import com.thesis.elearning.modules.auth.repository.RoleRepository;
import com.thesis.elearning.modules.auth.repository.UserRepository;
import com.thesis.elearning.modules.course.entity.Course;
import com.thesis.elearning.modules.course.repository.CourseRepository;
import com.thesis.elearning.modules.exam.dto.SubmitExamRequest;
import com.thesis.elearning.modules.exam.entity.Exam;
import com.thesis.elearning.modules.exam.entity.ExamQuestion;
import com.thesis.elearning.modules.exam.repository.ExamQuestionRepository;
import com.thesis.elearning.modules.exam.repository.ExamRepository;
import com.thesis.elearning.modules.exam.service.ExamService;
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
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:ddia_phase3;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
            "app.outbox.relay-enabled=false"
        })
@ActiveProfiles("test")
class DdiaPhase3OutboxIntegrationTest {

    @Autowired private ExamService examService;
    @Autowired private OutboxEventRepository outboxEventRepository;
    @Autowired private OutboxRelayScheduler outboxRelayScheduler;
    @Autowired private AnalyticsProjectionConsumer analyticsProjectionConsumer;
    @Autowired private ExamAnalyticsSummaryRepository summaryRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private RoleRepository roleRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private SubjectRepository subjectRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private KnowledgeNodeRepository nodeRepository;
    @Autowired private DifficultyLevelRepository difficultyRepository;
    @Autowired private QuestionRepository questionRepository;
    @Autowired private QuestionVersionRepository versionRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private ExamQuestionRepository examQuestionRepository;
    @Autowired private ObjectMapper mapper;

    @Test
    @DisplayName("submitExam writes Transactional Outbox event, relay materializes summary, and redelivery is idempotent")
    void outboxPublishesAndProjectsIdempotently() throws Exception {
        final Role teacherRole = roleRepository.findByRoleCode("ROLE_TEACHER").orElseThrow();
        final Role studentRole = roleRepository.findByRoleCode("ROLE_STUDENT").orElseThrow();

        final User teacher = userRepository.save(User.builder()
                .username("outbox_gv")
                .email("outbox_gv@test.local")
                .passwordHash(passwordEncoder.encode("Secret123!"))
                .fullName("GV Outbox")
                .roles(Set.of(teacherRole))
                .build());
        final User student = userRepository.save(User.builder()
                .username("outbox_sv")
                .email("outbox_sv@test.local")
                .passwordHash(passwordEncoder.encode("Secret123!"))
                .fullName("SV Outbox")
                .roles(Set.of(studentRole))
                .build());

        final Subject subject = subjectRepository.save(Subject.builder()
                .subjectCode("OUTBOX101")
                .subjectName("Stream Processing")
                .build());
        final Course course = courseRepository.save(Course.builder()
                .subject(subject)
                .teacher(teacher)
                .title("DDIA Streams")
                .published(true)
                .build());
        final KnowledgeNode node = nodeRepository.save(KnowledgeNode.builder()
                .subject(subject)
                .nodeName("Outbox Pattern")
                .build());
        final DifficultyLevel easy = difficultyRepository.save(DifficultyLevel.builder()
                .levelCode("EASY")
                .build());
        final Question q = questionRepository.save(Question.builder()
                .node(node)
                .author(teacher)
                .difficulty(easy)
                .questionType("MULTIPLE_CHOICE")
                .build());
        final QuestionVersion qv = versionRepository.save(QuestionVersion.builder()
                .question(q)
                .versionNumber(1)
                .contentPayload(mapper.readTree("{\"prompt\":\"Outbox?\"}"))
                .solutionPayload(mapper.readTree("{\"correctOptionIds\":[\"a\"]}"))
                .active(true)
                .build());
        final Exam exam = examRepository.save(Exam.builder()
                .course(course)
                .title("Outbox Quiz")
                .durationMinutes(30)
                .maxAttempts(1)
                .published(true)
                .build());
        examQuestionRepository.save(ExamQuestion.builder()
                .id(new ExamQuestion.PaperItemId(exam.getExamId(), qv.getVersionId()))
                .exam(exam)
                .version(qv)
                .points(new BigDecimal("10.00"))
                .orderIndex(1)
                .build());

        final var session = examService.startExam(exam.getExamId(), student.getUserId());
        final var graded =
                examService.submitExam(
                        session.submissionId(),
                        new SubmitExamRequest(
                                session.submissionId(),
                                List.of(
                                        new SubmitExamRequest.AnswerPayload(
                                                qv.getVersionId(),
                                                Map.of("selectedOptionIds", List.of("a")))),
                                0,
                                0,
                                List.of(),
                                null,
                                false),
                        student.getUserId());

        // 1. Outbox event persisted atomically as PENDING
        final List<OutboxEvent> pending =
                outboxEventRepository.findTop50ByStatusOrderByCreatedAtAsc(
                        OutboxEvent.STATUS_PENDING);
        assertThat(pending).hasSize(1);
        final OutboxEvent event = pending.get(0);
        assertThat(event.getAggregateId()).isEqualTo(session.submissionId());

        // 2. Relay publishes and materializes exam_analytics_summary
        final int relayed = outboxRelayScheduler.relayPendingBatch();
        assertThat(relayed).isEqualTo(1);
        assertThat(outboxEventRepository.findById(event.getEventId()).orElseThrow().getStatus())
                .isEqualTo(OutboxEvent.STATUS_PUBLISHED);

        final ExamAnalyticsSummary summary =
                summaryRepository.findById(exam.getExamId()).orElseThrow();
        assertThat(summary.getSubmissionCount()).isEqualTo(1);
        assertThat(summary.getTotalScoreSum()).isEqualByComparingTo(graded.totalScore());
        assertThat(summary.getMaxScoreSum()).isEqualByComparingTo(graded.maxScore());

        // 3. Simulated at-least-once redelivery is deduplicated by processed_events
        analyticsProjectionConsumer.handle(event);
        final ExamAnalyticsSummary afterRedelivery =
                summaryRepository.findById(exam.getExamId()).orElseThrow();
        assertThat(afterRedelivery.getSubmissionCount()).isEqualTo(1);
        assertThat(afterRedelivery.getTotalScoreSum()).isEqualByComparingTo(graded.totalScore());
    }
}
