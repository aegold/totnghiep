package com.thesis.elearning.modules.course.controller;

import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.common.exception.AppException;
import com.thesis.elearning.common.exception.ErrorCode;
import com.thesis.elearning.modules.course.dto.CreateCourseRequest;
import com.thesis.elearning.modules.course.dto.CourseOutlineDto;
import com.thesis.elearning.modules.course.service.CourseService;
import com.thesis.elearning.modules.exam.controller.ExamController.ExamSummary;
import com.thesis.elearning.modules.exam.repository.ExamRepository;
import com.thesis.elearning.modules.question.domain.ActorContext;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Course endpoints split by audience: authoring under {@code /teacher/courses/**}
 * and published read views under {@code /student/courses/**}.
 */
@RestController
public class CourseController {

    private final CourseService courseService;
    private final ExamRepository examRepository;

    public CourseController(
            final CourseService courseService, final ExamRepository examRepository) {
        this.courseService = courseService;
        this.examRepository = examRepository;
    }

    @PostMapping("/teacher/courses")
    @PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
    public ResponseEntity<ApiResponse<CourseOutlineDto>> create(
            @Valid @RequestBody final CreateCourseRequest request,
            final Authentication authentication) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(
                        ApiResponse.success(
                                courseService.create(request, currentUserId(authentication)),
                                "Tạo môn học thành công"));
    }

    /** Full outline: course -> chapters -> lessons -> materials (teacher/admin). */
    @GetMapping("/teacher/courses/{courseId}/outline")
    @PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
    public ApiResponse<CourseOutlineDto> outline(
            @PathVariable final Long courseId, final Authentication authentication) {
        return ApiResponse.success(
                courseService.outlineForTeacher(courseId, actor(authentication)),
                "Lấy cấu trúc môn học thành công");
    }

    @GetMapping("/teacher/courses/mine")
    @PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
    public ApiResponse<List<CourseOutlineDto>> mine(final Authentication authentication) {
        return ApiResponse.success(
                courseService.findByTeacher(currentUserId(authentication)),
                "Lấy danh sách môn học thành công");
    }

    /** Exams belonging to one course, for teacher analytics & management. */
    @GetMapping("/teacher/courses/{courseId}/exams")
    @PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
    public ApiResponse<List<ExamSummary>> examsForCourse(
            @PathVariable final Long courseId, final Authentication authentication) {
        courseService.assertCanManageCourse(courseId, actor(authentication));
        final List<ExamSummary> summaries =
                examRepository.findByCourseCourseIdOrderByExamIdDesc(courseId).stream()
                        .map(
                                exam ->
                                        new ExamSummary(
                                                exam.getExamId(),
                                                exam.getCourse().getCourseId(),
                                                exam.getTitle(),
                                                exam.getDurationMinutes(),
                                                exam.getMaxAttempts()))
                        .toList();
        return ApiResponse.success(summaries, "Lấy danh sách bài thi của môn học thành công");
    }

    /**
     * Soft-deletes a course (author or admin only).
     *
     * <p>Flags the row rather than erasing it; chapters, lessons, materials and
     * learner progress remain resolvable, and the shared knowledge graph is
     * never touched.
     */
    @DeleteMapping("/teacher/courses/{courseId}")
    @PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
    public ApiResponse<Void> delete(
            @PathVariable final Long courseId, final Authentication authentication) {
        courseService.softDelete(courseId, actor(authentication));
        return ApiResponse.success("Đã xoá môn học");
    }

    /* ----------------------------- Student ----------------------------- */

    /** Published courses available to students. */
    @GetMapping("/student/courses")
    @PreAuthorize("hasRole('STUDENT')")
    public ApiResponse<List<CourseOutlineDto>> listForStudent() {
        return ApiResponse.success(
                courseService.findAllPublished(), "Lấy danh sách môn học thành công");
    }

    /** All published courses for administrators. */
    @GetMapping("/admin/courses")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<List<CourseOutlineDto>> listForAdmin() {
        return ApiResponse.success(
                courseService.findAllPublished(), "Lấy danh sách môn học thành công");
    }

    /** Published course outline for a student. */
    @GetMapping("/student/courses/{courseId}/outline")
    @PreAuthorize("hasRole('STUDENT')")
    public ApiResponse<CourseOutlineDto> outlineForStudent(@PathVariable final Long courseId) {
        return ApiResponse.success(
                courseService.outlineForStudent(courseId), "Lấy cấu trúc môn học thành công");
    }

    private static ActorContext actor(final Authentication authentication) {
        final Long userId = currentUserId(authentication);
        final boolean admin =
                authentication.getAuthorities().stream()
                        .anyMatch(authority -> "ROLE_ADMIN".equals(authority.getAuthority()));
        return new ActorContext(userId, admin);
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
}