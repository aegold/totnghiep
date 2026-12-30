import { BookOpen, Loader2, PlayCircle, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  getSubjectTheme,
  SUBJECT_GROUPS,
  type SubjectGroupId,
} from '@/features/knowledge-graph/utils/subjectTheme';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { cn } from '@/lib/utils';

interface CourseSummaryDto {
  courseId: number;
  code: string;
  title: string;
  published: boolean;
}

export function StudentCoursesPage(): ReactElement {
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [groupFilter, setGroupFilter] = useState<'ALL' | SubjectGroupId>('ALL');
  const [query, setQuery] = useState<string>('');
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

  const sortedCourses = useMemo(() => {
    return [...courses].sort(
      (a, b) => getSubjectTheme(a.code).order - getSubjectTheme(b.code).order,
    );
  }, [courses]);

  const filteredCourses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortedCourses.filter((course) => {
      const theme = getSubjectTheme(course.code);
      if (groupFilter !== 'ALL' && theme.groupId !== groupFilter) return false;
      if (!q) return true;
      const label = getSubjectLabel(course.code).toLowerCase();
      return course.title.toLowerCase().includes(q) || label.includes(q);
    });
  }, [sortedCourses, groupFilter, query]);

  const groupedSections = useMemo(() => {
    const sections = SUBJECT_GROUPS.map((g) => ({
      ...g,
      items: filteredCourses.filter((c) => getSubjectTheme(c.code).groupId === g.id),
    })).filter((s) => s.items.length > 0);

    const others = filteredCourses.filter((c) => getSubjectTheme(c.code).groupId === 'OTHER');
    if (others.length > 0) {
      sections.push({
        id: 'OTHER',
        label: 'Môn học khác',
        description: 'Các khóa học bổ trợ và chuyên đề mở rộng',
        items: others,
      });
    }
    return sections;
  }, [filteredCourses]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Kho Môn học &amp; Tài liệu THPT
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Toàn bộ môn thi THPT Quốc gia (GDPT 2018) được mở công khai: đọc bài giảng, tài liệu PDF theo chương và hỏi Gia sư AI trực tiếp.
        </p>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGroupFilter('ALL')}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
              groupFilter === 'ALL'
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            Tất cả tổ hợp ({courses.length})
          </button>
          {SUBJECT_GROUPS.map((g) => {
            const count = sortedCourses.filter(
              (c) => getSubjectTheme(c.code).groupId === g.id,
            ).length;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setGroupFilter(g.id)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                  groupFilter === g.id
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                )}
              >
                {g.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm môn học, khóa học…"
            className="pl-9 text-sm"
          />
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

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh sách môn học…
        </div>
      ) : groupedSections.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Không tìm thấy môn học nào phù hợp với bộ lọc hiện tại.
        </Card>
      ) : (
        <div className="space-y-8">
          {groupedSections.map((section) => (
            <section key={section.id} className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-slate-200 pb-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{section.label}</h2>
                  <p className="text-xs text-slate-500">{section.description}</p>
                </div>
                <span className="text-xs font-medium text-slate-400">
                  {section.items.length} môn học
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {section.items.map((course) => {
                  const theme = getSubjectTheme(course.code);
                  return (
                    <Card
                      key={course.courseId}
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
                            <span
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: theme.dot }}
                              aria-hidden="true"
                            />
                            {getSubjectLabel(course.code)}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                            <BookOpen className="size-3.5" aria-hidden="true" />
                            Bài giảng &amp; PDF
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
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export default StudentCoursesPage;
