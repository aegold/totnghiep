import { CheckCircle2, Clock, Loader2, Lock, TrendingUp } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { http } from '@/lib/apiClient';
import { ROUTES } from '@/lib/routes';

interface GraphNodeDto {
  id: string;
  title: string;
  description?: string | null;
  topic?: string | null;
}

interface GraphStatusDto {
  nodeId: string;
  status: 'LOCKED' | 'IN_PROGRESS' | 'MASTERED';
  masteryScore: number;
}

interface GraphResponseDto {
  nodes: GraphNodeDto[];
  statuses: GraphStatusDto[];
}

export function StudentProgressPage(): ReactElement {
  const [graph, setGraph] = useState<GraphResponseDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void http
      .get<GraphResponseDto>('/knowledge/graph')
      .then((res) => {
        if (active) setGraph(res);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được dữ liệu tiến độ.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const grouped = useMemo(() => {
    const statusMap = new Map<string, GraphStatusDto>();
    for (const s of graph?.statuses ?? []) statusMap.set(s.nodeId, s);

    const groups = new Map<
      string,
      Array<GraphNodeDto & { status: 'LOCKED' | 'IN_PROGRESS' | 'MASTERED'; masteryScore: number }>
    >();

    for (const node of graph?.nodes ?? []) {
      const topic = node.topic || 'Chuyên đề chung';
      const st = statusMap.get(node.id);
      const list = groups.get(topic) ?? [];
      list.push({
        ...node,
        status: st?.status ?? 'LOCKED',
        masteryScore: st?.masteryScore ?? 0,
      });
      groups.set(topic, list);
    }
    return [...groups.entries()];
  }, [graph]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tiến độ học tập"
        description="Mức độ nắm vững kiến thức theo từng chuyên đề ôn thi THPT."
        icon={TrendingUp}
        actions={
          <Button asChild variant="secondary">
            <Link to={ROUTES.student.skills}>Mở Cây tri thức</Link>
          </Button>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải tiến độ học tập…
        </div>
      ) : grouped.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">Chưa có dữ liệu chuyên đề.</Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {grouped.map(([topic, items]) => {
            const mastered = items.filter((i) => i.status === 'MASTERED').length;
            return (
              <Card key={topic}>
                <CardHeader className="flex-row items-center justify-between gap-2">
                  <CardTitle className="text-base">{topic}</CardTitle>
                  <Badge variant="neutral">
                    {mastered}/{items.length} thành thạo
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[--radius-field] border border-slate-100 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {item.status === 'MASTERED' ? (
                            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                          ) : item.status === 'IN_PROGRESS' ? (
                            <Clock className="size-4 shrink-0 text-amber-500" aria-hidden="true" />
                          ) : (
                            <Lock className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                          )}
                          <span className="truncate text-sm font-medium text-slate-900">
                            {item.title}
                          </span>
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-slate-600">
                          {item.masteryScore}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={
                            item.status === 'MASTERED'
                              ? 'h-full rounded-full bg-emerald-500'
                              : item.status === 'IN_PROGRESS'
                                ? 'h-full rounded-full bg-amber-400'
                                : 'h-full rounded-full bg-slate-300'
                          }
                          style={{ width: `${Math.min(100, Math.max(0, item.masteryScore))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default StudentProgressPage;
