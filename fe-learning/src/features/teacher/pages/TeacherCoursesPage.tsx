import { BarChart3, BookOpen, FilePlus2, Loader2 } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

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
  published: boolean;
}

export function TeacherCoursesPage(): ReactElement {
  const [courses, setCourses] = useState<TeacherCourseDto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void http
      .get<TeacherCourseDto[]>('/teacher/courses/mine')
      .then((res) => {
        if (active) setCourses(Array.isArray(res) ? res : []);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách môn học.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Môn học của tôi"
        description="Danh sách các môn học bạn đang phụ trách."
        icon={BookOpen}
        actions={
          <Button asChild>
            <Link to={ROUTES.teacher.questionBuilder}>
              <FilePlus2 className="size-4" aria-hidden="true" />
              Soạn câu hỏi mới
            </Link>
          </Button>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh sách môn học…
        </div>
      ) : courses.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Chưa có môn học nào được gán cho tài khoản này.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => (
            <Card key={course.courseId} className="flex flex-col justify-between">
              <CardHeader className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="neutral">{getSubjectLabel(course.code)}</Badge>
                  <Badge variant={course.published ? 'success' : 'neutral'}>
                    {course.published ? 'Đã xuất bản' : 'Bản nháp'}
                  </Badge>
                </div>
                <CardTitle className="text-base leading-snug">{course.title}</CardTitle>
              </CardHeader>
              <CardContent className="flex gap-2">
                <Button asChild variant="secondary" className="flex-1">
                  <Link to={`${ROUTES.teacher.analytics}?courseId=${course.courseId}`}>
                    <BarChart3 className="size-4" aria-hidden="true" />
                    Phân tích
                  </Link>
                </Button>
                <Button asChild variant="ghost" className="flex-1">
                  <Link to={`${ROUTES.teacher.exams}?courseId=${course.courseId}`}>
                    Xem đề thi
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default TeacherCoursesPage;
