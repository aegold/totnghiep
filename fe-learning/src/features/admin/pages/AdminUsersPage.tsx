import { Loader2, Plus, Search, UserCog } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/useAuth';
import { http } from '@/lib/apiClient';
import { getRoleLabel } from '@/lib/i18n/labels';
import { cn } from '@/lib/utils';
import { alerts } from '@/stores/alertStore';

interface AdminUserSummary {
  userId: number;
  username: string;
  email: string;
  fullName: string;
  active: boolean;
  roles: string[];
}

export function AdminUsersPage(): ReactElement {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [query, setQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  // Create user dialog (UC05)
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [form, setForm] = useState({
    username: '',
    fullName: '',
    email: '',
    password: '',
    role: 'ROLE_STUDENT',
  });

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await http.get<AdminUserSummary[]>('/admin/users');
      setUsers(Array.isArray(res) ? res : []);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Không tải được danh sách người dùng.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleStatus = async (user: AdminUserSummary): Promise<void> => {
    if (currentUser && user.userId === currentUser.userId) {
      alerts.warning('Không thể tự khóa', 'Bạn không thể khóa chính tài khoản quản trị đang đăng nhập.');
      return;
    }
    const next = !user.active;
    const confirmed = window.confirm(
      next
        ? `Xác nhận mở khóa tài khoản "${user.username}"?`
        : `Xác nhận khóa tài khoản "${user.username}"? Người dùng sẽ không thể đăng nhập.`,
    );
    if (!confirmed) return;

    setUpdatingId(user.userId);
    try {
      await http.patch(`/admin/users/${user.userId}/status?active=${next}`);
      setUsers((curr) =>
        curr.map((u) => (u.userId === user.userId ? { ...u, active: next } : u)),
      );
      alerts.success(
        next ? 'Đã kích hoạt' : 'Đã vô hiệu hóa',
        `Tài khoản ${user.username} đã được cập nhật.`,
      );
    } catch (cause: unknown) {
      alerts.error(
        'Không thể cập nhật',
        cause instanceof Error ? cause.message : 'Đã có lỗi xảy ra.',
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCreate = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setCreating(true);
    try {
      await http.post('/admin/users', {
        username: form.username.trim(),
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        password: form.password,
        role: form.role,
      });
      alerts.success('Tạo tài khoản thành công', `Đã tạo tài khoản ${form.username.trim()}.`);
      setCreateOpen(false);
      setForm({ username: '', fullName: '', email: '', password: '', role: 'ROLE_STUDENT' });
      void load();
    } catch (cause: unknown) {
      alerts.error(
        'Không tạo được tài khoản',
        cause instanceof Error ? cause.message : 'Vui lòng kiểm tra lại thông tin.',
      );
    } finally {
      setCreating(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      const matchRole = roleFilter === 'ALL' || u.roles.includes(roleFilter);
      const matchText =
        !q ||
        u.username.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q);
      return matchRole && matchText;
    });
  }, [users, query, roleFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900">
            <UserCog className="size-5 text-brand-600" aria-hidden="true" />
            Quản lý người dùng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Tạo tài khoản mới, phân vai trò và kiểm soát trạng thái truy cập ({users.length} tài khoản).
          </p>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          Tạo tài khoản
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên, tài khoản hoặc email…"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'ROLE_STUDENT', 'ROLE_TEACHER', 'ROLE_ADMIN'].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={cn(
                'rounded-[--radius-field] border px-3 py-1.5 text-xs font-medium transition-colors',
                roleFilter === r
                  ? 'border-brand-600 bg-brand-50 text-brand-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {r === 'ALL' ? 'Tất cả' : getRoleLabel(r)}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh sách người dùng…
        </div>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Tài khoản</th>
                  <th className="px-4 py-3">Họ và tên</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Vai trò</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                      Không tìm thấy tài khoản nào phù hợp với bộ lọc.
                    </td>
                  </tr>
                ) : (
                  filtered.map((u) => {
                    const isSelf = currentUser?.userId === u.userId;
                    return (
                      <tr key={u.userId} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{u.username}</td>
                        <td className="px-4 py-3 text-slate-700">{u.fullName}</td>
                        <td className="px-4 py-3 text-slate-600">{u.email}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {u.roles.map((r) => (
                              <Badge key={r} variant="neutral">
                                {getRoleLabel(r)}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={u.active ? 'success' : 'danger'}>
                            {u.active ? 'Hoạt động' : 'Đã khóa'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={updatingId === u.userId || isSelf}
                            title={isSelf ? 'Không thể khóa tài khoản đang đăng nhập' : undefined}
                            onClick={() => void toggleStatus(u)}
                          >
                            {isSelf ? 'Đang dùng' : u.active ? 'Khóa' : 'Mở khóa'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Create User Dialog (UC05) */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tạo tài khoản mới</DialogTitle>
            <DialogDescription>
              Quản trị viên cấp tài khoản cho Học sinh, Giáo viên hoặc Quản trị viên khác.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Tên đăng nhập</label>
              <Input
                required
                minLength={3}
                value={form.username}
                onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                placeholder="vd: hocsinh_moi"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Họ và tên</label>
              <Input
                required
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                placeholder="vd: Nguyễn Minh Anh"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Email</label>
              <Input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="minhanh@elearning.edu.vn"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Mật khẩu (tối thiểu 8 ký tự)</label>
              <Input
                required
                type="password"
                minLength={8}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="••••••••"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Vai trò</label>
              <select
                value={form.role}
                onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                className="h-10 w-full rounded-[--radius-field] border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="ROLE_STUDENT">Học sinh</option>
                <option value="ROLE_TEACHER">Giáo viên</option>
                <option value="ROLE_ADMIN">Quản trị viên</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? 'Đang tạo…' : 'Tạo tài khoản'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default AdminUsersPage;
