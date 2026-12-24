import { BarChart3, Clock, Eye, FileStack, Loader2, PenLine, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';

interface TeacherCourseDto {
  courseId: number;
  code: string;
  title: string;
}

interface CourseExamDto {
  examId: number;
  courseId: number;
  title: string;
  durationMinutes: number;
  maxAttempts: number;
}

interface EnrichedExam extends CourseExamDto {
  courseCode: string;
  courseTitle: string;
}

export function TeacherExamsPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCourseId = searchParams.get('courseId') ?? 'ALL';
  const [exams, setExams] = useState<EnrichedExam[]>([]);
  const [courses, setCourses] = useState<TeacherCourseDto[]>([]);
  const [courseFilter, setCourseFilter] = useState<string>(initialCourseId);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const courseList = await http.get<TeacherCourseDto[]>('/teacher/courses/mine');
        const list = Array.isArray(courseList) ? courseList : [];
        if (active) setCourses(list);
        const results = await Promise.allSettled(
          list.map((c) => http.get<CourseExamDto[]>(`/teacher/courses/${c.courseId}/exams`)),
        );
        if (!active) return;

        const merged: EnrichedExam[] = [];
        results.forEach((res, idx) => {
          const course = list[idx];
          if (res.status === 'fulfilled' && Array.isArray(res.value) && course) {
            for (const exam of res.value) {
              merged.push({
                ...exam,
                courseCode: course.code,
                courseTitle: course.title,
              });
            }
          }
        });
        setExams(merged);
      } catch (cause: unknown) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách đề thi.');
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

  const visibleExams = useMemo(() => {
    if (courseFilter === 'ALL') return exams;
    return exams.filter((e) => String(e.courseId) === courseFilter);
  }, [exams, courseFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Đề thi & Đánh giá"
        description="Danh sách toàn bộ bài thi thuộc các môn học bạn đang giảng dạy."
        icon={FileStack}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary">
              <Link to={ROUTES.teacher.examCreate}>
                <PenLine className="size-4" aria-hidden="true" />
                Tạo đề thủ công
              </Link>
            </Button>
            <Button asChild>
              <Link to={ROUTES.teacher.examImport}>
                <Sparkles className="size-4" aria-hidden="true" />
                Nhập đề từ Word/PDF (AI)
              </Link>
            </Button>
          </div>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {courses.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={courseFilter === 'ALL' ? 'default' : 'secondary'}
            onClick={() => {
              setCourseFilter('ALL');
              setSearchParams({});
            }}
          >
            Tất cả môn ({exams.length})
          </Button>
          {courses.map((c) => (
            <Button
              key={c.courseId}
              type="button"
              size="sm"
              variant={courseFilter === String(c.courseId) ? 'default' : 'secondary'}
              onClick={() => {
                setCourseFilter(String(c.courseId));
                setSearchParams({ courseId: String(c.courseId) });
              }}
            >
              {getSubjectLabel(c.code)}
            </Button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh sách đề thi…
        </div>
      ) : visibleExams.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Chưa có đề thi nào trong môn học này.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleExams.map((exam) => (
            <Card key={exam.examId} className="flex flex-col justify-between">
              <CardHeader className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="neutral">{getSubjectLabel(exam.courseCode)}</Badge>
                  <Badge variant="success">Đã xuất bản</Badge>
                </div>
                <CardTitle className="text-base leading-snug">{exam.title}</CardTitle>
                <p className="text-xs text-slate-500">{exam.courseTitle}</p>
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
                <div className="flex gap-2">
                  <Button asChild className="flex-1">
                    <Link to={ROUTES.teacher.examDetail(exam.examId)}>
                      <Eye className="size-4" aria-hidden="true" />
                      Xem đề &amp; Điểm
                    </Link>
                  </Button>
                  <Button asChild variant="secondary" className="flex-1">
                    <Link to={`${ROUTES.teacher.analytics}?courseId=${exam.courseId}&examId=${exam.examId}`}>
                      <BarChart3 className="size-4" aria-hidden="true" />
                      Thống kê điểm
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default TeacherExamsPage;
