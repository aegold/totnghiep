package com.thesis.elearning.modules.exam.controller;

import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.common.exception.AppException;
import com.thesis.elearning.common.exception.ErrorCode;
import com.thesis.elearning.modules.exam.service.TeacherExamService;
import com.thesis.elearning.modules.exam.service.TeacherExamService.CreateExamBatchRequest;
import com.thesis.elearning.modules.exam.service.TeacherExamService.CreatedExamResponse;
import com.thesis.elearning.modules.exam.service.TeacherExamService.TeacherExamDetailResponse;
import com.thesis.elearning.modules.question.domain.ActorContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Teacher exam authoring &amp; AI-imported batch creation endpoint. */
@RestController
@RequestMapping("/teacher/exams")
@PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
public class TeacherExamController {

    private final TeacherExamService teacherExamService;

    public TeacherExamController(final TeacherExamService teacherExamService) {
        this.teacherExamService = teacherExamService;
    }

    @GetMapping("/{examId}")
    public ApiResponse<TeacherExamDetailResponse> getExamDetail(
            @PathVariable final Long examId, final Authentication authentication) {
        return ApiResponse.success(
                teacherExamService.getExamDetail(examId, actor(authentication)),
                "Lấy chi tiết đề thi thành công");
    }

    @PostMapping
    public ResponseEntity<ApiResponse<CreatedExamResponse>> createBatch(
            @Valid @RequestBody final ValidatedCreateExamRequest body,
            final Authentication authentication) {
        final CreateExamBatchRequest serviceReq =
                new CreateExamBatchRequest(
                        body.courseId(),
                        body.title(),
                        body.durationMinutes(),
                        body.maxAttempts(),
                        body.published() == null || body.published(),
                        body.questions().stream()
                                .map(
                                        q ->
                                                new TeacherExamService.BatchQuestionItem(
                                                        q.nodeId(),
                                                        q.difficultyId(),
                                                        q.questionType(),
                                                        q.points(),
                                                        q.contentPayload(),
                                                        q.solutionPayload()))
                                .toList());

        final CreatedExamResponse created =
                teacherExamService.createExamWithQuestions(serviceReq, actor(authentication));

        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(created, "Tạo và xuất bản đề thi thành công"));
    }

    private static ActorContext actor(final Authentication authentication) {
        if (authentication == null) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
        try {
            final Long userId = Long.valueOf(authentication.getName());
            final boolean admin =
                    authentication.getAuthorities().stream()
                            .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
            return new ActorContext(userId, admin);
        } catch (final NumberFormatException ex) {
            throw new AppException(ErrorCode.INVALID_TOKEN);
        }
    }

    public record ValidatedQuestionItem(
            @NotNull(message = "Thiếu nút kiến thức") @Positive Long nodeId,
            @NotNull(message = "Thiếu mức độ khó") @Min(1) @Max(3) Integer difficultyId,
            @NotBlank(message = "Thiếu loại câu hỏi") String questionType,
            BigDecimal points,
            @NotNull(message = "Thiếu nội dung câu hỏi")
                    com.fasterxml.jackson.databind.JsonNode contentPayload,
            @NotNull(message = "Thiếu đáp án chuẩn")
                    com.fasterxml.jackson.databind.JsonNode solutionPayload) {}

    public record ValidatedCreateExamRequest(
            @NotNull(message = "Vui lòng chọn khóa học") @Positive Long courseId,
            @NotBlank(message = "Vui lòng nhập tên đề thi")
                    @Size(max = 200, message = "Tên đề thi tối đa 200 ký tự")
                    String title,
            @NotNull(message = "Vui lòng nhập thời gian làm bài") @Min(1) @Max(300)
                    Integer durationMinutes,
            @NotNull(message = "Vui lòng nhập số lượt làm tối đa") @Min(1) @Max(20)
                    Integer maxAttempts,
            Boolean published,
            @NotEmpty(message = "Đề thi cần ít nhất 1 câu hỏi")
                    @Size(max = 50, message = "Tối đa 50 câu hỏi mỗi đề")
                    List<@Valid ValidatedQuestionItem> questions) {}
}
