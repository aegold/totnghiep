import { useNavigate } from 'react-router-dom';
import type { ReactElement } from 'react';

import KnowledgeGraphView from '@/features/knowledge-graph/KnowledgeGraphView';
import type { KnowledgeNodeDetail } from '@/features/knowledge-graph/types';
import { resolveFirstPublishedId } from '@/features/shared/StudentLaunchButton';
import { ROUTES } from '@/lib/routes';
import { alerts } from '@/stores/alertStore';

/**
 * Route wrapper for the Skill Tree.
 *
 * The graph needs the full viewport, so this is registered outside
 * `AppLayout` — same reasoning as the exam runner and learning workspace.
 * The CTAs resolve the active course/exam from the backend rather than
 * hardcoding id `1`.
 */
export function SkillTreePage(): ReactElement {
  const navigate = useNavigate();

  return (
    <KnowledgeGraphView
      onContinueLesson={(detail: KnowledgeNodeDetail) => {
        void resolveFirstPublishedId('course').then((courseId) => {
          void navigate(ROUTES.student.learn(courseId ?? 1));
          alerts.info('Đang mở bài học', `Đang tải tài liệu cho "${detail.title}".`);
        });
      }}
      onTakeDiagnostic={(detail: KnowledgeNodeDetail) => {
        void resolveFirstPublishedId('exam').then((examId) => {
          if (examId === null) {
            alerts.warning(
              'Chưa có bài kiểm tra',
              `Hiện chưa có bài kiểm tra nào được công bố cho "${detail.title}".`,
            );
            return;
          }
          void navigate(ROUTES.student.examRun(examId));
          alerts.info('Bắt đầu kiểm tra', `Đang chuẩn bị bài kiểm tra cho "${detail.title}".`);
        });
      }}
    />
  );
}

export default SkillTreePage;