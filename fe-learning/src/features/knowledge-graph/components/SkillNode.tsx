import { Handle, Position, type NodeProps } from '@xyflow/react';
import { BookOpen, Check, Lock, Sparkles } from 'lucide-react';
import { memo, type ReactElement } from 'react';

import { MASTERY_THRESHOLD } from '@/features/knowledge-graph/types';
import type {
  KnowledgeNodeStatus,
  SkillNode as SkillNodeType,
} from '@/features/knowledge-graph/types';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { cn } from '@/lib/utils';

export interface NodeVisuals {
  container: string;
  title: string;
  badge: string;
  label: string;
}

export const NODE_VISUALS: Readonly<Record<KnowledgeNodeStatus, NodeVisuals>> = {
  LOCKED: {
    container: 'border-slate-300 border-dashed bg-slate-50/95',
    title: 'text-slate-600',
    badge: 'bg-slate-200/80 text-slate-500',
    label: 'Chưa mở khóa',
  },
  IN_PROGRESS: {
    container: 'border-amber-300 bg-white shadow-sm',
    title: 'text-slate-900',
    badge: 'bg-amber-100 text-amber-700',
    label: 'Đang học',
  },
  MASTERED: {
    container: 'border-emerald-300 bg-gradient-to-b from-emerald-50/70 to-white shadow-sm',
    title: 'text-slate-900',
    badge: 'bg-emerald-100 text-emerald-700',
    label: 'Đã thành thạo',
  },
};

export const SkillNode = memo(function SkillNode({
  data,
  selected,
}: NodeProps<SkillNodeType>): ReactElement {
  const status: KnowledgeNodeStatus =
    (data['derivedStatus'] as KnowledgeNodeStatus | undefined) ??
    (data.status as KnowledgeNodeStatus);

  const rankDir = (data['rankDir'] as 'TB' | 'LR' | undefined) ?? 'TB';
  const targetPos = rankDir === 'LR' ? Position.Left : Position.Top;
  const sourcePos = rankDir === 'LR' ? Position.Right : Position.Bottom;

  const visuals: NodeVisuals = NODE_VISUALS[status];
  const theme = getSubjectTheme(data.topic);
  const isLocked: boolean = status === 'LOCKED';
  const score: number = Number.isFinite(data.masteryScore) ? data.masteryScore : 0;
  const progressPct = Math.max(0, Math.min(100, Math.round((score / MASTERY_THRESHOLD) * 100)));

  return (
    <div
      className={cn(
        'nodrag nopan w-[256px] rounded-xl border border-t-4 p-3.5 transition-all duration-150',
        visuals.container,
        theme.topBorder,
        selected === true && 'ring-2 ring-brand-500 ring-offset-2 shadow-md',
        !isLocked && 'hover:-translate-y-0.5 hover:shadow-md',
      )}
      aria-label={`${visuals.label}: ${data.title}, thành thạo ${score}%`}
    >
      <Handle
        type="target"
        position={targetPos}
        isConnectable={false}
        className="!size-2.5 !border-2 !border-white !bg-slate-400 opacity-0"
      />

      {/* Top row: Subject badge + Status icon */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            'inline-flex max-w-[165px] items-center gap-1.5 truncate rounded-full border px-2 py-0.5 text-[0.65rem] font-semibold',
            isLocked ? 'border-slate-200 bg-slate-100 text-slate-500' : theme.pill,
          )}
        >
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: isLocked ? '#94a3b8' : theme.dot }}
            aria-hidden="true"
          />
          <span className="truncate">{theme.shortLabel}</span>
        </span>

        {status === 'MASTERED' && (
          <span
            className={cn('flex size-6 shrink-0 items-center justify-center rounded-full', visuals.badge)}
            title="Đã thành thạo"
          >
            <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
          </span>
        )}

        {status === 'LOCKED' && (
          <span
            className={cn('flex size-6 shrink-0 items-center justify-center rounded-full', visuals.badge)}
            title="Chưa mở khóa"
          >
            <Lock className="size-3" aria-hidden="true" />
          </span>
        )}

        {status === 'IN_PROGRESS' && (
          <span
            className="relative flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600"
            title="Đang học"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
          </span>
        )}
      </div>

      {/* Title */}
      <p
        className={cn(
          'mt-2 line-clamp-2 min-h-[2.4rem] text-sm font-semibold leading-snug',
          visuals.title,
        )}
      >
        {data.title}
      </p>

      {/* Progress bar & footer */}
      <div className="mt-2.5 space-y-1.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-500',
              status === 'MASTERED'
                ? 'bg-emerald-500'
                : status === 'IN_PROGRESS'
                  ? 'bg-amber-500'
                  : 'bg-slate-300',
            )}
            style={{ width: `${isLocked ? 0 : status === 'MASTERED' ? 100 : Math.max(8, progressPct)}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[0.68rem]">
          <span
            className={cn(
              'font-medium tabular-nums',
              status === 'MASTERED'
                ? 'text-emerald-700'
                : status === 'IN_PROGRESS'
                  ? 'text-amber-700'
                  : 'text-slate-400',
            )}
          >
            {status === 'MASTERED'
              ? `Đạt ${score}%`
              : status === 'IN_PROGRESS'
                ? `${score}% / ${MASTERY_THRESHOLD}%`
                : 'Cần học tiền kiến'}
          </span>

          {data.relatedLessonCount > 0 && (
            <span className="inline-flex items-center gap-1 text-slate-400">
              <BookOpen className="size-3" aria-hidden="true" />
              {data.relatedLessonCount} bài
            </span>
          )}
        </div>
      </div>

      <Handle
        type="source"
        position={sourcePos}
        isConnectable={false}
        className="!size-2.5 !border-2 !border-white !bg-brand-500 opacity-0"
      />
    </div>
  );
});
