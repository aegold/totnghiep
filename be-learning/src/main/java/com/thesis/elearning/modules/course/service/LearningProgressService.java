package com.thesis.elearning.modules.course.service;

import com.thesis.elearning.common.exception.AppException;
import com.thesis.elearning.common.exception.ErrorCode;
import com.thesis.elearning.modules.course.dto.UpdateProgressRequest;
import com.thesis.elearning.modules.course.entity.LearningProgress;
import com.thesis.elearning.modules.course.entity.LearningProgress.ProgressId;
import com.thesis.elearning.modules.course.repository.LearningProgressRepository;
import com.thesis.elearning.modules.course.repository.LessonRepository;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Records and reads a student's progress.
 *
 * <h2>Grain</h2>
 * The inherited key is {@code (student_id, lesson_id)}. The client currently
 * caches progress per material; that divergence is recorded and needs
 * reconciling when the learning endpoints are wired, but changing the key here
 * would mean discarding a composite primary key.
 */
@Service
public class LearningProgressService {

    private final LearningProgressRepository progressRepository;
    private final LessonRepository lessonRepository;

    public LearningProgressService(
            final LearningProgressRepository progressRepository,
            final LessonRepository lessonRepository) {
        this.progressRepository = progressRepository;
        this.lessonRepository = lessonRepository;
    }

    /**
     * Upserts a progress row.
     *
     * <p>Idempotent: repeated calls from the player's progress events overwrite
     * rather than accumulate, so a duplicated event cannot inflate the watched
     * time.
     */
    @Transactional
    public LearningProgress update(
            final Long studentId, final Long lessonId, final UpdateProgressRequest request) {

        if (!lessonRepository.existsById(lessonId)) {
            throw new AppException(ErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy bài học");
        }

        final int seconds =
                request.lastWatchedSeconds() != null
                        ? Math.max(0, request.lastWatchedSeconds())
                        : 0;
        final boolean completed = request.completed() != null && request.completed() != 0;

        progressRepository.upsertMonotonic(studentId, lessonId, completed, seconds);

        return progressRepository
                .findById(new ProgressId(studentId, lessonId))
                .orElseThrow(
                        () ->
                                new AppException(
                                        ErrorCode.INTERNAL_SERVER_ERROR,
                                        "Không thể đọc lại tiến độ vừa cập nhật"));
    }

    @Transactional(readOnly = true)
    public List<LearningProgress> findForStudent(final Long studentId) {
        return progressRepository.findByIdStudentId(studentId);
    }

    @Transactional(readOnly = true)
    public long countCompleted(final Long studentId) {
        return progressRepository.countByIdStudentIdAndCompletedTrue(studentId);
    }
}