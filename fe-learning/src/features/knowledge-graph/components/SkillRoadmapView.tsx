import { BookOpen, CheckCircle2, Lock, PlayCircle } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';

import { MASTERY_THRESHOLD } from '@/features/knowledge-graph/types';
import type {
  KnowledgeNodeData,
  KnowledgeNodeStatus,
} from '@/features/knowledge-graph/types';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { cn } from '@/lib/utils';

export interface SkillRoadmapViewProps {
  nodes: readonly KnowledgeNodeData[];
  allNodes: ReadonlyMap<string, KnowledgeNodeData>;
  statuses: ReadonlyMap<string, KnowledgeNodeStatus>;
  selectedId: string | null;
  searchTerm: string;
  onSelectNode: (nodeId: string) => void;
}

/** Computes topological depth (0 = foundation, 1+ = dependent). */
function computeOrderedNodes(
  subjectNodes: readonly KnowledgeNodeData[],
): Array<{ node: KnowledgeNodeData; step: number }> {
  const localIds = new Set(subjectNodes.map((n) => n.id));
  const nodeMap = new Map(subjectNodes.map((n) => [n.id, n]));
  const memo = new Map<string, number>();

  const depthOf = (id: string, seen: Set<string>): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const node = nodeMap.get(id);
    if (!node) return 0;
    const localPrereqs = node.prerequisites.filter((p) => localIds.has(p));
    const d =
      localPrereqs.length === 0
        ? 0
        : 1 + Math.max(...localPrereqs.map((p) => depthOf(p, new Set(seen))));
    memo.set(id, d);
    return d;
  };

  return [...subjectNodes]
    .map((node) => ({ node, step: depthOf(node.id, new Set()) + 1 }))
    .sort((a, b) => a.step - b.step);
}

export function SkillRoadmapView({
  nodes,
  allNodes,
  statuses,
  selectedId,
  searchTerm,
  onSelectNode,
}: SkillRoadmapViewProps): ReactElement {
  const query = searchTerm.trim().toLowerCase();

  const filteredNodes = useMemo(() => {
    if (!query) return nodes;
    return nodes.filter(
      (n) =>
        n.title.toLowerCase().includes(query) ||
        n.topic.toLowerCase().includes(query) ||
        n.description.toLowerCase().includes(query),
    );
  }, [nodes, query]);

  const sections = useMemo(() => {
    const byTopic = new Map<string, KnowledgeNodeData[]>();
    for (const n of filteredNodes) {
      const list = byTopic.get(n.topic) ?? [];
      list.push(n);
      byTopic.set(n.topic, list);
    }
    return [...byTopic.entries()].map(([topic, list]) => ({
      topic,
      theme: getSubjectTheme(topic),
      items: computeOrderedNodes(list),
      total: list.length,
      mastered: list.filter((n) => statuses.get(n.id) === 'MASTERED').length,
    }));
  }, [filteredNodes, statuses]);

  if (sections.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-medium text-slate-700">
          Không tìm thấy kỹ năng phù hợp với &ldquo;{searchTerm}&rdquo;.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Thử xóa từ khóa tìm kiếm hoặc chọn môn học khác.
        </p>
      </div>
    );
  }

  return (
    <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto bg-white">
      <div className="divide-y divide-slate-200">
        {sections.map((section) => {
          const pct =
            section.total > 0 ? Math.round((section.mastered / section.total) * 100) : 0;

          return (
            <section key={section.topic} className="px-4 py-4 sm:px-6">
              {/* Compact Subject Header */}
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-4 w-1 rounded-full"
                    style={{ backgroundColor: section.theme.dot }}
                    aria-hidden="true"
                  />
                  <h2 className="text-sm font-semibold text-slate-900">{section.topic}</h2>
                  <span className="text-xs tabular-nums text-slate-500">
                    {section.mastered}/{section.total} kỹ năng
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-[width] duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-8 text-right text-xs font-medium tabular-nums text-slate-600">
                    {pct}%
                  </span>
                </div>
              </div>

              {/* Dense, full-width skill rows (no nested cards, no empty grid cells) */}
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                {section.items.map(({ node, step }) => {
                  const status = statuses.get(node.id) ?? 'LOCKED';
                  const isLocked = status === 'LOCKED';
                  const isMastered = status === 'MASTERED';
                  const isSelected = selectedId === node.id;
                  const score = Number.isFinite(node.masteryScore) ? node.masteryScore : 0;
                  const barPct = isLocked
                    ? 0
                    : isMastered
                      ? 100
                      : Math.max(6, Math.min(100, Math.round((score / MASTERY_THRESHOLD) * 100)));

                  const prereqNames = node.prerequisites
                    .map((pid) => allNodes.get(pid)?.title ?? pid)
                    .join(', ');

                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => onSelectNode(node.id)}
                      className={cn(
                        'group flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500',
                        isSelected
                          ? 'bg-brand-50/70'
                          : isLocked
                            ? 'bg-slate-50/50 hover:bg-slate-100/70'
                            : 'hover:bg-slate-50',
                      )}
                    >
                      {/* Step & Status Icon */}
                      <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-slate-400">
                        {step}
                      </span>

                      <span className="shrink-0" aria-hidden="true">
                        {isMastered ? (
                          <CheckCircle2 className="size-4 text-emerald-600" />
                        ) : isLocked ? (
                          <Lock className="size-4 text-slate-400" />
                        ) : (
                          <PlayCircle className="size-4 text-amber-500" />
                        )}
                      </span>

                      {/* Main Title + Prerequisite Context */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <span
                            className={cn(
                              'text-sm font-medium',
                              isLocked
                                ? 'text-slate-600'
                                : 'text-slate-900 group-hover:text-brand-700',
                            )}
                          >
                            {node.title}
                          </span>
                          {prereqNames && (
                            <span className="truncate text-xs text-slate-400">
                              Sau: {prereqNames}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right Meta Columns */}
                      <div className="flex shrink-0 items-center gap-4">
                        {node.relatedLessonCount > 0 && (
                          <span className="hidden items-center gap-1 text-xs text-slate-500 sm:inline-flex">
                            <BookOpen className="size-3.5 text-slate-400" aria-hidden="true" />
                            {node.relatedLessonCount} bài
                          </span>
                        )}

                        <div className="flex w-28 items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={cn(
                                'h-full rounded-full transition-[width] duration-300',
                                isMastered
                                  ? 'bg-emerald-500'
                                  : isLocked
                                    ? 'bg-slate-200'
                                    : 'bg-amber-500',
                              )}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span
                            className={cn(
                              'w-10 text-right text-xs font-medium tabular-nums',
                              isMastered
                                ? 'text-emerald-700'
                                : isLocked
                                  ? 'text-slate-400'
                                  : 'text-amber-700',
                            )}
                          >
                            {isLocked ? 'Khóa' : `${score}%`}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
