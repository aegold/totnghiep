package com.thesis.elearning.modules.admin.controller;

import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.common.exception.AppException;
import com.thesis.elearning.common.exception.ErrorCode;
import com.thesis.elearning.config.cache.CacheNames;
import com.thesis.elearning.modules.course.dto.CreateCourseRequest;
import com.thesis.elearning.modules.course.service.CourseService;
import com.thesis.elearning.modules.question.domain.ActorContext;
import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Full administrator CRUD for courses/subjects (including drafts, edits,
 * publish toggles, and soft deletion).
 */
@RestController
@RequestMapping("/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminCourseController {

    private final JdbcTemplate jdbc;
    private final CourseService courseService;

    public AdminCourseController(final JdbcTemplate jdbc, final CourseService courseService) {
        this.jdbc = jdbc;
        this.courseService = courseService;
    }

    public record AdminSubjectDto(
            Long subjectId, String code, String name, String description) {}

    public record AdminCourseDto(
            Long courseId,
            Long subjectId,
            String code,
            String subjectName,
            String title,
            String description,
            boolean published,
            int chapterCount,
            int lessonCount,
            int examCount) {}

    public record UpdateCourseRequest(
            Long subjectId, String title, String description, Boolean published) {}

    @GetMapping("/subjects")
    public ApiResponse<List<AdminSubjectDto>> listSubjects() {
        final List<AdminSubjectDto> rows =
                jdbc.query(
                        "SELECT subject_id, subject_code, subject_name, description FROM subjects ORDER BY subject_id",
                        (rs, i) ->
                                new AdminSubjectDto(
                                        rs.getLong("subject_id"),
                                        rs.getString("subject_code"),
                                        rs.getString("subject_name"),
                                        rs.getString("description")));
        return ApiResponse.success(rows, "Lấy danh sách bộ môn thành công");
    }

    @GetMapping("/courses")
    public ApiResponse<List<AdminCourseDto>> listCourses() {
        final String sql =
                "SELECT c.course_id, c.subject_id, s.subject_code, s.subject_name, "
                        + "c.title, c.description, c.is_published, "
                        + "(SELECT COUNT(*) FROM chapters ch WHERE ch.course_id = c.course_id AND ch.is_deleted = 0) AS chapter_count, "
                        + "(SELECT COUNT(*) FROM lessons l JOIN chapters ch ON ch.chapter_id = l.chapter_id WHERE ch.course_id = c.course_id AND l.is_deleted = 0 AND ch.is_deleted = 0) AS lesson_count, "
                        + "(SELECT COUNT(*) FROM exams e WHERE e.course_id = c.course_id AND e.is_deleted = 0) AS exam_count "
                        + "FROM courses c "
                        + "LEFT JOIN subjects s ON s.subject_id = c.subject_id "
                        + "WHERE c.is_deleted = 0 "
                        + "ORDER BY c.course_id";
        final List<AdminCourseDto> rows =
                jdbc.query(
                        sql,
                        (rs, i) ->
                                new AdminCourseDto(
                                        rs.getLong("course_id"),
                                        rs.getLong("subject_id"),
                                        rs.getString("subject_code"),
                                        rs.getString("subject_name"),
                                        rs.getString("title"),
                                        rs.getString("description"),
                                        rs.getBoolean("is_published"),
                                        rs.getInt("chapter_count"),
                                        rs.getInt("lesson_count"),
                                        rs.getInt("exam_count")));
        return ApiResponse.success(rows, "Lấy danh mục môn học thành công");
    }

    @PostMapping("/courses")
    public ResponseEntity<ApiResponse<Map<String, Object>>> createCourse(
            @Valid @RequestBody final CreateCourseRequest request,
            final Authentication authentication) {
        final Long adminId = currentUserId(authentication);
        final var created = courseService.create(request, adminId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(
                        ApiResponse.success(
                                Map.of("courseId", created.courseId(), "title", created.title()),
                                "Tạo khóa học thành công"));
    }

    @PutMapping("/courses/{courseId}")
    @CacheEvict(cacheNames = CacheNames.COURSE_OUTLINE, key = "#courseId")
    public ApiResponse<AdminCourseDto> updateCourse(
            @PathVariable final Long courseId,
            @RequestBody final UpdateCourseRequest request) {
        final Integer exists =
                jdbc.queryForObject(
                        "SELECT COUNT(*) FROM courses WHERE course_id = ? AND is_deleted = 0",
                        Integer.class,
                        courseId);
        if (exists == null || exists == 0) {
            throw new AppException(ErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy khóa học.");
        }

        if (request.title() != null && !request.title().isBlank()) {
            jdbc.update(
                    "UPDATE courses SET title = ? WHERE course_id = ?",
                    request.title().trim(),
                    courseId);
        }
        if (request.description() != null) {
            jdbc.update(
                    "UPDATE courses SET description = ? WHERE course_id = ?",
                    request.description().trim(),
                    courseId);
        }
        if (request.subjectId() != null) {
            final Integer subjExists =
                    jdbc.queryForObject(
                            "SELECT COUNT(*) FROM subjects WHERE subject_id = ?",
                            Integer.class,
                            request.subjectId());
            if (subjExists == null || subjExists == 0) {
                throw new AppException(ErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy bộ môn.");
            }
            jdbc.update(
                    "UPDATE courses SET subject_id = ? WHERE course_id = ?",
                    request.subjectId(),
                    courseId);
        }
        if (request.published() != null) {
            jdbc.update(
                    "UPDATE courses SET is_published = ? WHERE course_id = ?",
                    request.published() ? 1 : 0,
                    courseId);
        }

        final List<AdminCourseDto> updated = listCourses().data().stream()
                .filter(c -> c.courseId().equals(courseId))
                .toList();
        return ApiResponse.success(updated.get(0), "Cập nhật khóa học thành công");
    }

    @DeleteMapping("/courses/{courseId}")
    @CacheEvict(cacheNames = CacheNames.COURSE_OUTLINE, key = "#courseId")
    public ApiResponse<Void> deleteCourse(@PathVariable final Long courseId) {
        final int updated =
                jdbc.update(
                        "UPDATE courses SET is_deleted = 1 WHERE course_id = ? AND is_deleted = 0",
                        courseId);
        if (updated == 0) {
            throw new AppException(ErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy khóa học.");
        }
        return ApiResponse.success("Đã xóa khóa học");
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
