import {
  BookOpen,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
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
import { Input } from '@/components/ui/input';
import {
  getSubjectTheme,
  SUBJECT_GROUPS,
  type SubjectGroupId,
} from '@/features/knowledge-graph/utils/subjectTheme';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { cn } from '@/lib/utils';

interface AdminSubjectDto {
  subjectId: number;
  code: string;
  name: string;
  description?: string | null;
}

interface AdminCourseDto {
  courseId: number;
  subjectId: number;
  code: string;
  subjectName: string;
  title: string;
  description?: string | null;
  published: boolean;
  chapterCount: number;
  lessonCount: number;
  examCount: number;
}

interface FormState {
  subjectId: number;
  title: string;
  description: string;
  published: boolean;
}

export function AdminCoursesPage(): ReactElement {
  const [courses, setCourses] = useState<AdminCourseDto[]>([]);
  const [subjects, setSubjects] = useState<AdminSubjectDto[]>([]);
  const [groupFilter, setGroupFilter] = useState<'ALL' | SubjectGroupId>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const [query, setQuery] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create / Edit dialog state
  const [dialogOpen, setDialogOpen] = useState<boolean>(false);
  const [editing, setEditing] = useState<AdminCourseDto | null>(null);
  const [form, setForm] = useState<FormState>({
    subjectId: 1,
    title: '',
    description: '',
    published: true,
  });
  const [saving, setSaving] = useState<boolean>(false);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<AdminCourseDto | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [coursesRes, subjectsRes] = await Promise.all([
        http.get<AdminCourseDto[]>('/admin/courses'),
        http.get<AdminSubjectDto[]>('/admin/subjects'),
      ]);
      setCourses(Array.isArray(coursesRes) ? coursesRes : []);
      setSubjects(Array.isArray(subjectsRes) ? subjectsRes : []);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được danh mục môn học.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const sortedCourses = useMemo(
    () => [...courses].sort((a, b) => getSubjectTheme(a.code).order - getSubjectTheme(b.code).order),
    [courses],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortedCourses.filter((c) => {
      const theme = getSubjectTheme(c.code);
      if (groupFilter !== 'ALL' && theme.groupId !== groupFilter) return false;
      if (statusFilter === 'PUBLISHED' && !c.published) return false;
      if (statusFilter === 'DRAFT' && c.published) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        getSubjectLabel(c.code).toLowerCase().includes(q) ||
        (c.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [sortedCourses, groupFilter, statusFilter, query]);

  const openCreate = (): void => {
    setEditing(null);
    setForm({
      subjectId: subjects[0]?.subjectId ?? 1,
      title: '',
      description: '',
      published: true,
    });
    setDialogOpen(true);
  };

  const openEdit = (course: AdminCourseDto): void => {
    setEditing(course);
    setForm({
      subjectId: course.subjectId,
      title: course.title,
      description: course.description ?? '',
      published: course.published,
    });
    setDialogOpen(true);
  };

  const handleSave = async (): Promise<void> => {
    if (!form.title.trim()) {
      setError('Vui lòng nhập tên khóa học / môn học.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await http.put(`/admin/courses/${editing.courseId}`, {
          subjectId: form.subjectId,
          title: form.title.trim(),
          description: form.description.trim(),
          published: form.published,
        });
        setNotice(`Đã cập nhật "${form.title.trim()}".`);
      } else {
        await http.post('/admin/courses', {
          subjectId: form.subjectId,
          title: form.title.trim(),
          description: form.description.trim(),
          published: form.published,
        });
        setNotice(`Đã tạo mới khóa học "${form.title.trim()}".`);
      }
      setDialogOpen(false);
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không lưu được khóa học.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (course: AdminCourseDto): Promise<void> => {
    try {
      await http.put(`/admin/courses/${course.courseId}`, {
        published: !course.published,
      });
      setNotice(
        !course.published
          ? `Đã xuất bản "${course.title}".`
          : `Đã chuyển "${course.title}" về Bản nháp.`,
      );
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không đổi được trạng thái xuất bản.');
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await http.delete(`/admin/courses/${deleteTarget.courseId}`);
      setNotice(`Đã xóa khóa học "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không xóa được khóa học.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quản trị Môn học & Khóa học"
        description="Thêm mới, chỉnh sửa, ẩn/xuất bản và xóa mềm các khóa học THPT trên toàn nền tảng (chỉ Admin)."
        icon={BookOpen}
        actions={
          <Button onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            Thêm khóa học
          </Button>
        }
      />

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setGroupFilter('ALL')}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-xs font-medium',
              groupFilter === 'ALL'
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            Tất cả ({courses.length})
          </button>
          {SUBJECT_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupFilter(g.id)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-xs font-medium',
                groupFilter === g.id
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {g.label}
            </button>
          ))}
          <span className="mx-1 text-slate-300">|</span>
          {(['ALL', 'PUBLISHED', 'DRAFT'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={cn(
                'rounded-lg border px-2.5 py-1.5 text-xs font-medium',
                statusFilter === st
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {st === 'ALL' ? 'Mọi trạng thái' : st === 'PUBLISHED' ? 'Công khai' : 'Bản nháp'}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm khóa học, môn học…"
            className="pl-9 text-sm"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh mục môn học…
        </div>
      ) : filtered.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Không có khóa học nào phù hợp với bộ lọc hiện tại.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((course) => {
            const theme = getSubjectTheme(course.code);
            return (
              <Card
                key={course.courseId}
                className={cn('flex flex-col justify-between border-t-4', theme.topBorder)}
              >
                <CardHeader className="space-y-2 pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
                        theme.pill,
                      )}
                    >
                      <span className="size-1.5 rounded-full" style={{ backgroundColor: theme.dot }} />
                      {getSubjectLabel(course.code)}
                    </span>
                    <Badge variant={course.published ? 'success' : 'neutral'}>
                      {course.published ? 'Công khai' : 'Bản nháp'}
                    </Badge>
                  </div>
                  <CardTitle className="text-base leading-snug">{course.title}</CardTitle>
                  {course.description && (
                    <p className="line-clamp-2 text-xs text-slate-500">{course.description}</p>
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    <span>#{course.courseId}</span>
                    <span>•</span>
                    <span>{course.chapterCount} chương</span>
                    <span>•</span>
                    <span>{course.lessonCount} bài học</span>
                    <span>•</span>
                    <span>{course.examCount} đề thi</span>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" className="flex-1" onClick={() => openEdit(course)}>
                      <Pencil className="size-3.5" aria-hidden="true" />
                      Sửa
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="flex-1"
                      onClick={() => void handleTogglePublish(course)}
                    >
                      {course.published ? (
                        <>
                          <EyeOff className="size-3.5" aria-hidden="true" />
                          Ẩn
                        </>
                      ) : (
                        <>
                          <Eye className="size-3.5" aria-hidden="true" />
                          Xuất bản
                        </>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      onClick={() => setDeleteTarget(course)}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Chỉnh sửa khóa học' : 'Thêm khóa học mới'}</DialogTitle>
            <DialogDescription>
              Khóa học công khai sẽ hiển thị cho toàn bộ Giáo viên và Học sinh trên hệ thống.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Bộ môn</label>
              <select
                value={form.subjectId}
                onChange={(e) => setForm((f) => ({ ...f, subjectId: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              >
                {subjects.map((s) => (
                  <option key={s.subjectId} value={s.subjectId}>
                    {getSubjectLabel(s.code)} ({s.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Tên khóa học *</label>
              <Input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="VD: Toán 12 — Chuyên đề Ôn thi THPT"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Mô tả ngắn</label>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Mô tả trọng tâm chương trình học…"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.published}
                onChange={(e) => setForm((f) => ({ ...f, published: e.target.checked }))}
                className="accent-brand-600"
              />
              Xuất bản công khai ngay cho Học sinh &amp; Giáo viên
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              Hủy
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Tạo khóa học'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Xác nhận xóa khóa học</DialogTitle>
            <DialogDescription>
              Bạn chắc chắn muốn xóa mềm khóa học <b>{deleteTarget?.title}</b>? Dữ liệu lịch sử làm bài và đồ thị kiến thức vẫn được bảo toàn.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? 'Đang xóa…' : 'Xóa khóa học'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default AdminCoursesPage;
