package com.thesis.elearning.modules.course.repository;

import com.thesis.elearning.modules.course.entity.LearningProgress;
import com.thesis.elearning.modules.course.entity.LearningProgress.ProgressId;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface LearningProgressRepository extends JpaRepository<LearningProgress, ProgressId> {

    List<LearningProgress> findByIdStudentId(Long studentId);

    long countByIdStudentIdAndCompletedTrue(Long studentId);

    /**
     * Atomic monotonic upsert for video/lesson progress heartbeats.
     *
     * <p>Prevents primary-key collisions when concurrent heartbeats arrive for a brand-new
     * {@code (student_id, lesson_id)} pair, and ensures out-of-order packets cannot regress
     * {@code last_watched_seconds} or {@code is_completed}.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
            value =
                    """
                    INSERT INTO learning_progress
                        (student_id, lesson_id, is_completed, last_watched_seconds, updated_at)
                    VALUES (:studentId, :lessonId, :completed, :seconds, CURRENT_TIMESTAMP)
                    ON DUPLICATE KEY UPDATE
                        last_watched_seconds = GREATEST(last_watched_seconds, :seconds),
                        is_completed = (is_completed OR :completed),
                        updated_at = CURRENT_TIMESTAMP
                    """,
            nativeQuery = true)
    void upsertMonotonic(
            @Param("studentId") Long studentId,
            @Param("lessonId") Long lessonId,
            @Param("completed") boolean completed,
            @Param("seconds") int seconds);
}