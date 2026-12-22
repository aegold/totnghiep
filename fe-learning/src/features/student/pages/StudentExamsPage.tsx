import { ClipboardCheck, Clock, Eye, History, Loader2, Play, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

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
import { http } from '@/lib/apiClient';
import { getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import type { QuestionType } from '@/features/question-engine';
import { ROUTES } from '@/lib/routes';
import { cn, formatDate } from '@/lib/utils';

interface ExamSummaryDto {
  examId: number;
  courseId: number;
  title: string;
  durationMinutes: number;
  maxAttempts: number;
}

interface CourseSummaryDto {
  courseId: number;
  code: string;
  title: string;
}

interface SubmissionSummaryDto {
  submissionId: number;
  examId: number;
  examTitle: string;
  subjectCode: string;
  subjectName: string;
  earnedPoints: number;
  maxPoints: number;
  percentage: number;
  correctCount: number;
  questionCount: number;
  tabSwitchCount: number;
  startedAt: string | null;
  submittedAt: string | null;
}

interface SubmissionDetailItem {
  orderIndex: number;
  versionId: number;
  questionType: string;
  prompt: string;
  studentResponse: string | null;
  earnedPoints: number;
  maxPoints: number;
  correct: boolean;
}

interface SubmissionDetailDto extends SubmissionSummaryDto {
  items: SubmissionDetailItem[];
}

const formatStudentAnswer = (
  questionType: string,
  rawResponse: string | null,
): { text: string | null; blanks: Record<string, string> } => {
  if (!rawResponse) return { text: null, blanks: {} };
  try {
    const parsed = JSON.parse(rawResponse) as Record<string, unknown>;
    if (questionType === 'FILL_IN_BLANK') {
      const answers = parsed['answers'];
      if (answers && typeof answers === 'object') {
        const blanks: Record<string, string> = {};
        for (const [k, v] of Object.entries(answers as Record<string, unknown>)) {
          if (typeof v === 'string' && v.trim().length > 0) {
            blanks[k] = v.trim();
          }
        }
        const vals = Object.values(blanks);
        return { text: vals.length > 0 ? vals.join(', ') : null, blanks };
      }
    }
    if (questionType === 'MULTIPLE_CHOICE') {
      const ids = parsed['selectedOptionIds'];
      if (Array.isArray(ids) && ids.length > 0) {
        return { text: ids.map((id) => String(id).toUpperCase()).join(', '), blanks: {} };
      }
    }
    if (questionType === 'ORDERING') {
      const order = parsed['submittedOrder'];
      if (Array.isArray(order) && order.length > 0) {
        return { text: `Đã sắp xếp (${order.length} mục)`, blanks: {} };
      }
    }
    if (questionType === 'MATCHING') {
      const pairs = parsed['pairs'];
      if (pairs && typeof pairs === 'object') {
        const count = Object.keys(pairs as Record<string, unknown>).length;
        if (count > 0) return { text: `Đã nối ${count} cặp`, blanks: {} };
      }
    }
  } catch {
    return { text: null, blanks: {} };
  }
  return { text: null, blanks: {} };
};

const renderPromptWithBlanks = (
  prompt: string,
  blanks: Record<string, string>,
  isCorrect: boolean,
): ReactElement => {
  const parts = prompt.split(/(\{\{[^}]+\}\})/g);
  return (
    <span>
      {parts.map((part, idx) => {
        const match = part.match(/^\{\{([^}]+)\}\}$/);
        if (!match) return <span key={idx}>{part}</span>;
        const key = match[1]?.trim() ?? '';
        const val = blanks[key];
        return (
          <span
            key={idx}
            className={cn(
              'mx-1 inline-block rounded border px-1.5 py-0.5 text-xs font-semibold',
              val
                ? isCorrect
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-rose-300 bg-rose-50 text-rose-800'
                : 'border-slate-300 bg-slate-100 text-slate-500',
            )}
          >
            {val ?? 'bỏ trống'}
          </span>
        );
      })}
    </span>
  );
};

