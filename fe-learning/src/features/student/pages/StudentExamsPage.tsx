import {
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Eye,
  History,
  Loader2,
  MessageSquare,
  Play,
  RotateCcw,
  Search,
} from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { http } from '@/lib/apiClient';
import { getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import { RichText, type QuestionType } from '@/features/question-engine';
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
  explanation?: string | null;
  solutionPayload?: string | null;
}

const formatCorrectAnswer = (questionType: string, rawSolution?: string | null): string | null => {
  if (!rawSolution) return null;
  try {
    const parsed = JSON.parse(rawSolution) as Record<string, unknown>;
    if (questionType === 'MULTIPLE_CHOICE') {
      const ids = parsed['correctOptionIds'];
      if (Array.isArray(ids) && ids.length > 0) {
        return ids.map((x) => String(x).toUpperCase()).join(', ');
      }
    }
    if (questionType === 'FILL_IN_BLANK') {
      const acc = parsed['acceptedAnswers'];
      if (acc && typeof acc === 'object') {
        const vals = Object.values(acc as Record<string, unknown>)
          .map((v) => (Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '')))
          .filter(Boolean);
        return vals.length > 0 ? vals.join(', ') : null;
      }
    }
    if (questionType === 'ORDERING') {
      const ord = parsed['correctOrder'];
      if (Array.isArray(ord) && ord.length > 0) return ord.join(' → ');
    }
    if (questionType === 'MATCHING') {
      const pairs = parsed['correctPairs'];
      if (pairs && typeof pairs === 'object') {
        return Object.entries(pairs as Record<string, unknown>)
          .map(([k, v]) => `${k} → ${String(v)}`)
          .join(', ');
      }
    }
  } catch {
    return null;
  }
  return null;
};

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

