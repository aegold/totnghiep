import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge as FlowEdge,
  type Node as FlowNode,
  type NodeTypes,
} from '@xyflow/react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeftRight,
  GitBranch,
  LayoutList,
  Maximize2,
  Search,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';

import { NodeDetailDrawer } from '@/features/knowledge-graph/components/NodeDetailDrawer';
import { SkillNode } from '@/features/knowledge-graph/components/SkillNode';
import { SkillRoadmapView } from '@/features/knowledge-graph/components/SkillRoadmapView';
import {
  MOCK_KNOWLEDGE_NODES,
  MOCK_LESSONS_BY_NODE,
  MOCK_PREREQUISITE_EDGES,
} from '@/features/knowledge-graph/mock/mockKnowledgeGraph';
import {
  deriveAllStatuses,
  type KnowledgeNodeData,
  type KnowledgeNodeDetail,
  type KnowledgeNodeStatus,
  type RelatedLesson,
  type SkillEdge,
  type SkillNode as SkillNodeType,
} from '@/features/knowledge-graph/types';
import { computeLayout } from '@/features/knowledge-graph/utils/layoutEngine';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { cn } from '@/lib/utils';

import '@xyflow/react/dist/style.css';

const NODE_TYPES: NodeTypes = { skill: SkillNode };

const MINIMAP_COLOURS: Record<KnowledgeNodeStatus, string> = {
  LOCKED: '#cbd5e1',
  IN_PROGRESS: '#fbbf24',
  MASTERED: '#10b981',
};

const SEARCHABLE_FIELDS = ['title', 'topic', 'description'] as const;

const CARD_WIDTH = 256;
const CARD_HEIGHT = 128;

const buildDetail = (
  node: KnowledgeNodeData,
  allNodes: ReadonlyMap<string, KnowledgeNodeData>,
  statuses: ReadonlyMap<string, KnowledgeNodeStatus>,
  lessonsByNodeId: Readonly<Record<string, readonly RelatedLesson[]>>,
): KnowledgeNodeDetail => {
  const derivedStatus: KnowledgeNodeStatus = statuses.get(node.id) ?? 'LOCKED';

  const prerequisiteDetails = node.prerequisites
    .map((id: string) => {
      const prerequisite = allNodes.get(id);
      return {
        id,
        title: prerequisite?.title ?? 'Kỹ năng đã lưu trữ',
        status: statuses.get(id) ?? ('MASTERED' as KnowledgeNodeStatus),
      };
    })
    .sort((a, b) => Number(a.status !== 'MASTERED') - Number(b.status !== 'MASTERED'));

  const blockedBy = prerequisiteDetails
    .filter((prerequisite) => prerequisite.status !== 'MASTERED')
    .map((prerequisite) => prerequisite.title);

  const unlocks = [...allNodes.values()]
    .filter((candidate) => candidate.prerequisites.includes(node.id))
    .map((candidate) => candidate.id);

  return {
    ...node,
    derivedStatus,
    prerequisiteDetails,
    unlocks,
    blockedBy,
    lessons: [...(lessonsByNodeId[node.id] ?? [])],
  };
};

/** Collects all prerequisite ancestors and unlocked descendants of `focusId`. */
function collectRelatedIds(
  focusId: string,
  allNodes: ReadonlyMap<string, KnowledgeNodeData>,
  edges: readonly { source: string; target: string }[],
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>([focusId]);
  const edgeIds = new Set<string>();

  // Walk upward (prerequisites)
  const upQueue = [focusId];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    const n = allNodes.get(cur);
    if (!n) continue;
    for (const prereq of n.prerequisites) {
      edgeIds.add(`${prereq}->${cur}`);
      if (!nodeIds.has(prereq)) {
        nodeIds.add(prereq);
        upQueue.push(prereq);
      }
    }
  }

  // Walk downward (unlocks)
  const downQueue = [focusId];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const e of edges) {
      if (e.source === cur) {
        edgeIds.add(`${e.source}->${e.target}`);
        if (!nodeIds.has(e.target)) {
          nodeIds.add(e.target);
          downQueue.push(e.target);
        }
      }
    }
  }

  return { nodeIds, edgeIds };
}

export interface KnowledgeGraphViewProps {
  nodes?: readonly KnowledgeNodeData[];
  lessonsByNodeId?: Readonly<Record<string, readonly RelatedLesson[]>>;
  prerequisiteEdges?: readonly { source: string; target: string }[];
  onContinueLesson?: (detail: KnowledgeNodeDetail) => void;
  onTakeDiagnostic?: (detail: KnowledgeNodeDetail) => void;
}

