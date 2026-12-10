import { FileQuestion } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
import { VisualQuestionBuilder } from '@/features/teacher/components/VisualQuestionBuilder';
import type { QuestionPayloadPair } from '@/features/teacher/schemas/questionFormSchema';
import { http } from '@/lib/apiClient';
import { alerts } from '@/stores/alertStore';

interface NodeOption {
  id: string;
  title: string;
}

/** Route wrapper for the visual question authoring tool. */
export function TeacherQuestionBuilderPage(): ReactElement {
  const [nodes, setNodes] = useState<NodeOption[]>([]);
  const [nodeId, setNodeId] = useState<number>(1);
  const [difficultyId, setDifficultyId] = useState<number>(1);

  useEffect(() => {
    let active = true;
    void http
      .get<NodeOption[]>('/knowledge/nodes')
      .then((list) => {
        if (!active || !list || list.length === 0) return;
        setNodes(list);
        const first = list[0];
        if (first) {
          const firstId = Number.parseInt(first.id, 10);
          if (Number.isFinite(firstId)) {
            setNodeId(firstId);
          }
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleSave = useCallback(
    (payloads: QuestionPayloadPair): void => {
      const cp = payloads.content_payload as unknown as Record<string, unknown>;
      const questionType =
        'options' in cp
          ? 'MULTIPLE_CHOICE'
          : 'blanks' in cp
            ? 'FILL_IN_BLANK'
            : 'pairs' in cp
              ? 'MATCHING'
              : 'ORDERING';
      void http
        .post<{ questionId: number; activeVersionNumber: number }>('/teacher/questions', {
          nodeId,
          difficultyId,
          questionType,
          contentPayload: payloads.content_payload,
          solutionPayload: payloads.solution_payload,
        })
        .then((created) => {
          alerts.success(
            'Đã lưu câu hỏi lên hệ thống',
            `Mã câu hỏi #${created.questionId} (phiên bản v${created.activeVersionNumber}) đã được lưu với cơ chế tách đáp án.`,
          );
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Không thể lưu câu hỏi.';
          alerts.error('Lưu câu hỏi thất bại', msg);
        });
    },
    [nodeId, difficultyId],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Câu hỏi mới"
        description="Soạn câu hỏi; đáp án và ghi chú chấm điểm được lưu tách biệt khỏi nội dung hiển thị cho sinh viên."
        icon={FileQuestion}
      />

      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">Nút kiến thức</span>
          <select
            value={nodeId}
            onChange={(e) => setNodeId(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            {nodes.length > 0 ? (
              nodes.map((n) => (
                <option key={n.id} value={Number(n.id)}>
                  {n.title} (#{n.id})
                </option>
              ))
            ) : (
              <option value={1}>Nút kiến thức mặc định (#1)</option>
            )}
          </select>
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">Mức độ khó</span>
          <select
            value={difficultyId}
            onChange={(e) => setDifficultyId(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value={1}>Dễ (EASY)</option>
            <option value={2}>Trung bình (MEDIUM)</option>
            <option value={3}>Khó (HARD)</option>
          </select>
        </label>
      </div>

      <VisualQuestionBuilder onSubmit={handleSave} />
    </div>
  );
}

export default TeacherQuestionBuilderPage;