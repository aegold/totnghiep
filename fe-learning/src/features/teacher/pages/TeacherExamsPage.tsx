import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileStack,
  Loader2,
  PenLine,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { cn } from '@/lib/utils';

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
  const [query, setQuery] = useState<string>('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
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
        const sortedList = [...list].sort(
          (a, b) => getSubjectTheme(a.code).order - getSubjectTheme(b.code).order,
        );
        if (active) setCourses(sortedList);
        const results = await Promise.allSettled(
          sortedList.map((c) => http.get<CourseExamDto[]>(`/teacher/courses/${c.courseId}/exams`)),
        );
        if (!active) return;

        const merged: EnrichedExam[] = [];
        results.forEach((res, idx) => {
          const course = sortedList[idx];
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

  const examCountByCourse = useMemo(() => {
    const map = new Map<number, number>();
    for (const ex of exams) {
      map.set(ex.courseId, (map.get(ex.courseId) ?? 0) + 1);
    }
    return map;
  }, [exams]);

  const visibleExams = useMemo(() => {
    const q = query.trim().toLowerCase();
    return exams.filter((e) => {
      if (courseFilter !== 'ALL' && String(e.courseId) !== courseFilter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.courseTitle.toLowerCase().includes(q) ||
        getSubjectLabel(e.courseCode).toLowerCase().includes(q)
      );
    });
  }, [exams, courseFilter, query]);

  const groupedByCourse = useMemo(() => {
    const map = new Map<
      number,
      { courseId: number; code: string; courseTitle: string; items: EnrichedExam[] }
    >();
    for (const ex of visibleExams) {
      const existing = map.get(ex.courseId);
      if (existing) {
        existing.items.push(ex);
      } else {
        map.set(ex.courseId, {
          courseId: ex.courseId,
          code: ex.courseCode,
          courseTitle: ex.courseTitle,
          items: [ex],
        });
      }
    }
    return [...map.values()].sort(
      (a, b) => getSubjectTheme(a.code).order - getSubjectTheme(b.code).order,
    );
  }, [visibleExams]);

  const toggleGroup = (key: string): void => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kho Đề thi & Đánh giá"
        description="Toàn bộ đề thi THPT dùng chung trên hệ thống, phân nhóm theo 9 môn học để dễ dàng quản lý và xem thống kê."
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
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Subject filter bar + search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {courses.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCourseFilter('ALL');
                setSearchParams({});
              }}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                courseFilter === 'ALL'
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              Tất cả môn ({exams.length})
            </button>
            {courses.map((c) => {
              const theme = getSubjectTheme(c.code);
              const active = courseFilter === String(c.courseId);
              const count = examCountByCourse.get(c.courseId) ?? 0;
              return (
                <button
                  key={c.courseId}
                  type="button"
                  onClick={() => {
                    setCourseFilter(String(c.courseId));
                    setSearchParams({ courseId: String(c.courseId) });
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: active ? '#ffffff' : theme.dot }}
                    aria-hidden="true"
                  />
                  {getSubjectLabel(c.code)} ({count})
                </button>
              );
            })}
          </div>
        )}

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
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh sách đề thi…
        </div>
      ) : groupedByCourse.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Không tìm thấy đề thi nào phù hợp.
        </Card>
      ) : (
        <div className="space-y-6">
          {groupedByCourse.map((group) => {
            const theme = getSubjectTheme(group.code);
            const groupKey = String(group.courseId);
            const isCollapsed = courseFilter === 'ALL' && !query.trim() && Boolean(collapsed[groupKey]);
            return (
              <section key={group.courseId} className="space-y-3">
                <button
                  type="button"
                  onClick={() => toggleGroup(groupKey)}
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
                    <span className="hidden text-xs text-slate-500 sm:inline">
                      — {group.courseTitle}
                    </span>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                    {group.items.length} đề thi
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="grid gap-4 md:grid-cols-2">
                    {group.items.map((exam) => (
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
                              {getSubjectLabel(exam.courseCode)}
                            </span>
                            <Badge variant="success">Đã xuất bản</Badge>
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
                          <div className="flex gap-2">
                            <Button asChild className="flex-1">
                              <Link to={ROUTES.teacher.examDetail(exam.examId)}>
                                <Eye className="size-4" aria-hidden="true" />
                                Xem đề &amp; Điểm
                              </Link>
                            </Button>
                            <Button asChild variant="secondary" className="flex-1">
                              <Link
                                to={`${ROUTES.teacher.analytics}?courseId=${exam.courseId}&examId=${exam.examId}`}
                              >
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
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default TeacherExamsPage;