export function KnowledgeGraphView({
  nodes = MOCK_KNOWLEDGE_NODES,
  lessonsByNodeId = MOCK_LESSONS_BY_NODE,
  prerequisiteEdges = MOCK_PREREQUISITE_EDGES,
  onContinueLesson,
  onTakeDiagnostic,
}: KnowledgeGraphViewProps): ReactElement {
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedTopic, setSelectedTopic] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'roadmap' | 'graph'>('roadmap');
  const [rankDir, setRankDir] = useState<'TB' | 'LR'>('TB');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const { fitView } = useReactFlow();

  const allNodes: ReadonlyMap<string, KnowledgeNodeData> = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );

  const statuses: ReadonlyMap<string, KnowledgeNodeStatus> = useMemo(
    () => deriveAllStatuses(nodes),
    [nodes],
  );

  // Build subject tabs with mastery counts
  const subjectTabs = useMemo(() => {
    const map = new Map<string, { topic: string; total: number; mastered: number }>();
    for (const node of nodes) {
      const entry = map.get(node.topic) ?? { topic: node.topic, total: 0, mastered: 0 };
      entry.total += 1;
      if (statuses.get(node.id) === 'MASTERED') {
        entry.mastered += 1;
      }
      map.set(node.topic, entry);
    }
    return [...map.values()];
  }, [nodes, statuses]);

  const visibleNodes = useMemo(() => {
    if (selectedTopic === 'ALL') return nodes;
    return nodes.filter((n) => n.topic === selectedTopic);
  }, [nodes, selectedTopic]);

  const visibleNodeSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes],
  );

  const visibleEdges = useMemo(
    () =>
      prerequisiteEdges.filter(
        (e) => visibleNodeSet.has(e.source) && visibleNodeSet.has(e.target),
      ),
    [prerequisiteEdges, visibleNodeSet],
  );

  const layout = useMemo(
    () =>
      computeLayout(visibleNodes, visibleEdges, {
        nodeWidth: CARD_WIDTH,
        nodeHeight: CARD_HEIGHT,
        rankDir,
        nodesep: rankDir === 'TB' ? 44 : 36,
        ranksep: rankDir === 'TB' ? 88 : 96,
        marginx: 32,
        marginy: 32,
      }),
    [visibleNodes, visibleEdges, rankDir],
  );

  // Re-fit view when subject filter or layout direction changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fitView({ padding: 0.16, duration: 320, maxZoom: 1.05 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [selectedTopic, rankDir, visibleNodes.length, fitView]);

  const matchedIds: ReadonlySet<string> = useMemo(() => {
    const query: string = searchTerm.trim().toLowerCase();
    if (query.length === 0) return new Set<string>();
    return new Set(
      visibleNodes
        .filter((node) =>
          SEARCHABLE_FIELDS.some((field) => node[field].toLowerCase().includes(query)),
        )
        .map((node) => node.id),
    );
  }, [searchTerm, visibleNodes]);

  const isSearching: boolean = searchTerm.trim().length > 0;
  const focusId = hoveredId ?? selectedId;

  const related = useMemo(() => {
    if (!focusId || !visibleNodeSet.has(focusId)) return null;
    return collectRelatedIds(focusId, allNodes, visibleEdges);
  }, [focusId, visibleNodeSet, allNodes, visibleEdges]);

  const flowNodes: SkillNodeType[] = useMemo(
    () =>
      visibleNodes.map((node) => {
        const position = layout.positions.get(node.id) ?? { x: 0, y: 0 };
        const status: KnowledgeNodeStatus = statuses.get(node.id) ?? 'LOCKED';
        const isMatch: boolean = !isSearching || matchedIds.has(node.id);
        const isRelated: boolean = related === null || related.nodeIds.has(node.id);
        const dimmed = (isSearching && !isMatch) || (related !== null && !isRelated);

        return {
          id: node.id,
          type: 'skill',
          position,
          data: { ...node, derivedStatus: status, rankDir },
          selected: node.id === selectedId,
          className: cn('transition-opacity duration-150', dimmed && 'opacity-30'),
          ariaLabel: `${node.title}, ${status.toLowerCase()}`,
        };
      }),
    [visibleNodes, layout.positions, statuses, rankDir, isSearching, matchedIds, related, selectedId],
  );

  const flowEdges: SkillEdge[] = useMemo(() => {
    return visibleEdges.map((edge) => {
      const edgeId = `${edge.source}->${edge.target}`;
      const dependent = statuses.get(edge.target) ?? 'LOCKED';
      const isSatisfied = statuses.get(edge.source) === 'MASTERED';
      const isHighlighted = related !== null && related.edgeIds.has(edgeId);
      const isDimmed = related !== null && !isHighlighted;

      const colour: string = isHighlighted
        ? '#4f46e5'
        : isSatisfied
          ? '#10b981'
          : '#94a3b8';

      return {
        id: edgeId,
        source: edge.source,
        target: edge.target,
        data: { prerequisiteId: edge.source },
        type: 'smoothstep',
        animated: isHighlighted || (isSatisfied && dependent !== 'LOCKED'),
        style: {
          stroke: colour,
          strokeWidth: isHighlighted ? 2.5 : isSatisfied ? 2 : 1.75,
          strokeDasharray: isSatisfied || isHighlighted ? undefined : '5 4',
          opacity: isDimmed ? 0.2 : 1,
          transition: 'opacity 150ms, stroke 150ms',
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 15,
          height: 15,
          color: colour,
        },
      };
    });
  }, [visibleEdges, statuses, related]);

  const detail: KnowledgeNodeDetail | null = useMemo(() => {
    if (selectedId === null) return null;
    const node = allNodes.get(selectedId);
    return node === undefined
      ? null
      : buildDetail(node, allNodes, statuses, lessonsByNodeId);
  }, [selectedId, allNodes, statuses, lessonsByNodeId]);

  const counts: Record<KnowledgeNodeStatus, number> = useMemo(() => {
    const tally: Record<KnowledgeNodeStatus, number> = {
      MASTERED: 0,
      IN_PROGRESS: 0,
      LOCKED: 0,
    };
    for (const node of visibleNodes) {
      const s = statuses.get(node.id) ?? 'LOCKED';
      tally[s] += 1;
    }
    return tally;
  }, [visibleNodes, statuses]);

  const totalVisible = visibleNodes.length;
  const masteredPct = totalVisible > 0 ? Math.round((counts.MASTERED / totalVisible) * 100) : 0;

  useEffect(() => {
    if (matchedIds.size !== 1) return undefined;
    const [firstMatch] = [...matchedIds];
    const timer = window.setTimeout(() => {
      fitView({ nodes: [{ id: String(firstMatch) }], duration: 350, maxZoom: 1 });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [matchedIds, fitView]);

  const handleSelectNode = useCallback(
    (nodeId: string): void => {
      const targetNode = allNodes.get(nodeId);
      if (targetNode && selectedTopic !== 'ALL' && targetNode.topic !== selectedTopic) {
        setSelectedTopic(targetNode.topic);
      }
      setSelectedId(nodeId);
      window.setTimeout(() => {
        fitView({ nodes: [{ id: nodeId }], duration: 380, maxZoom: 1.05 });
      }, 120);
    },
    [allNodes, selectedTopic, fitView],
  );

  const clearSelection = useCallback((): void => setSelectedId(null), []);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-[--radius-card] border border-slate-200 bg-white shadow-subtle">
      {/* Top Toolbar */}
      <div className="shrink-0 space-y-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Subject Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Lọc theo môn học">
            <button
              type="button"
              role="tab"
              aria-selected={selectedTopic === 'ALL'}
              onClick={() => setSelectedTopic('ALL')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                selectedTopic === 'ALL'
                  ? 'border-brand-600 bg-brand-600 text-white shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
              )}
            >
              Tất cả ({nodes.length})
            </button>

            {subjectTabs.map((tab) => {
              const theme = getSubjectTheme(tab.topic);
              const active = selectedTopic === tab.topic;
              return (
                <button
                  key={tab.topic}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedTopic(tab.topic)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: theme.dot }}
                    aria-hidden="true"
                  />
                  <span>{theme.shortLabel}</span>
                  <span className={cn('text-[0.65rem] tabular-nums', active ? 'text-slate-300' : 'text-slate-400')}>
                    {tab.mastered}/{tab.total}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search + Layout Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Tìm kiếm kỹ năng…"
                aria-label="Tìm kiếm kỹ năng"
                className="h-8 w-48 rounded-[--radius-field] border border-slate-200 bg-slate-50/70 pl-8 pr-7 text-xs text-slate-900 focus-visible:border-brand-400 focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/20"
              />
              {isSearching && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                  aria-label="Xoá nội dung tìm kiếm"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* View Mode Toggle: Roadmap (default, readable) vs Graph (canvas) */}
            <div className="inline-flex h-8 rounded-[--radius-field] border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('roadmap')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 text-xs font-medium transition-colors',
                  viewMode === 'roadmap'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <LayoutList className="size-3.5" aria-hidden="true" />
                <span>Lộ trình</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 text-xs font-medium transition-colors',
                  viewMode === 'graph'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <GitBranch className="size-3.5" aria-hidden="true" />
                <span>Sơ đồ</span>
              </button>
            </div>

            {viewMode === 'graph' && (
              <>
                <button
                  type="button"
                  onClick={() => setRankDir((d) => (d === 'TB' ? 'LR' : 'TB'))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[--radius-field] border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  title="Đổi hướng sơ đồ"
                >
                  {rankDir === 'TB' ? (
                    <>
                      <ArrowDownUp className="size-3.5 text-slate-500" aria-hidden="true" />
                      <span>Dọc</span>
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="size-3.5 text-slate-500" aria-hidden="true" />
                      <span>Ngang</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => fitView({ padding: 0.16, duration: 350, maxZoom: 1.05 })}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[--radius-field] border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  title="Căn giữa toàn bộ sơ đồ"
                >
                  <Maximize2 className="size-3.5 text-slate-500" aria-hidden="true" />
                  <span className="hidden sm:inline">Căn giữa</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mastery Progress + Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex min-w-[220px] flex-1 items-center gap-3">
            <div className="h-2 max-w-xs flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${masteredPct}%` }}
              />
            </div>
            <span className="font-medium tabular-nums text-slate-600">
              Hoàn thành {counts.MASTERED}/{totalVisible} kỹ năng ({masteredPct}%)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[0.7rem] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
              Đã thành thạo ({counts.MASTERED})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-amber-400" aria-hidden="true" />
              Đang học ({counts.IN_PROGRESS})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full border border-dashed border-slate-400 bg-slate-200" aria-hidden="true" />
              Chưa mở khóa ({counts.LOCKED})
            </span>
          </div>
        </div>

        {layout.cycleDetected && (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-[--radius-field] border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {layout.cycleIds.length > 0
              ? `Phát hiện vòng lặp tiền kiến (${layout.cycleIds.join(' → ')}). Đang hiển thị bố cục đơn giản hơn.`
              : 'Một số kỹ năng không thể được bố trí tự động. Đang hiển thị bố cục đơn giản hơn.'}
          </p>
        )}
      </div>

      {/* Main Content: Roadmap (default) or Graph Canvas */}
      {viewMode === 'roadmap' ? (
        <SkillRoadmapView
          nodes={visibleNodes}
          allNodes={allNodes}
          statuses={statuses}
          selectedId={selectedId}
          searchTerm={searchTerm}
          onSelectNode={(id) => setSelectedId(id)}
        />
      ) : (
        <div className="relative min-h-0 flex-1 bg-slate-50/60">
          <ReactFlow
            nodes={flowNodes as unknown as FlowNode[]}
            edges={flowEdges as unknown as FlowEdge[]}
            nodeTypes={NODE_TYPES}
            onNodeClick={(_event: unknown, node: { id: string }) => setSelectedId(node.id)}
            onNodeMouseEnter={(_event: unknown, node: { id: string }) => setHoveredId(node.id)}
            onNodeMouseLeave={() => setHoveredId(null)}
            onPaneClick={clearSelection}
            fitView
            fitViewOptions={{ padding: 0.16, maxZoom: 1.05 }}
            minZoom={0.25}
            maxZoom={1.75}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable
            deleteKeyCode={null}
            zoomOnScroll={false}
            panOnScroll
            panOnDrag
            selectionOnDrag={false}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.25} color="#cbd5e1" />
            <Controls showInteractive={false} position="bottom-right" />
            <MiniMap
              pannable
              zoomable
              position="bottom-left"
              nodeColor={(node: FlowNode): string => {
                const status = (node.data as { derivedStatus?: KnowledgeNodeStatus }).derivedStatus;
                return MINIMAP_COLOURS[status ?? 'LOCKED'];
              }}
              nodeStrokeWidth={0}
              maskColor="rgb(248 250 252 / 0.78)"
              className="!rounded-lg !border !border-slate-200 !bg-white !shadow-sm"
            />
          </ReactFlow>
        </div>
      )}

      <NodeDetailDrawer
        detail={detail}
        onOpenChange={(open: boolean) => {
          if (!open) {
            clearSelection();
          }
        }}
        onContinueLesson={onContinueLesson ?? ((): void => undefined)}
        onTakeDiagnostic={onTakeDiagnostic ?? ((): void => undefined)}
        onSelectNode={handleSelectNode}
      />
    </div>
  );
}

export function KnowledgeGraphViewProvider(props: KnowledgeGraphViewProps): ReactElement {
  return (
    <ReactFlowProvider>
      <KnowledgeGraphView {...props} />
    </ReactFlowProvider>
  );
}

export default KnowledgeGraphViewProvider;