export function StudentExamsPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'history' ? 'history' : 'exams';

  const [exams, setExams] = useState<ExamSummaryDto[]>([]);
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionSummaryDto[]>([]);
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [query, setQuery] = useState<string>('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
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
    const sorted = [...set].sort(
      (a, b) => getSubjectTheme(a).order - getSubjectTheme(b).order,
    );
    return ['ALL', ...sorted];
  }, [courses]);

  const examCountBySubject = useMemo(() => {
    const map = new Map<string, number>();
    for (const ex of exams) {
      const code = courseById.get(ex.courseId)?.code;
      if (code) map.set(code, (map.get(code) ?? 0) + 1);
    }
    return map;
  }, [exams, courseById]);

  const filteredExams = useMemo(() => {
    const q = query.trim().toLowerCase();
    return exams.filter((e) => {
      const code = courseById.get(e.courseId)?.code ?? '';
      if (subjectFilter !== 'ALL' && code !== subjectFilter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        getSubjectLabel(code).toLowerCase().includes(q)
      );
    });
  }, [exams, subjectFilter, query, courseById]);

  const groupedExams = useMemo(() => {
    const map = new Map<
      string,
      { code: string; courseTitle: string; items: ExamSummaryDto[] }
    >();
    for (const ex of filteredExams) {
      const course = courseById.get(ex.courseId);
      const code = course?.code ?? 'OTHER';
      const existing = map.get(code);
      if (existing) {
        existing.items.push(ex);
      } else {
        map.set(code, {
          code,
          courseTitle: course?.title ?? '',
          items: [ex],
        });
      }
    }
    return [...map.values()].sort(
      (a, b) => getSubjectTheme(a.code).order - getSubjectTheme(b.code).order,
    );
  }, [filteredExams, courseById]);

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

      {/* Subject filter bar + search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {subjectCodes.map((code) => {
            const active = subjectFilter === code;
            const theme = code === 'ALL' ? null : getSubjectTheme(code);
            const count = code === 'ALL' ? exams.length : (examCountBySubject.get(code) ?? 0);
            return (
              <button
                key={code}
                type="button"
                onClick={() => setSubjectFilter(code)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {theme && (
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: active ? '#ffffff' : theme.dot }}
                    aria-hidden="true"
                  />
                )}
                {code === 'ALL' ? `Tất cả môn (${count})` : `${getSubjectLabel(code)} (${count})`}
              </button>
            );
          })}
        </div>

        {activeTab === 'exams' && (
          <div className="relative w-full shrink-0 lg:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên đề thi…"
              className="pl-9 text-sm"
            />
          </div>
        )}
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
        groupedExams.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            Không có đề thi nào phù hợp với bộ lọc hiện tại.
          </Card>
        ) : (
          <div className="space-y-6">
            {groupedExams.map((group) => {
              const theme = getSubjectTheme(group.code);
              const isCollapsed =
                subjectFilter === 'ALL' && !query.trim() && Boolean(collapsed[group.code]);
              return (
                <section key={group.code} className="space-y-3">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [group.code]: !prev[group.code] }))
                    }
                    className="flex w-full items-center justify-between border-b border-slate-200 pb-2 text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      {isCollapsed ? (
                        <ChevronRight className="size-4 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-4 text-slate-400" aria-hidden="true" />
                      )}
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: theme.dot }}
                        aria-hidden="true"
                      />
                      <h2 className="text-base font-semibold text-slate-900">
                        {getSubjectLabel(group.code)}
                      </h2>
                      {group.courseTitle && (
                        <span className="hidden text-xs text-slate-500 sm:inline">
                          — {group.courseTitle}
                        </span>
                      )}
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      {group.items.length} đề thi
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="grid gap-4 md:grid-cols-2">
                      {group.items.map((exam) => {
                        const attempts = submissions.filter((s) => s.examId === exam.examId);
                        const attemptsUsed = attempts.length;
                        const bestPct =
                          attemptsUsed > 0
                            ? Math.max(...attempts.map((a) => a.percentage))
                            : null;
                        return (
                          <Card
                            key={exam.examId}
                            className={cn(
                              'flex flex-col justify-between border-t-4 transition-shadow hover:shadow-md',
                              theme.topBorder,
                            )}
                          >
                            <CardHeader className="space-y-2 pb-3">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
                                    theme.pill,
                                  )}
                                >
                                  {getSubjectLabel(group.code)}
                                </span>
                                <div className="flex items-center gap-2">
                                  {bestPct !== null && (
                                    <Badge variant={bestPct >= 80 ? 'success' : 'neutral'}>
                                      Cao nhất {bestPct}%
                                    </Badge>
                                  )}
                                  <span className="text-xs tabular-nums text-slate-500">
                                    {attemptsUsed}/{exam.maxAttempts} lượt
                                  </span>
                                </div>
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
                                  {attemptsUsed > 0 ? 'Làm lại đề thi' : 'Bắt đầu làm bài'}
                                </Link>
                              </Button>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  )}
                </section>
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
                        <div className="mt-1 text-sm text-slate-900">
                          {item.questionType === 'FILL_IN_BLANK' ? (
                            <RichText
                              content={item.prompt.replace(
                                /\{\{([a-zA-Z0-9_]+)\}\}/g,
                                (_, id: string) => `**[${parsedAnswer.blanks[id] ?? '___'}]**`,
                              )}
                              className="text-sm text-slate-900"
                            />
                          ) : (
                            <RichText content={item.prompt} className="text-sm text-slate-900" />
                          )}
                        </div>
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
                        {(() => {
                          const correctText = formatCorrectAnswer(
                            item.questionType,
                            item.solutionPayload,
                          );
                          const exp = item.explanation?.trim();
                          if (!correctText && !exp && item.correct) return null;
                          const matchedCourse = courses.find(
                            (c) => c.code === selectedDetail.subjectCode,
                          );
                          const aiPrompt = `Hãy giải thích chi tiết câu hỏi sau và chỉ ra chỗ dễ nhầm:\n${item.prompt}\nĐáp án đúng: ${correctText ?? 'Xem lời giải'}\nCâu trả lời của em: ${parsedAnswer.text ?? 'Chưa trả lời'}`;
                          return (
                            <div className="mt-2 space-y-1.5 rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs">
                              {correctText && (
                                <p className="text-emerald-700">
                                  <span className="font-semibold">Đáp án đúng:</span> {correctText}
                                </p>
                              )}
                              {exp && (
                                <div className="text-slate-700">
                                  <span className="font-semibold text-slate-900">Giải thích: </span>
                                  <RichText content={exp} className="inline text-xs text-slate-700" />
                                </div>
                              )}
                              {!item.correct && (
                                <Link
                                  to={`${ROUTES.student.aiTutor}?courseId=${matchedCourse?.courseId ?? ''}&prompt=${encodeURIComponent(aiPrompt)}`}
                                  className="inline-flex items-center gap-1 pt-0.5 font-medium text-brand-600 hover:text-brand-700 hover:underline"
                                >
                                  <MessageSquare className="size-3.5" aria-hidden="true" />
                                  Nhờ AI giải thích câu sai này
                                </Link>
                              )}
                            </div>
                          );
                        })()}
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
