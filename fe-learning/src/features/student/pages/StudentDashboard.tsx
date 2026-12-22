import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Clock,
  History,
  Loader2,
  MessageSquare,
  Network,
  Play,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { formatDate } from '@/lib/utils';

interface CourseSummaryDto {
  courseId: number;
  code: string;
  title: string;
  published: boolean;
}

interface ExamSummaryDto {
  examId: number;
  courseId: number;
  title: string;
  durationMinutes: number;
  maxAttempts: number;
}

interface SubmissionSummaryDto {
  submissionId: number;
  examId: number;
  examTitle: string;
  subjectCode: string;
  earnedPoints: number;
  maxPoints: number;
  percentage: number;
  correctCount: number;
  questionCount: number;
  submittedAt: string | null;
}

interface GraphNodeDto {
  id: string;
  title: string;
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

export function StudentDashboard(): ReactElement {
  const { user } = useAuth();
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [exams, setExams] = useState<ExamSummaryDto[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionSummaryDto[]>([]);
  const [graph, setGraph] = useState<GraphResponseDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    void Promise.allSettled([
      http.get<CourseSummaryDto[]>('/student/courses'),
      http.get<ExamSummaryDto[]>('/student/exams'),
      http.get<GraphResponseDto>('/knowledge/graph'),
      http.get<SubmissionSummaryDto[]>('/student/submissions'),
    ]).then(([coursesRes, examsRes, graphRes, subsRes]) => {
      if (!active) return;

      if (coursesRes.status === 'fulfilled' && Array.isArray(coursesRes.value)) {
        setCourses(coursesRes.value);
      }
      if (examsRes.status === 'fulfilled' && Array.isArray(examsRes.value)) {
        setExams(examsRes.value);
      }
      if (graphRes.status === 'fulfilled' && graphRes.value?.nodes) {
        setGraph(graphRes.value);
      }
      if (subsRes.status === 'fulfilled' && Array.isArray(subsRes.value)) {
        setSubmissions(subsRes.value);
      }

      if (
        coursesRes.status === 'rejected' &&
        examsRes.status === 'rejected' &&
        graphRes.status === 'rejected'
      ) {
        setError('Không thể tải dữ liệu học tập từ máy chủ.');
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

  const { masteredCount, totalNodes, avgMastery, focusNodes } = useMemo(() => {
    const statuses = graph?.statuses ?? [];
    const nodes = graph?.nodes ?? [];
    const statusMap = new Map(statuses.map((s) => [s.nodeId, s]));

    const mastered = statuses.filter((s) => s.status === 'MASTERED').length;
    const attempted = statuses.filter((s) => s.masteryScore > 0);
    const avg =
      attempted.length > 0
        ? Math.round(attempted.reduce((acc, s) => acc + s.masteryScore, 0) / attempted.length)
        : 0;

    const priority = nodes
      .map((n) => ({
        ...n,
        status: statusMap.get(n.id)?.status ?? ('LOCKED' as const),
        masteryScore: statusMap.get(n.id)?.masteryScore ?? 0,
      }))
      .filter((n) => n.status === 'IN_PROGRESS')
      .sort((a, b) => a.masteryScore - b.masteryScore)
      .slice(0, 3);

    return { masteredCount: mastered, totalNodes: nodes.length, avgMastery: avg, focusNodes: priority };
  }, [graph]);

  return (
    <div className="space-y-6">
      {/* Header row — concise, action-oriented */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Tổng quan học tập
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {user?.fullName ?? 'Học sinh'} · Lộ trình ôn thi THPT Quốc gia
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link to={ROUTES.student.aiTutor}>
              <MessageSquare className="size-4" aria-hidden="true" />
              Hỏi Trợ giảng AI
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link to={ROUTES.student.exams}>
              <ClipboardCheck className="size-4" aria-hidden="true" />
              Luyện đề
            </Link>
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Compact hairline summary bar (no-slop-ui) */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-[--radius-card] border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Môn học</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : courses.length}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Lượt đã thi</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : submissions.length}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Độ thành thạo TB</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : `${avgMastery}%`}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Chuyên đề đạt chuẩn</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : `${masteredCount}/${totalNodes}`}
          </p>
        </div>
      </div>

      {/* Main 2-column study desk */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Quick access to courses */}
          <Card>
            <CardHeader className="flex-row items-center justify-between border-b border-slate-100 pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <BookOpen className="size-4 text-brand-600" aria-hidden="true" />
                Khóa học &amp; Tài liệu ôn thi
              </CardTitle>
              <Link
                to={ROUTES.student.courses}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
              >
                Xem tất cả
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </CardHeader>
            <CardContent className="divide-y divide-slate-100 p-0">
              {loading ? (
                <div className="flex items-center gap-2 px-5 py-6 text-sm text-slate-500">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Đang tải danh sách môn học…
                </div>
              ) : (
                courses.map((course) => (
                  <Link
                    key={course.courseId}
                    to={ROUTES.student.learn(course.courseId)}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">
                        {getSubjectLabel(course.code)}
                      </p>
                      <p className="truncate text-sm font-medium text-slate-900">{course.title}</p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-brand-600">Vào học →</span>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          {/* Recent submission history */}
          <Card>
            <CardHeader className="flex-row items-center justify-between border-b border-slate-100 pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <History className="size-4 text-brand-600" aria-hidden="true" />
                Lịch sử làm bài gần nhất
              </CardTitle>
              <Link
                to={`${ROUTES.student.exams}?tab=history`}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
              >
                Xem lịch sử
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {loading ? (
                <div className="flex items-center gap-2 px-5 py-6 text-sm text-slate-500">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Đang tải lịch sử…
                </div>
              ) : submissions.length === 0 ? (
                <div className="px-5 py-6 text-sm text-slate-500">
                  Bạn chưa nộp bài thi nào. Hãy chọn một đề luyện tập để bắt đầu đánh giá năng lực.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {submissions.slice(0, 4).map((sub) => (
                    <div
                      key={sub.submissionId}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {sub.examTitle}
                        </p>
                        <p className="text-xs text-slate-500">
                          {getSubjectLabel(sub.subjectCode)} ·{' '}
                          {sub.submittedAt ? formatDate(sub.submittedAt) : '—'}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-semibold tabular-nums text-slate-900">
                          {sub.earnedPoints.toFixed(1)}/{sub.maxPoints.toFixed(1)}
                        </span>
                        <Badge
                          variant={
                            sub.percentage >= 80
                              ? 'success'
                              : sub.percentage >= 50
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {Math.round(sub.percentage)}%
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right rail: priority topics + quick exam start */}
        <div className="space-y-6">
          <Card className="border-t-2 border-t-brand-600">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Network className="size-4 text-brand-600" aria-hidden="true" />
                Chuyên đề cần ưu tiên
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {focusNodes.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Hoàn thành thêm bài luyện tập để hệ thống gợi ý các chuyên đề còn yếu.
                </p>
              ) : (
                focusNodes.map((node) => (
                  <div key={node.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate font-medium text-slate-800">{node.title}</span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-amber-700">
                        {node.masteryScore}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.min(100, node.masteryScore)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
              <Button asChild variant="secondary" size="sm" className="mt-2 w-full">
                <Link to={ROUTES.student.skills}>Mở Lộ trình tri thức</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-slate-900">Đề thi gợi ý</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {exams.slice(0, 3).map((exam) => {
                const course = courseById.get(exam.courseId);
                return (
                  <div
                    key={exam.examId}
                    className="rounded-[--radius-field] border border-slate-200 p-3"
                  >
                    <p className="text-xs font-medium text-slate-500">
                      {getSubjectLabel(course?.code)}
                    </p>
                    <p className="mt-0.5 text-sm font-medium text-slate-900">{exam.title}</p>
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                        <Clock className="size-3.5" aria-hidden="true" />
                        {exam.durationMinutes} phút
                      </span>
                      <Button asChild size="sm">
                        <Link to={ROUTES.student.examRun(exam.examId)}>
                          <Play className="size-3" aria-hidden="true" />
                          Làm bài
                        </Link>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default StudentDashboard;
