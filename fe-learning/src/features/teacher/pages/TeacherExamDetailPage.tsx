import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Loader2,
  RotateCcw,
  Users,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { Link, useParams } from 'react-router-dom';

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
import {
  createEmptyResponse,
  DynamicQuestionRenderer,
  type AnyQuestionPayload,
  type QuestionType,
} from '@/features/question-engine';
import { http } from '@/lib/apiClient';
import { getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { formatDate } from '@/lib/utils';

interface ExamQuestionDetailItem {
  orderIndex: number;
  questionId: number;
  versionId: number;
  nodeId: number;
  nodeName: string | null;
  difficultyId: number;
  questionType: QuestionType;
  points: number;
  contentPayload: AnyQuestionPayload;
  solutionPayload: Record<string, unknown>;
}

interface ExamSubmissionSummaryItem {
  submissionId: number;
  studentId: number;
  studentName: string;
  studentEmail: string;
  earnedPoints: number;
  maxPoints: number;
  scorePercent: number;
  tabSwitchCount: number;
  submittedAt: string | null;
}

interface TeacherExamDetailDto {
  examId: number;
  courseId: number;
  courseCode: string | null;
  courseTitle: string;
  title: string;
  durationMinutes: number;
  maxAttempts: number;
  published: boolean;
  totalPoints: number;
  questions: ExamQuestionDetailItem[];
  submissions: ExamSubmissionSummaryItem[];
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

function formatSolutionSummary(
  questionType: string,
  solutionPayload: Record<string, unknown>,
): string {
  if (questionType === 'MULTIPLE_CHOICE') {
    const ids = solutionPayload['correctOptionIds'];
    if (Array.isArray(ids) && ids.length > 0) {
      return `Đáp án đúng: ${ids.map((id) => String(id).toUpperCase()).join(', ')}`;
    }
  }
  if (questionType === 'FILL_IN_BLANK') {
    const ans = solutionPayload['acceptedAnswers'] as Record<string, string[]> | undefined;
    if (ans && typeof ans === 'object') {
      return Object.entries(ans)
        .map(([k, vals]) => `${k}: ${Array.isArray(vals) ? vals.join(' / ') : ''}`)
        .join(' · ');
    }
  }
  if (questionType === 'ORDERING') {
    const order = solutionPayload['correctOrder'];
    if (Array.isArray(order)) {
      return `Thứ tự đúng: ${order.join(' → ')}`;
    }
  }
  if (questionType === 'MATCHING') {
    const pairs = solutionPayload['correctPairs'];
    if (pairs && typeof pairs === 'object') {
      return Object.entries(pairs as Record<string, string>)
        .map(([l, r]) => `${l} ↔ ${r}`)
        .join(' · ');
    }
  }
  return JSON.stringify(solutionPayload);
}

export function TeacherExamDetailPage(): ReactElement {
  const { examId } = useParams<{ examId: string }>();
  const [detail, setDetail] = useState<TeacherExamDetailDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'questions' | 'submissions'>('questions');

  const [selectedSub, setSelectedSub] = useState<SubmissionDetailDto | null>(null);
  const [loadingSub, setLoadingSub] = useState<boolean>(false);

  useEffect(() => {
    if (!examId) return;
    let active = true;
    setLoading(true);
    setError(null);
    void http
      .get<TeacherExamDetailDto>(`/teacher/exams/${examId}`)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được chi tiết đề thi.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [examId]);

  const openSubmission = async (submissionId: number): Promise<void> => {
    setLoadingSub(true);
    try {
      const res = await http.get<SubmissionDetailDto>(`/teacher/grading/${submissionId}`);
      setSelectedSub(res);
    } catch {
      setSelectedSub(null);
    } finally {
      setLoadingSub(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        Đang tải nội dung đề thi…
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Link
          to={ROUTES.teacher.exams}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-brand-700"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Quay lại Đề thi &amp; Bài làm
        </Link>
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error ?? 'Không tìm thấy đề thi.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to={ROUTES.teacher.exams}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-brand-700"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Quay lại Đề thi &amp; Bài làm
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{getSubjectLabel(detail.courseCode ?? undefined)}</Badge>
            <Badge variant={detail.published ? 'success' : 'neutral'}>
              {detail.published ? 'Đã xuất bản' : 'Bản nháp'}
            </Badge>
          </div>
          <h1 className="mt-1.5 text-xl font-semibold tracking-tight text-slate-900">
            {detail.title}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <span>{detail.courseTitle}</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden="true" />
              {detail.durationMinutes} phút
            </span>
            <span className="inline-flex items-center gap-1">
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Tối đa {detail.maxAttempts} lượt
            </span>
            <span>
              {detail.questions.length} câu · Tổng {detail.totalPoints} điểm
            </span>
          </p>
        </div>

        <Button asChild variant="secondary" size="sm">
          <Link to={`${ROUTES.teacher.analytics}?courseId=${detail.courseId}&examId=${detail.examId}`}>
            <BarChart3 className="size-4" aria-hidden="true" />
            Xem thống kê điểm
          </Link>
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <Button
          type="button"
          size="sm"
          variant={tab === 'questions' ? 'default' : 'ghost'}
          onClick={() => setTab('questions')}
        >
          <FileText className="size-4" aria-hidden="true" />
          Nội dung đề thi ({detail.questions.length} câu)
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'submissions' ? 'default' : 'ghost'}
          onClick={() => setTab('submissions')}
        >
          <Users className="size-4" aria-hidden="true" />
          Điểm số &amp; Bài nộp ({detail.submissions.length})
        </Button>
      </div>

      {tab === 'questions' ? (
        detail.questions.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            Đề thi này chưa có câu hỏi nào.
          </Card>
        ) : (
          <div className="space-y-4">
            {detail.questions.map((q) => (
              <Card key={q.versionId}>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      Câu {q.orderIndex}
                    </span>
                    <Badge variant="neutral">
                      {QUESTION_TYPE_LABEL[q.questionType] ?? q.questionType}
                    </Badge>
                    {q.nodeName && <Badge variant="neutral">{q.nodeName}</Badge>}
                  </div>
                  <span className="text-xs font-semibold text-slate-600">
                    {q.points} điểm
                  </span>
                </CardHeader>
                <CardContent className="space-y-3 pt-4">
                  <DynamicQuestionRenderer
                    questionType={q.questionType}
                    payload={q.contentPayload}
                    value={createEmptyResponse(q.questionType)}
                    onChange={() => undefined}
                    disabled
                  />
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                    <span className="font-semibold">Đáp án chuẩn: </span>
                    {formatSolutionSummary(q.questionType, q.solutionPayload)}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : detail.submissions.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Chưa có học sinh nào nộp bài cho đề thi này.
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Học sinh</th>
                  <th className="px-4 py-3 text-right">Điểm</th>
                  <th className="px-4 py-3 text-right">Chuyển tab</th>
                  <th className="px-4 py-3">Nộp lúc</th>
                  <th className="px-4 py-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.submissions.map((s) => (
                  <tr key={s.submissionId} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{s.studentName}</p>
                      <p className="text-xs text-slate-500">{s.studentEmail}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {s.earnedPoints.toFixed(1)}/{s.maxPoints.toFixed(1)} ({s.scorePercent.toFixed(0)}%)
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {s.tabSwitchCount >= 4 ? (
                        <Badge variant="danger">{s.tabSwitchCount} lần</Badge>
                      ) : (
                        <span className="text-slate-600">{s.tabSwitchCount}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {s.submittedAt ? formatDate(s.submittedAt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void openSubmission(s.submissionId)}
                        disabled={loadingSub}
                      >
                        <Eye className="size-4" aria-hidden="true" />
                        Xem bài làm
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
      <Dialog open={selectedSub !== null} onOpenChange={(open) => !open && setSelectedSub(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          {selectedSub && (
            <>
              <DialogHeader>
                <DialogTitle>
                  Bài làm của {selectedSub.studentName} — {selectedSub.earnedPoints.toFixed(1)}/
                  {selectedSub.maxPoints.toFixed(1)} ({selectedSub.scorePercent.toFixed(0)}%)
                </DialogTitle>
                <DialogDescription>
                  {selectedSub.examTitle} · {selectedSub.studentEmail}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 pt-2">
                {selectedSub.answers.map((ans) => (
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
                    <CardContent className="space-y-2 text-xs">
                      <p className="font-medium text-slate-800">
                        {String(ans.contentPayload['prompt'] ?? '')}
                      </p>
                      <p className="text-slate-600">
                        <span className="font-semibold">Học sinh trả lời: </span>
                        {JSON.stringify(ans.studentAnswerPayload)}
                      </p>
                      <p className="text-emerald-700">
                        <span className="font-semibold">Đáp án chuẩn: </span>
                        {formatSolutionSummary(ans.questionType, ans.solutionPayload)}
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

export default TeacherExamDetailPage;
