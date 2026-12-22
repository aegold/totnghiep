import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  FilePlus2,
  Loader2,
} from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { formatDate } from '@/lib/utils';

interface TeacherCourseDto {
  courseId: number;
  code: string;
  title: string;
  published: boolean;
}

interface CourseExamDto {
  examId: number;
  title: string;
}

interface CourseAnalyticsDto {
  courseId: number;
  overview?: {
    totalStudents?: number;
    averageScore?: number | null;
    atRiskStudentCount?: number;
  };
}

interface TeacherSubmissionRow {
  submissionId: number;
  examTitle: string;
  subjectCode: string;
  studentName: string;
  earnedPoints: number;
  maxPoints: number;
  scorePercent: number;
  tabSwitchCount: number;
  submittedAt: string | null;
}

export function TeacherDashboard(): ReactElement {
  const { user } = useAuth();
  const [courses, setCourses] = useState<TeacherCourseDto[]>([]);
  const [submissions, setSubmissions] = useState<TeacherSubmissionRow[]>([]);
  const [examCount, setExamCount] = useState<number>(0);
  const [avgScore, setAvgScore] = useState<number | null>(null);
  const [atRiskCount, setAtRiskCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const mine = await http.get<TeacherCourseDto[]>('/teacher/courses/mine');
        const list = Array.isArray(mine) ? mine : [];
        if (!active) return;
        setCourses(list);

        const [examResults, analyticsResults, gradingRes] = await Promise.all([
          Promise.allSettled(
            list.map((c) => http.get<CourseExamDto[]>(`/teacher/courses/${c.courseId}/exams`)),
          ),
          Promise.allSettled(
            list.map((c) =>
              http.get<CourseAnalyticsDto>(`/teacher/analytics/courses/${c.courseId}`),
            ),
          ),
          http.get<TeacherSubmissionRow[]>('/teacher/grading').catch(() => []),
        ]);
        if (!active) return;

        let totalExams = 0;
        for (const r of examResults) {
          if (r.status === 'fulfilled' && Array.isArray(r.value)) {
            totalExams += r.value.length;
          }
        }
        setExamCount(totalExams);
        setSubmissions(Array.isArray(gradingRes) ? gradingRes : []);

        const scores: number[] = [];
        let riskSum = 0;
        for (const r of analyticsResults) {
          if (r.status === 'fulfilled' && r.value?.overview) {
            const avg = r.value.overview.averageScore;
            if (typeof avg === 'number' && avg > 0) scores.push(avg);
            riskSum += r.value.overview.atRiskStudentCount ?? 0;
          }
        }
        setAtRiskCount(riskSum);
        setAvgScore(
          scores.length > 0
            ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
            : null,
        );
      } catch (cause: unknown) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được dữ liệu giảng dạy.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Tổng quan lớp học
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {user?.fullName ?? 'Giáo viên'} · Theo dõi học sinh, bài nộp và phân tích điểm
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link to={ROUTES.teacher.questionBuilder}>
              <FilePlus2 className="size-4" aria-hidden="true" />
              Soạn câu hỏi
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link to={ROUTES.teacher.analytics}>
              <BarChart3 className="size-4" aria-hidden="true" />
              Phân tích học tập
            </Link>
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Compact hairline summary strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-[--radius-card] border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Môn phụ trách</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : courses.length}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Đề kiểm tra</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : examCount}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Lượt nộp bài</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : submissions.length}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Điểm TB các môn</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {loading ? '—' : avgScore !== null ? `${avgScore}%` : 'Chưa có'}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent submissions */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between border-b border-slate-100 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-900">Bài nộp mới nhất</CardTitle>
            <Link
              to={ROUTES.teacher.grading}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              Xem tất cả
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center gap-2 px-5 py-6 text-sm text-slate-500">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Đang tải dữ liệu…
              </div>
            ) : submissions.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">Chưa có bài nộp nào.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {submissions.slice(0, 6).map((row) => (
                  <div
                    key={row.submissionId}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {row.studentName}{' '}
                        <span className="font-normal text-slate-500">· {row.examTitle}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {getSubjectLabel(row.subjectCode)} ·{' '}
                        {row.submittedAt ? formatDate(row.submittedAt) : '—'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {row.tabSwitchCount >= 4 && (
                        <Badge variant="danger">{row.tabSwitchCount} chuyển tab</Badge>
                      )}
                      <span className="text-sm font-semibold tabular-nums text-slate-900">
                        {row.earnedPoints.toFixed(1)}/{row.maxPoints.toFixed(1)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right rail: at-risk alert + courses */}
        <div className="space-y-6">
          <Card className="border-t-2 border-t-amber-500">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <AlertTriangle className="size-4 text-amber-600" aria-hidden="true" />
                Học sinh cần hỗ trợ
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-slate-600">
                Hiện ghi nhận <span className="font-semibold text-slate-900">{atRiskCount}</span>{' '}
                lượt cảnh báo nguy cơ trong các môn bạn phụ trách.
              </p>
              <Button asChild variant="secondary" size="sm" className="w-full">
                <Link to={ROUTES.teacher.analytics}>Mở báo cáo chi tiết</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <BookOpen className="size-4 text-brand-600" aria-hidden="true" />
                Môn học phụ trách
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-slate-100 p-0">
              {courses.map((course) => (
                <Link
                  key={course.courseId}
                  to={`${ROUTES.teacher.analytics}?courseId=${course.courseId}`}
                  className="flex items-center justify-between gap-2 px-5 py-3 text-sm transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {getSubjectLabel(course.code)}
                    </p>
                    <p className="truncate font-medium text-slate-900">{course.title}</p>
                  </div>
                  <ArrowRight className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default TeacherDashboard;
