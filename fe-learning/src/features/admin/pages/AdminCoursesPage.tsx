import { BookOpen, Loader2 } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';

import { getSubjectLabel } from '@/lib/i18n/labels';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { http } from '@/lib/apiClient';

interface CourseSummaryDto {
  courseId: number;
  code: string;
  title: string;
  published: boolean;
}

export function AdminCoursesPage(): ReactElement {
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void http
      .get<CourseSummaryDto[]>('/admin/courses')
      .then((res) => {
        if (active) setCourses(Array.isArray(res) ? res : []);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh mục môn học.');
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
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900">
          <BookOpen className="size-5 text-brand-600" aria-hidden="true" />
          Danh mục môn học
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Toàn bộ các môn học đã xuất bản trên nền tảng.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh mục môn học…
        </div>
      ) : courses.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">Chưa có môn học nào.</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => (
            <Card key={course.courseId}>
              <CardHeader className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="neutral">{getSubjectLabel(course.code)}</Badge>
                  <Badge variant={course.published ? 'success' : 'neutral'}>
                    {course.published ? 'Đã xuất bản' : 'Bản nháp'}
                  </Badge>
                </div>
                <CardTitle className="text-base leading-snug">{course.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-slate-500">Mã khóa học: #{course.courseId}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default AdminCoursesPage;
