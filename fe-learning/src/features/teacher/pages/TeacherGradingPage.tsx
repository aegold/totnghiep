import { CheckCircle2, Download, Eye, Gauge, Loader2, Search, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { http } from '@/lib/apiClient';
import { getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import type { QuestionType } from '@/features/question-engine';
import { formatDate } from '@/lib/utils';

interface TeacherSubmissionRow {
  submissionId: number;
  examId: number;
  examTitle: string;
  subjectCode: string;
  studentName: string;
  studentEmail: string;
  earnedPoints: number;
  maxPoints: number;
  scorePercent: number;
  tabSwitchCount: number;
  submittedAt: string | null;
}

interface SubmissionAnswerDetail {
  orderIndex: number;
  versionId: number;
  questionType: string;
  contentPayload: Record<string, unknown>;
  solutionPayload: Record<string, unknown>;
  studentAnswerPayload: Record<string, unknown>;
  earnedPoints: number;
  maxPoints: number;
  correct: boolean;
}

interface SubmissionDetailDto {
  submissionId: number;
  examId: number;
  examTitle: string;
  subjectCode: string;
  studentName: string;
  studentEmail: string;
  earnedPoints: number;
  maxPoints: number;
  scorePercent: number;
  tabSwitchCount: number;
  submittedAt: string | null;
  answers: SubmissionAnswerDetail[];
}

export function TeacherGradingPage(): ReactElement {
  const [rows, setRows] = useState<TeacherSubmissionRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');

  const [selected, setSelected] = useState<SubmissionDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    void http
      .get<TeacherSubmissionRow[]>('/teacher/grading')
      .then((res) => {
        if (active) setRows(Array.isArray(res) ? res : []);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách bài nộp.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (r.subjectCode) set.add(r.subjectCode);
    }
    return Array.from(set);
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const matchSub = subjectFilter === 'ALL' || r.subjectCode === subjectFilter;
      const matchText =
        !q ||
        r.studentName.toLowerCase().includes(q) ||
        r.studentEmail.toLowerCase().includes(q) ||
        r.examTitle.toLowerCase().includes(q);
      return matchSub && matchText;
    });
  }, [rows, query, subjectFilter]);

  const openDetail = async (submissionId: number): Promise<void> => {
    setLoadingDetail(true);
    try {
      const res = await http.get<SubmissionDetailDto>(`/teacher/grading/${submissionId}`);
      setSelected(res);
    } catch {
      setSelected(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleExportCsv = (): void => {
    const header = ['Học sinh', 'Email', 'Môn học', 'Đề thi', 'Điểm đạt', 'Điểm tối đa', 'Tỉ lệ (%)', 'Chuyển tab', 'Thời gian nộp'];
    const escapeCsv = (val: string | number): string => `"${String(val).replace(/"/g, '""')}"`;
    const list = rows.filter((r) => {
      if (subjectFilter !== 'ALL' && r.subjectCode !== subjectFilter) return false;
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return r.studentName.toLowerCase().includes(q) || r.examTitle.toLowerCase().includes(q);
    });
    const csvLines = [
      header.map(escapeCsv).join(','),
      ...list.map((r) =>
        [
          r.studentName,
          r.studentEmail,
          getSubjectLabel(r.subjectCode),
          r.examTitle,
          r.earnedPoints.toFixed(1),
          r.maxPoints.toFixed(1),
          r.scorePercent.toFixed(1),
          r.tabSwitchCount,
          r.submittedAt ? formatDate(r.submittedAt) : '',
        ]
          .map(escapeCsv)
          .join(','),
      ),
    ];
    // Prefix UTF-8 BOM so Microsoft Excel renders Vietnamese accents properly.
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bang-diem-${subjectFilter.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kết quả & Chấm điểm"
        description="Danh sách các bài thi của học sinh. Bấm vào từng bài nộp để xem chi tiết từng câu."
        icon={Gauge}
        actions={
          <Button variant="secondary" onClick={handleExportCsv} disabled={rows.length === 0}>
            <Download className="size-4" aria-hidden="true" />
            Xuất bảng điểm (.csv)
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm học sinh hoặc tên đề thi…"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={subjectFilter === 'ALL' ? 'default' : 'secondary'}
            onClick={() => setSubjectFilter('ALL')}
          >
            Tất cả ({rows.length})
          </Button>
          {subjects.map((code) => (
            <Button
              key={code}
              type="button"
              size="sm"
              variant={subjectFilter === code ? 'default' : 'secondary'}
              onClick={() => setSubjectFilter(code)}
            >
              {getSubjectLabel(code)}
            </Button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải bài nộp…
        </div>
      ) : filtered.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Không có bài nộp nào phù hợp.
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Học sinh</th>
                  <th className="px-4 py-3">Môn</th>
                  <th className="px-4 py-3">Đề thi</th>
                  <th className="px-4 py-3 text-right">Điểm</th>
                  <th className="px-4 py-3 text-right">Chuyển tab</th>
                  <th className="px-4 py-3">Nộp lúc</th>
                  <th className="px-4 py-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.submissionId} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{r.studentName}</p>
                      <p className="text-xs text-slate-500">{r.studentEmail}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="neutral">{getSubjectLabel(r.subjectCode)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{r.examTitle}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {r.earnedPoints.toFixed(1)}/{r.maxPoints.toFixed(1)} ({r.scorePercent.toFixed(0)}%)
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {r.tabSwitchCount >= 4 ? (
                        <Badge variant="danger">{r.tabSwitchCount} lần</Badge>
                      ) : (
                        <span className="text-slate-600">{r.tabSwitchCount}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {r.submittedAt ? formatDate(r.submittedAt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void openDetail(r.submissionId)}
                        disabled={loadingDetail}
                      >
                        <Eye className="size-4" aria-hidden="true" />
                        Xem bài
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {selected.studentName} — {selected.earnedPoints.toFixed(1)}/
                  {selected.maxPoints.toFixed(1)} ({selected.scorePercent.toFixed(0)}%)
                </DialogTitle>
                <DialogDescription>
                  {selected.examTitle} · {selected.studentEmail}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 pt-2">
                {selected.answers.map((ans) => (
                  <Card key={ans.versionId}>
                    <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
                      <CardTitle className="text-sm">
                        Câu {ans.orderIndex} ·{' '}
                        {QUESTION_TYPE_LABEL[ans.questionType as QuestionType] ?? ans.questionType}
                      </CardTitle>
                      <Badge variant={ans.correct ? 'success' : 'danger'}>
                        {ans.correct ? (
                          <CheckCircle2 className="mr-1 size-3" aria-hidden="true" />
                        ) : (
                          <XCircle className="mr-1 size-3" aria-hidden="true" />
                        )}
                        {ans.earnedPoints.toFixed(1)}/{ans.maxPoints.toFixed(1)}đ
                      </Badge>
                    </CardHeader>
                    <CardContent className="space-y-1.5 text-xs">
                      <p className="font-medium text-slate-800">
                        {String(ans.contentPayload['prompt'] ?? '')}
                      </p>
                      <p className="text-slate-600">
                        <span className="font-semibold">Học sinh trả lời: </span>
                        {JSON.stringify(ans.studentAnswerPayload)}
                      </p>
                      <p className="text-emerald-700">
                        <span className="font-semibold">Đáp án chuẩn: </span>
                        {JSON.stringify(ans.solutionPayload)}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default TeacherGradingPage;
