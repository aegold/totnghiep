import { useEffect, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';

import KnowledgeGraphView from '@/features/knowledge-graph/KnowledgeGraphView';
import type {
  KnowledgeNodeData,
  KnowledgeNodeDetail,
  KnowledgeNodeStatus,
} from '@/features/knowledge-graph/types';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { resolveFirstPublishedId } from '@/features/shared/StudentLaunchButton';
import { http } from '@/lib/apiClient';
import { ROUTES } from '@/lib/routes';
import { alerts } from '@/stores/alertStore';

interface GraphResponseDto {
  nodes: Array<{
    id: string;
    title: string;
    description?: string | null;
    topic?: string | null;
    prerequisites: string[];
    relatedLessonCount: number;
  }>;
  statuses: Array<{
    nodeId: string;
    status: KnowledgeNodeStatus;
    masteryScore: number;
  }>;
}

interface StudentCourseDto {
  courseId: number;
  code: string;
  title: string;
}

/** Match a node's topic (e.g. "Toán học THPT") to the student's matching courseId. */
function findCourseIdForTopic(
  topic: string,
  courses: readonly StudentCourseDto[],
): number | null {
  if (courses.length === 0) return null;
  const label = getSubjectTheme(topic).shortLabel.toLowerCase();
  const topicLower = topic.toLowerCase();
  const match = courses.find(
    (c) =>
      c.title.toLowerCase().includes(label) ||
      topicLower.includes(c.code.toLowerCase()) ||
      c.title.toLowerCase().includes(topicLower),
  );
  return match?.courseId ?? courses[0]?.courseId ?? null;
}

/**
 * Route wrapper for the Skill Tree.
 *
 * Fetches the live knowledge graph and student mastery statuses from
 * `GET /knowledge/graph`, falling back to built-in sample data if offline.
 */
export function SkillTreePage(): ReactElement {
  const navigate = useNavigate();
  const [nodes, setNodes] = useState<KnowledgeNodeData[] | undefined>(undefined);
  const [edges, setEdges] = useState<Array<{ source: string; target: string }> | undefined>(
    undefined,
  );
  const [courses, setCourses] = useState<StudentCourseDto[]>([]);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      http.get<GraphResponseDto>('/knowledge/graph'),
      http.get<StudentCourseDto[]>('/student/courses'),
    ]).then(([graphRes, coursesRes]) => {
      if (!active) return;

      if (coursesRes.status === 'fulfilled' && Array.isArray(coursesRes.value)) {
        setCourses(coursesRes.value);
      }

      if (
        graphRes.status === 'fulfilled' &&
        graphRes.value.nodes &&
        graphRes.value.nodes.length > 0
      ) {
        const res = graphRes.value;
        const statusMap = new Map(res.statuses.map((s) => [s.nodeId, s]));
        const mappedNodes: KnowledgeNodeData[] = res.nodes.map((n) => {
          const st = statusMap.get(n.id);
          return {
            id: n.id,
            title: n.title,
            description: n.description ?? '',
            topic: n.topic ?? 'Chung',
            status: st?.status ?? 'LOCKED',
            masteryScore: st?.masteryScore ?? 0,
            prerequisites: n.prerequisites ?? [],
            relatedLessonCount: n.relatedLessonCount ?? 0,
          };
        });
        const mappedEdges = mappedNodes.flatMap((n) =>
          n.prerequisites.map((prereqId) => ({ source: prereqId, target: n.id })),
        );
        setNodes(mappedNodes);
        setEdges(mappedEdges);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="h-[calc(100vh-8rem)] w-full">
      <KnowledgeGraphView
      nodes={nodes}
      prerequisiteEdges={edges}
      onContinueLesson={(detail: KnowledgeNodeDetail) => {
        const matchedCourseId = findCourseIdForTopic(detail.topic, courses);
        if (matchedCourseId !== null) {
          void navigate(ROUTES.student.learn(matchedCourseId));
          alerts.info('Đang mở bài học', `Đang tải tài liệu cho "${detail.title}".`);
          return;
        }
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
    </div>
  );
}

export default SkillTreePage;
