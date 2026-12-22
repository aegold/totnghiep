import { BookOpen, Server, ShieldCheck, UserCog } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { StatCard } from '@/components/layout/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';
import { http } from '@/lib/apiClient';
import { getRoleLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';

interface HealthDto {
  status?: string;
  service?: string;
}

export function AdminDashboard(): ReactElement {
  const { user } = useAuth();
  const [roles, setRoles] = useState<string[]>([]);
  const [userCount, setUserCount] = useState<number | null>(null);
  const [courseCount, setCourseCount] = useState<number | null>(null);
  const [healthStatus, setHealthStatus] = useState<string>('Đang kiểm tra…');

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      http.get<string[]>('/admin/users/roles'),
      http.get<HealthDto>('/health'),
      http.get<unknown[]>('/admin/users'),
      http.get<unknown[]>('/admin/courses'),
    ]).then(([rolesRes, healthRes, usersRes, coursesRes]) => {
      if (!active) return;
      if (rolesRes.status === 'fulfilled' && Array.isArray(rolesRes.value)) {
        setRoles(rolesRes.value);
      }
      if (healthRes.status === 'fulfilled' && healthRes.value?.status) {
        setHealthStatus(healthRes.value.status === 'UP' ? 'Hoạt động tốt' : healthRes.value.status);
      } else {
        setHealthStatus('Đã kết nối API');
      }
      if (usersRes.status === 'fulfilled' && Array.isArray(usersRes.value)) {
        setUserCount(usersRes.value.length);
      }
      if (coursesRes.status === 'fulfilled' && Array.isArray(coursesRes.value)) {
        setCourseCount(coursesRes.value.length);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tổng quan nền tảng"
        description={`Đang đăng nhập với tài khoản ${user?.email ?? 'quản trị viên'}.`}
        icon={Server}
        actions={
          <Button asChild>
            <Link to={ROUTES.admin.users}>
              <UserCog aria-hidden="true" />
              Quản lý người dùng
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tình trạng Backend" value={healthStatus} icon={Server} tone="success" />
        <StatCard
          label="Tổng tài khoản"
          value={userCount !== null ? userCount : '—'}
          icon={UserCog}
          tone="brand"
        />
        <StatCard
          label="Môn học hệ thống"
          value={courseCount !== null ? courseCount : '—'}
          icon={BookOpen}
          tone="brand"
        />
        <StatCard label="Số nhóm quyền" value={roles.length || 3} icon={ShieldCheck} tone="neutral" />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Các vai trò hệ thống hỗ trợ</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {(roles.length > 0 ? roles : ['ROLE_STUDENT', 'ROLE_TEACHER', 'ROLE_ADMIN']).map(
              (role) => (
                  <Badge key={role} variant="neutral">
                    {getRoleLabel(role)}
                  </Badge>
              ),
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Lối tắt quản trị</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button asChild variant="secondary">
              <Link to={ROUTES.admin.users}>
                <UserCog className="size-4" aria-hidden="true" />
                Quản lý người dùng
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to={ROUTES.admin.courses}>
                <BookOpen className="size-4" aria-hidden="true" />
                Danh mục môn học
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default AdminDashboard;
