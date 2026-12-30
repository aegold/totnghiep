import {
  Activity,
  AlertTriangle,
  BookOpen,
  Bot,
  Cpu,
  Database,
  FileStack,
  HardDrive,
  RefreshCw,
  ScrollText,
  Server,
  UserCog,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { StatCard } from '@/components/layout/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { useAuth } from '@/hooks/useAuth';
import { http } from '@/lib/apiClient';
import { getRoleLabel, getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { cn } from '@/lib/utils';

interface ProviderStatus {
  id: string;
  name: string;
  role: string;
  model: string;
  endpoint: string;
  apiKeyConfigured: boolean;
  apiKeyMasked?: string | null;
  status: string;
  latencyMs?: number | null;
  detail?: string | null;
}

interface OverviewResponse {
  jvm: {
    status: string;
    javaVersion: string;
    osName: string;
    cpuCores: number;
    systemLoad: number | null;
    uptimeSeconds: number;
    heapUsedMb: number;
    heapMaxMb: number;
    heapUsedPct: number;
    diskPath: string;
    diskUsedGb: number;
    diskTotalGb: number;
  };
  database: {
    status: string;
    latencyMs?: number;
    version?: string;
    sizeMb?: number;
    tableCount?: number;
    activeConnections?: number;
    error?: string;
  };
  redis: {
    status: string;
    endpoint: string;
    latencyMs?: number;
    error?: string;
  };
  aiService: {
    status: string;
    uptimeSeconds?: number;
    pythonVersion?: string;
    rssMemoryMb?: number;
    providerMode?: string;
    ocrService?: {
      url?: string;
      status: string;
      latencyMs?: number | null;
      detail?: string | null;
    };
    chromaDb?: {
      path?: string;
      status: string;
      chunks?: number;
      chunkSize?: number;
    };
    providers?: ProviderStatus[];
    error?: string;
  };
  inventory: {
    totalUsers: number;
    usersByRole: { roleCode: string; count: number }[];
    totalSubjects: number;
    totalCourses: number;
    totalChapters: number;
    totalLessons: number;
    totalMaterials: number;
    indexedMaterials: number;
    totalNodes: number;
    totalExams: number;
    totalQuestions: number;
    totalSubmissions: number;
    totalAnswers: number;
    questionsByType: { type: string; count: number }[];
    bySubject: {
      code: string;
      name: string;
      nodes: number;
      chapters: number;
      lessons: number;
      materials: number;
      exams: number;
      questions: number;
      submissions: number;
    }[];
  };
  logCounts: Record<'FE' | 'BE' | 'AI', { total: number; error: number; warn: number; info: number }>;
}

function fmtUptime(sec?: number): string {
  if (!sec && sec !== 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
}

function statusBadgeVariant(status?: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'UP') return 'success';
  if (status === 'CONFIGURED') return 'neutral';
  if (status === 'DEGRADED') return 'warning';
  if (status === 'DOWN') return 'danger';
  return 'neutral';
}

function statusLabel(status?: string): string {
  switch (status) {
    case 'UP':
      return 'Online';
    case 'DOWN':
      return 'Mất kết nối';
    case 'DEGRADED':
      return 'Cảnh báo';
    case 'CONFIGURED':
      return 'Đã cấu hình';
    case 'UNCONFIGURED':
      return 'Chưa cấu hình';
    default:
      return status ?? '—';
  }
}

export function AdminDashboard(): ReactElement {
  const { user } = useAuth();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [probing, setProbing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async (probe: boolean) => {
    if (probe) setProbing(true);
    else setLoading(true);
    try {
      const res = await http.get<OverviewResponse>(`/admin/system/overview?probe=${probe}`);
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được dữ liệu hạ tầng.');
    } finally {
      setLoading(false);
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const totalErrors =
    (data?.logCounts?.FE?.error ?? 0) +
    (data?.logCounts?.BE?.error ?? 0) +
    (data?.logCounts?.AI?.error ?? 0);

  const sortedSubjects = [...(data?.inventory?.bySubject ?? [])].sort(
    (a, b) => getSubjectTheme(a.code).order - getSubjectTheme(b.code).order,
  );

  const diskPct =
    data?.jvm && data.jvm.diskTotalGb > 0
      ? Math.round((data.jvm.diskUsedGb / data.jvm.diskTotalGb) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trung tâm Quản trị Hạ tầng"
        description={`Giám sát tài nguyên máy chủ, kết nối LLM/OCR, kho đề thi & log lỗi · ${user?.email ?? 'Admin'}`}
        icon={Server}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" asChild>
              <Link to={ROUTES.admin.logs}>
                <ScrollText className="size-4" aria-hidden="true" />
                Xem Log lỗi ({totalErrors})
              </Link>
            </Button>
            <Button onClick={() => void loadOverview(true)} disabled={probing}>
              <RefreshCw className={cn('size-4', probing && 'animate-spin')} aria-hidden="true" />
              {probing ? 'Đang ping LLM…' : 'Kiểm tra kết nối (Live Ping)'}
            </Button>
          </div>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* KPI Summary */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Tình trạng Hạ tầng"
          value={
            loading
              ? '…'
              : data?.database?.status === 'UP' && data?.aiService?.status === 'UP'
                ? 'Ổn định'
                : 'Cần kiểm tra'
          }
          icon={Activity}
          tone={data?.database?.status === 'UP' && data?.aiService?.status === 'UP' ? 'success' : 'warning'}
        />
        <StatCard
          label="Tổng tài khoản"
          value={data?.inventory?.totalUsers ?? '—'}
          icon={UserCog}
          tone="brand"
        />
        <StatCard
          label="Đề thi / Câu hỏi"
          value={data ? `${data.inventory.totalExams} / ${data.inventory.totalQuestions}` : '—'}
          icon={FileStack}
          tone="brand"
        />
        <Link to={ROUTES.admin.logs} className="block">
          <StatCard
            label="Lỗi ghi nhận (FE/BE/AI)"
            value={data ? String(totalErrors) : '—'}
            icon={AlertTriangle}
            tone={totalErrors > 0 ? 'warning' : 'success'}
          />
        </Link>
      </div>

      {/* Infrastructure Services Matrix */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {/* JVM & Host */}
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Cpu className="size-4 text-brand-600" />
              Backend JVM &amp; Host
            </CardTitle>
            <Badge variant={statusBadgeVariant(data?.jvm?.status)}>{statusLabel(data?.jvm?.status)}</Badge>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-slate-600">
            <div className="space-y-1">
              <div className="flex justify-between">
                <span>Heap RAM</span>
                <span className="font-mono font-medium text-slate-900">
                  {data?.jvm?.heapUsedMb ?? 0} / {data?.jvm?.heapMaxMb ?? 0} MB ({data?.jvm?.heapUsedPct ?? 0}%)
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-brand-600"
                  style={{ width: `${Math.min(100, data?.jvm?.heapUsedPct ?? 0)}%` }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between">
                <span>Ổ đĩa ({data?.jvm?.diskPath ?? '/'})</span>
                <span className="font-mono font-medium text-slate-900">
                  {data?.jvm?.diskUsedGb ?? 0} / {data?.jvm?.diskTotalGb ?? 0} GB ({diskPct}%)
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.min(100, diskPct)}%` }} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1 pt-1 text-[11px]">
              <span>Java: <b>{data?.jvm?.javaVersion ?? '—'}</b></span>
              <span>CPU: <b>{data?.jvm?.cpuCores ?? '—'} cores</b></span>
              <span>Load: <b>{data?.jvm?.systemLoad ?? '—'}</b></span>
              <span>Uptime: <b>{fmtUptime(data?.jvm?.uptimeSeconds)}</b></span>
            </div>
          </CardContent>
        </Card>

        {/* MySQL */}
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Database className="size-4 text-emerald-600" />
              MySQL Database
            </CardTitle>
            <Badge variant={statusBadgeVariant(data?.database?.status)}>
              {statusLabel(data?.database?.status)}
            </Badge>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2 text-xs text-slate-600">
            <div><span className="text-slate-400">Ping:</span> <b className="font-mono text-slate-900">{data?.database?.latencyMs ?? '—'} ms</b></div>
            <div><span className="text-slate-400">Dung lượng:</span> <b className="text-slate-900">{data?.database?.sizeMb ?? '—'} MB</b></div>
            <div><span className="text-slate-400">Số bảng:</span> <b className="text-slate-900">{data?.database?.tableCount ?? '—'}</b></div>
            <div><span className="text-slate-400">Kết nối:</span> <b className="text-slate-900">{data?.database?.activeConnections ?? '—'}</b></div>
            <div className="col-span-2 truncate text-[11px] text-slate-500">
              Version: {data?.database?.version ?? '—'}
            </div>
          </CardContent>
        </Card>

        {/* Redis + AI + OCR + Chroma */}
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <HardDrive className="size-4 text-amber-600" />
              Cache, AI &amp; OCR Services
            </CardTitle>
            <Badge variant={statusBadgeVariant(data?.aiService?.status)}>
              AI: {statusLabel(data?.aiService?.status)}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-600">
            <div className="flex items-center justify-between">
              <span>Redis ({data?.redis?.endpoint ?? '127.0.0.1:6379'})</span>
              <Badge variant={statusBadgeVariant(data?.redis?.status)}>
                {statusLabel(data?.redis?.status)} {data?.redis?.latencyMs != null ? `${data.redis.latencyMs}ms` : ''}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>OCR Service (:8006)</span>
              <Badge variant={statusBadgeVariant(data?.aiService?.ocrService?.status)}>
                {statusLabel(data?.aiService?.ocrService?.status)}{' '}
                {data?.aiService?.ocrService?.latencyMs != null
                  ? `${data.aiService.ocrService.latencyMs}ms`
                  : ''}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>ChromaDB RAG</span>
              <Badge variant={statusBadgeVariant(data?.aiService?.chromaDb?.status)}>
                {data?.aiService?.chromaDb?.chunks ?? 0} chunks
              </Badge>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
              <span>Python {data?.aiService?.pythonVersion ?? '—'} · RAM {data?.aiService?.rssMemoryMb ?? '—'} MB</span>
              <span>Uptime {fmtUptime(data?.aiService?.uptimeSeconds)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Connected LLMs */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="size-4 text-brand-600" />
              Các LLM &amp; Mô hình AI đang kết nối
            </CardTitle>
            <p className="mt-0.5 text-xs text-slate-500">
              Chế độ: <b>{data?.aiService?.providerMode ?? 'auto'}</b> · API Key luôn được che giấu bảo mật. Bấm <b>Kiểm tra kết nối</b> để ping trực tiếp.
            </p>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Nhà cung cấp</th>
                <th className="px-4 py-2.5">Vai trò</th>
                <th className="px-4 py-2.5">Model</th>
                <th className="px-4 py-2.5">Endpoint</th>
                <th className="px-4 py-2.5">API Key</th>
                <th className="px-4 py-2.5">Độ trễ</th>
                <th className="px-4 py-2.5">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {(data?.aiService?.providers ?? []).map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{p.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{p.role}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-800">{p.model}</td>
                  <td className="max-w-[200px] truncate px-4 py-2.5 font-mono text-[11px] text-slate-500">
                    {p.endpoint}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                    {p.apiKeyConfigured ? p.apiKeyMasked ?? 'Configured' : 'Chưa nhập'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">
                    {p.latencyMs != null ? `${p.latencyMs} ms` : '—'}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={statusBadgeVariant(p.status)}>{statusLabel(p.status)}</Badge>
                  </td>
                </tr>
              ))}
              {(!data?.aiService?.providers || data.aiService.providers.length === 0) && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    {data?.aiService?.error ?? 'Đang tải danh sách LLM…'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Academic Inventory & Question Breakdown */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpen className="size-4 text-brand-600" />
              Thống kê Kho Môn học, Đề thi &amp; Câu hỏi ({sortedSubjects.length} môn)
            </CardTitle>
            <span className="text-xs text-slate-500">
              {data?.inventory?.totalSubmissions ?? 0} lượt nộp bài · {data?.inventory?.totalAnswers ?? 0} câu trả lời
            </span>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-slate-200 bg-slate-50 text-xs font-medium uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Môn học</th>
                  <th className="px-3 py-2.5 text-right">Nút KT</th>
                  <th className="px-3 py-2.5 text-right">Chương</th>
                  <th className="px-3 py-2.5 text-right">Bài học</th>
                  <th className="px-3 py-2.5 text-right">Tài liệu</th>
                  <th className="px-3 py-2.5 text-right">Đề thi</th>
                  <th className="px-3 py-2.5 text-right">Câu hỏi</th>
                  <th className="px-4 py-2.5 text-right">Lượt nộp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sortedSubjects.map((s) => {
                  const theme = getSubjectTheme(s.code);
                  return (
                    <tr key={s.code} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-medium text-slate-900">
                        <span className="inline-flex items-center gap-2">
                          <span className="size-2 rounded-full" style={{ backgroundColor: theme.dot }} />
                          {getSubjectLabel(s.code)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{s.nodes}</td>
                      <td className="px-3 py-2 text-right font-mono">{s.chapters}</td>
                      <td className="px-3 py-2 text-right font-mono">{s.lessons}</td>
                      <td className="px-3 py-2 text-right font-mono">{s.materials}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-brand-700">{s.exams}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">{s.questions}</td>
                      <td className="px-4 py-2 text-right font-mono text-slate-600">{s.submissions}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Phân loại Câu hỏi ({data?.inventory?.totalQuestions ?? 0})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {(data?.inventory?.questionsByType ?? []).map((qt) => {
                const total = data?.inventory?.totalQuestions || 1;
                const pct = Math.round((qt.count / total) * 100);
                return (
                  <div key={qt.type} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-700">
                        {QUESTION_TYPE_LABEL[qt.type as keyof typeof QUESTION_TYPE_LABEL] ?? qt.type}
                      </span>
                      <span className="font-mono font-medium text-slate-900">
                        {qt.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Phân bổ Tài khoản</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {(data?.inventory?.usersByRole ?? []).map((r) => (
                <div key={r.roleCode} className="flex items-center justify-between">
                  <Badge variant="neutral">{getRoleLabel(r.roleCode)}</Badge>
                  <span className="font-mono font-semibold text-slate-900">{r.count}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                <span>Học liệu đã index RAG</span>
                <span className="font-mono font-medium text-emerald-700">
                  {data?.inventory?.indexedMaterials ?? 0} / {data?.inventory?.totalMaterials ?? 0}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;
