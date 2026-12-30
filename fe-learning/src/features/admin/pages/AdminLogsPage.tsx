import {
  AlertCircle,
  Bug,
  ChevronDown,
  ChevronRight,
  Download,
  RefreshCw,
  ScrollText,
  Search,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { http } from '@/lib/apiClient';
import { reportClientError } from '@/lib/clientErrorReporter';
import { cn } from '@/lib/utils';

type LogSource = 'ALL' | 'FE' | 'BE' | 'AI';
type LogLevel = 'ALL' | 'ERROR' | 'WARN' | 'INFO';

interface LogEntry {
  timestamp: string;
  source: 'FE' | 'BE' | 'AI';
  level: string;
  logger: string;
  message: string;
  stackTrace?: string | null;
  url?: string | null;
  username?: string | null;
}

interface LogCounts {
  total: number;
  error: number;
  warn: number;
  info: number;
}

interface LogsResponse {
  logs: LogEntry[];
  counts: Record<'FE' | 'BE' | 'AI', LogCounts>;
}

const SOURCE_STYLE: Record<'FE' | 'BE' | 'AI', string> = {
  FE: 'border-sky-200 bg-sky-50 text-sky-700',
  BE: 'border-violet-200 bg-violet-50 text-violet-700',
  AI: 'border-amber-200 bg-amber-50 text-amber-700',
};

const LEVEL_BADGE: Record<string, 'danger' | 'warning' | 'neutral'> = {
  ERROR: 'danger',
  CRITICAL: 'danger',
  WARN: 'warning',
  INFO: 'neutral',
};

function fmtTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('vi-VN', { hour12: false });
  } catch {
    return iso;
  }
}

