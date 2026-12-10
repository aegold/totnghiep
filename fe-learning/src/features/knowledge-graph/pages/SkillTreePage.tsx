import { useEffect, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';

import KnowledgeGraphView from '@/features/knowledge-graph/KnowledgeGraphView';
import type {
  KnowledgeNodeData,
  KnowledgeNodeDetail,
  KnowledgeNodeStatus,
} from '@/features/knowledge-graph/types';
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

  useEffect(() => {
    let active = true;
    void http
      .get<GraphResponseDto>('/knowledge/graph')
      .then((res) => {
        if (!active || !res.nodes || res.nodes.length === 0) return;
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
      })
      .catch(() => {
        // Keep undefined so KnowledgeGraphView falls back cleanly when offline.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <KnowledgeGraphView
      nodes={nodes}
      prerequisiteEdges={edges}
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