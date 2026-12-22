import { BarChart3 as BarChartIcon, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { AnalyticsDashboard } from '@/features/teacher/components/AnalyticsDashboard';
import { toCourseAnalytics } from '@/features/teacher/api/analyticsApi';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import type { CourseAnalytics, StudentPerformance } from '@/features/teacher/types';
import { alerts } from '@/stores/alertStore';

interface TeacherCourseOption {
  courseId: number;
  code: string;
  title: string;
}

interface CourseExamOption {
  examId: number;
  title: string;
}

export function TeacherAnalyticsPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const [courses, setCourses] = useState<TeacherCourseOption[]>([]);
  const [exams, setExams] = useState<CourseExamOption[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(searchParams.get('courseId') ?? '');
  const [selectedExamId, setSelectedExamId] = useState<string>(searchParams.get('examId') ?? '');

  const [analytics, setAnalytics] = useState<CourseAnalytics | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (cidOverride?: string, eidOverride?: string): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const mine = await http.get<TeacherCourseOption[]>('/teacher/courses/mine');
      const courseList = Array.isArray(mine) ? mine : [];
      setCourses(courseList);

      const cid = cidOverride || searchParams.get('courseId') || (courseList[0] ? String(courseList[0].courseId) : '');
      if (!cid) {
        setError('Chưa có khóa học nào để phân tích. Hãy tạo khóa học trước.');
        return;
      }
      setSelectedCourseId(cid);

      let courseExams: CourseExamOption[] = [];
      try {
        const res = await http.get<CourseExamOption[]>(`/teacher/courses/${cid}/exams`);
        courseExams = Array.isArray(res) ? res : [];
      } catch {
        courseExams = [];
      }
      setExams(courseExams);

      const requestedEid = eidOverride ?? searchParams.get('examId') ?? '';
      const validEid = courseExams.some((e) => String(e.examId) === requestedEid)
        ? requestedEid
        : courseExams[0]
          ? String(courseExams[0].examId)
          : '';
      setSelectedExamId(validEid);

      setAnalytics(await toCourseAnalytics(cid, validEid || undefined));
    } catch (cause: unknown) {
      const message =
        cause instanceof Error ? cause.message : 'Không tải được dữ liệu thống kê.';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCourseChange = (nextCourseId: string): void => {
    setSearchParams({ courseId: nextCourseId });
    void load(nextCourseId, '');
  };

  const handleExamChange = (nextExamId: string): void => {
    setSearchParams({ courseId: selectedCourseId, examId: nextExamId });
    void load(selectedCourseId, nextExamId);
  };

  const handleMessage = useCallback((student: StudentPerformance): void => {
    alerts.info(
      'Liên hệ học sinh',
      `Email: ${student.email} (${student.studentName}).`,
    );
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Phân tích học tập"
        description={
          analytics === null
            ? 'Đang tải dữ liệu từ máy chủ...'
            : analytics.courseTitle
        }
        icon={BarChartIcon}
      />

      {courses.length > 0 && (
        <div className="grid gap-3 rounded-[--radius-card] border border-slate-200 bg-white p-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600">Môn học</label>
            <select
              value={selectedCourseId}
              onChange={(e) => handleCourseChange(e.target.value)}
              className="h-9 w-full rounded-[--radius-field] border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              {courses.map((c) => (
                <option key={c.courseId} value={String(c.courseId)}>
                  {getSubjectLabel(c.code)} — {c.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600">Bài thi phân tích</label>
            <select
              value={selectedExamId}
              onChange={(e) => handleExamChange(e.target.value)}
              disabled={exams.length === 0}
              className="h-9 w-full rounded-[--radius-field] border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-50"
            >
              {exams.length === 0 ? (
                <option value="">Chưa có đề thi</option>
              ) : (
                exams.map((ex) => (
                  <option key={ex.examId} value={String(ex.examId)}>
                    {ex.title}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      )}

      {error !== null && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium hover:bg-rose-100"
          >
            <RefreshCw size={14} aria-hidden="true" />
            Thử lại
          </button>
        </div>
      )}

      {loading && <p className="text-sm text-slate-500">Đang tải thống kê...</p>}

      {!loading && analytics !== null && (
        <>
          {(!analytics.scoreBuckets || analytics.scoreBuckets.length === 0) && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Đề thi đang chọn chưa có bài nộp nào từ học sinh để vẽ biểu đồ phân bố điểm.
            </div>
          )}
          <AnalyticsDashboard analytics={analytics} onMessage={handleMessage} />
        </>
      )}
    </div>
  );
}

export default TeacherAnalyticsPage;