export function AdminLogsPage(): ReactElement {
  const [source, setSource] = useState<LogSource>('ALL');
  const [level, setLevel] = useState<LogLevel>('ALL');
  const [query, setQuery] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [counts, setCounts] = useState<Record<'FE' | 'BE' | 'AI', LogCounts>>({
    FE: { total: 0, error: 0, warn: 0, info: 0 },
    BE: { total: 0, error: 0, warn: 0, info: 0 },
    AI: { total: 0, error: 0, warn: 0, info: 0 },
  });
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        source,
        level,
        q: query.trim(),
        limit: '200',
      });
      const res = await http.get<LogsResponse>(`/admin/system/logs?${qs.toString()}`);
      if (res) {
        setLogs(Array.isArray(res.logs) ? res.logs : []);
        if (res.counts) setCounts(res.counts);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được nhật ký hệ thống.');
    } finally {
      setLoading(false);
    }
  }, [source, level, query]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void loadLogs();
    }, 10000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadLogs]);

  const handleClear = async (): Promise<void> => {
    await http.delete(`/admin/system/logs?source=${source}`);
    setExpanded({});
    void loadLogs();
  };

  const handleExportJson = (): void => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lms-logs-${source.toLowerCase()}-${level.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTestFeError = (): void => {
    reportClientError({
      level: 'ERROR',
      source: 'admin-self-test',
      message: '[Kiểm tra] Lỗi mẫu Frontend telemetry do Admin kích hoạt.',
      stackTrace: 'Error: Self-test telemetry\n    at AdminLogsPage (AdminLogsPage.tsx:1)',
    });
    window.setTimeout(() => void loadLogs(), 400);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nhật ký & Log lỗi (FE · BE · AI)"
        description="Trung tâm theo dõi lỗi thời gian thực của Frontend, Spring Boot Backend và dịch vụ FastAPI AI / OCR."
        icon={ScrollText}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleTestFeError}>
              <Bug className="size-4" aria-hidden="true" />
              Test lỗi FE
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportJson} disabled={logs.length === 0}>
              <Download className="size-4" aria-hidden="true" />
              Xuất JSON
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleClear()}>
              <Trash2 className="size-4" aria-hidden="true" />
              Xóa đệm
            </Button>
            <Button size="sm" onClick={() => void loadLogs()}>
              <RefreshCw className={cn('size-4', loading && 'animate-spin')} aria-hidden="true" />
              Làm mới
            </Button>
          </div>
        }
      />

      {/* Error Summary Pills */}
      <div className="grid gap-3 sm:grid-cols-3">
        {(['FE', 'BE', 'AI'] as const).map((s) => (
          <Card
            key={s}
            onClick={() => setSource(s === source ? 'ALL' : s)}
            className={cn(
              'cursor-pointer p-4 transition-colors',
              source === s ? 'border-brand-500 ring-1 ring-brand-500' : 'hover:bg-slate-50',
            )}
          >
            <div className="flex items-center justify-between">
              <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold', SOURCE_STYLE[s])}>
                {s === 'FE' ? 'Frontend (Browser)' : s === 'BE' ? 'Backend (Spring Boot)' : 'AI / OCR (FastAPI)'}
              </span>
              <span className="text-xs text-slate-400">{counts[s]?.total ?? 0} dòng</span>
            </div>
            <div className="mt-3 flex items-center gap-4 text-sm">
              <span className="font-semibold text-rose-600">{counts[s]?.error ?? 0} ERROR</span>
              <span className="font-medium text-amber-600">{counts[s]?.warn ?? 0} WARN</span>
              <span className="text-slate-500">{counts[s]?.info ?? 0} INFO</span>
            </div>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 'FE', 'BE', 'AI'] as LogSource[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSource(s)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-xs font-medium',
                source === s
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {s === 'ALL' ? 'Tất cả nguồn' : s}
            </button>
          ))}
          <span className="mx-1 text-slate-300">|</span>
          {(['ALL', 'ERROR', 'WARN', 'INFO'] as LogLevel[]).map((lv) => (
            <button
              key={lv}
              type="button"
              onClick={() => setLevel(lv)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-xs font-medium',
                level === lv
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {lv === 'ALL' ? 'Mọi mức độ' : lv}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-brand-600"
            />
            Tự động làm mới (10s)
          </label>
          <div className="relative w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lọc theo từ khóa…"
              className="pl-9 text-sm"
            />
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Log Stream */}
      <Card>
        <CardContent className="p-0">
          {logs.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-slate-500">
              <AlertCircle className="size-6 text-slate-300" aria-hidden="true" />
              Chưa có bản ghi log nào khớp bộ lọc hiện tại.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {logs.map((entry, idx) => {
                const hasDetails = Boolean(entry.stackTrace || entry.url || entry.username);
                const isOpen = Boolean(expanded[idx]);
                return (
                  <div key={`${entry.source}-${entry.timestamp}-${idx}`} className="px-4 py-3 hover:bg-slate-50/70">
                    <div
                      className={cn('flex items-start gap-3', hasDetails && 'cursor-pointer')}
                      onClick={() => {
                        if (hasDetails) {
                          setExpanded((prev) => ({ ...prev, [idx]: !prev[idx] }));
                        }
                      }}
                    >
                      <div className="mt-0.5 w-4 shrink-0 text-slate-400">
                        {hasDetails ? (
                          isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />
                        ) : null}
                      </div>
                      <span className="w-36 shrink-0 font-mono text-[11px] text-slate-500">
                        {fmtTime(entry.timestamp)}
                      </span>
                      <span
                        className={cn(
                          'w-10 shrink-0 rounded border py-0.5 text-center text-[10px] font-bold',
                          SOURCE_STYLE[entry.source],
                        )}
                      >
                        {entry.source}
                      </span>
                      <Badge variant={LEVEL_BADGE[entry.level] ?? 'neutral'} className="shrink-0">
                        {entry.level}
                      </Badge>
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-mono text-xs text-slate-900">{entry.message}</p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">{entry.logger}</p>
                      </div>
                    </div>

                    {isOpen && hasDetails && (
                      <div className="ml-8 mt-2 space-y-2 rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
                        {(entry.url || entry.username) && (
                          <div className="flex flex-wrap gap-4 text-[11px] text-slate-300">
                            {entry.url && <span>URL: {entry.url}</span>}
                            {entry.username && <span>User ID: {entry.username}</span>}
                          </div>
                        )}
                        {entry.stackTrace && (
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-rose-200">
                            {entry.stackTrace}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default AdminLogsPage;