export function StudentExamsPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'history' ? 'history' : 'exams';

  const [exams, setExams] = useState<ExamSummaryDto[]>([]);
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionSummaryDto[]>([]);
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState<boolean>(false);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [selectedDetail, setSelectedDetail] = useState<SubmissionDetailDto | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      http.get<ExamSummaryDto[]>('/student/exams'),
      http.get<CourseSummaryDto[]>('/student/courses'),
      http.get<SubmissionSummaryDto[]>('/student/submissions'),
    ]).then(([examsRes, coursesRes, subsRes]) => {
      if (!active) return;
      if (examsRes.status === 'fulfilled' && Array.isArray(examsRes.value)) {
        setExams(examsRes.value);
      } else if (examsRes.status === 'rejected') {
        setError('Không tải được danh sách bài thi từ máy chủ.');
      }
      if (coursesRes.status === 'fulfilled' && Array.isArray(coursesRes.value)) {
        setCourses(coursesRes.value);
      }
      if (subsRes.status === 'fulfilled' && Array.isArray(subsRes.value)) {
        setSubmissions(subsRes.value);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const courseById = useMemo(() => {
    const map = new Map<number, CourseSummaryDto>();
    for (const c of courses) map.set(c.courseId, c);
    return map;
  }, [courses]);

  const subjectCodes = useMemo(() => {
    const set = new Set<string>();
    for (const c of courses) set.add(c.code);
    return ['ALL', ...set];
  }, [courses]);

  const filteredExams = useMemo(() => {
    if (subjectFilter === 'ALL') return exams;
    return exams.filter((e) => courseById.get(e.courseId)?.code === subjectFilter);
  }, [exams, subjectFilter, courseById]);

  const filteredSubmissions = useMemo(() => {
    if (subjectFilter === 'ALL') return submissions;
    return submissions.filter((s) => s.subjectCode === subjectFilter);
  }, [submissions, subjectFilter]);

  const openDetail = async (submissionId: number): Promise<void> => {
    setDetailOpen(true);
    setDetailLoading(true);
    setSelectedDetail(null);
    try {
      const detail = await http.get<SubmissionDetailDto>(`/student/submissions/${submissionId}`);
      setSelectedDetail(detail);
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Luyện đề &amp; Lịch sử làm bài
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Chọn đề thi thử THPT Quốc gia hoặc xem lại kết quả các lần đã nộp.
          </p>
        </div>

        {/* Clean segmented tabs */}
        <div className="inline-flex rounded-[--radius-field] border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              activeTab === 'exams'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            <ClipboardCheck className="size-4" aria-hidden="true" />
            Đề thi ({exams.length})
          </button>
          <button
            type="button"
            onClick={() => setSearchParams({ tab: 'history' })}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              activeTab === 'history'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            <History className="size-4" aria-hidden="true" />
            Lịch sử ({submissions.length})
          </button>
        </div>
      </div>

      {/* Subject filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        {subjectCodes.map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setSubjectFilter(code)}
            className={cn(
              'rounded-[--radius-field] border px-3 py-1.5 text-xs font-medium transition-colors',
              subjectFilter === code
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            {code === 'ALL' ? 'Tất cả môn' : getSubjectLabel(code)}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải dữ liệu…
        </div>
      ) : activeTab === 'exams' ? (
        filteredExams.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            Không có đề thi nào cho môn đã chọn.
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredExams.map((exam) => {
              const course = courseById.get(exam.courseId);
              const attemptsUsed = submissions.filter((s) => s.examId === exam.examId).length;
              return (
                <Card key={exam.examId} className="flex flex-col justify-between">
                  <CardHeader className="space-y-2 pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="neutral">{getSubjectLabel(course?.code)}</Badge>
                      <span className="text-xs tabular-nums text-slate-500">
                        Đã làm {attemptsUsed}/{exam.maxAttempts} lượt
                      </span>
                    </div>
                    <CardTitle className="text-base leading-snug">{exam.title}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" aria-hidden="true" />
                        {exam.durationMinutes} phút
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        Tối đa {exam.maxAttempts} lượt
                      </span>
                    </div>
                    <Button asChild className="w-full">
                      <Link to={ROUTES.student.examRun(exam.examId)}>
                        <Play className="size-4" aria-hidden="true" />
                        Bắt đầu làm bài
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )
      ) : filteredSubmissions.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Chưa có lịch sử làm bài cho môn đã chọn.
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Đề thi</th>
                  <th className="px-4 py-3">Môn</th>
                  <th className="px-4 py-3 text-right">Điểm</th>
                  <th className="px-4 py-3 text-right">Đúng</th>
                  <th className="px-4 py-3">Thời gian nộp</th>
                  <th className="px-4 py-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubmissions.map((sub) => (
                  <tr key={sub.submissionId} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{sub.examTitle}</td>
                    <td className="px-4 py-3">
                      <Badge variant="neutral">{getSubjectLabel(sub.subjectCode)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className="font-semibold text-slate-900">
                        {sub.earnedPoints.toFixed(1)}/{sub.maxPoints.toFixed(1)}
                      </span>{' '}
                      <span className="text-xs text-slate-500">({Math.round(sub.percentage)}%)</span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                      {sub.correctCount}/{sub.questionCount}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {sub.submittedAt ? formatDate(sub.submittedAt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void openDetail(sub.submissionId)}
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                        Xem lại
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Submission detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{selectedDetail?.examTitle ?? 'Chi tiết bài làm'}</DialogTitle>
            <DialogDescription>
              {selectedDetail
                ? `${getSubjectLabel(selectedDetail.subjectCode)} · Đạt ${selectedDetail.earnedPoints.toFixed(1)}/${selectedDetail.maxPoints.toFixed(1)} điểm (${Math.round(selectedDetail.percentage)}%) · Đúng ${selectedDetail.correctCount}/${selectedDetail.questionCount} câu`
                : 'Đang tải kết quả chi tiết…'}
            </DialogDescription>
          </DialogHeader>
          {detailLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Đang tải…
            </div>
          ) : selectedDetail ? (
            <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1">
              {selectedDetail.items.map((item) => {
                const parsedAnswer = formatStudentAnswer(item.questionType, item.studentResponse);
                return (
                  <div
                    key={item.versionId}
                    className="rounded-[--radius-field] border border-slate-200 p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-500">
                          Câu {item.orderIndex} ·{' '}
                          {QUESTION_TYPE_LABEL[item.questionType as QuestionType] ??
                            item.questionType}
                        </p>
                        <p className="mt-1 text-sm text-slate-900">
                          {item.questionType === 'FILL_IN_BLANK'
                            ? renderPromptWithBlanks(item.prompt, parsedAnswer.blanks, item.correct)
                            : item.prompt}
                        </p>
                        <p className="mt-1.5 text-xs text-slate-500">
                          {parsedAnswer.text ? (
                            <>
                              Câu trả lời của bạn:{' '}
                              <span className="font-medium text-slate-800">
                                {parsedAnswer.text}
                              </span>
                            </>
                          ) : (
                            <span className="italic text-slate-400">Chưa trả lời câu này</span>
                          )}
                        </p>
                      </div>
                      <Badge variant={item.correct ? 'success' : 'danger'} className="shrink-0">
                        {item.correct ? 'Đúng' : 'Sai'} · {item.earnedPoints.toFixed(1)}/
                        {item.maxPoints.toFixed(1)}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default StudentExamsPage;
