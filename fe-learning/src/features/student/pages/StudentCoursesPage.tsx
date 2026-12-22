import { BookOpen, Loader2, PlayCircle } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';

interface CourseSummaryDto {
  courseId: number;
  code: string;
  title: string;
  published: boolean;
}

export function StudentCoursesPage(): ReactElement {
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void http
      .get<CourseSummaryDto[]>('/student/courses')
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
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Khóa học &amp; Tài liệu
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Đọc tài liệu PDF theo từng chương bài học và hỏi AI ngay trên đoạn văn bản đang xem.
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
          Đang tải danh sách môn học…
        </div>
      ) : courses.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Hiện chưa có môn học nào được xuất bản.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {courses.map((course) => (
            <Card key={course.courseId} className="flex flex-col justify-between">
              <CardHeader className="space-y-2 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="neutral">{getSubjectLabel(course.code)}</Badge>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <BookOpen className="size-3.5" aria-hidden="true" />
                    Tài liệu PDF &amp; Bài giảng
                  </span>
                </div>
                <CardTitle className="text-base leading-snug">{course.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full">
                  <Link to={ROUTES.student.learn(course.courseId)}>
                    <PlayCircle className="size-4" aria-hidden="true" />
                    Vào học theo chương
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

export default StudentCoursesPage;
