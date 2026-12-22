import { Mail, ShieldCheck, User as UserIcon } from 'lucide-react';
import { type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { UserAvatar } from '@/components/ui/avatar';
import { useAuth } from '@/hooks/useAuth';
import { getRoleLabel } from '@/lib/i18n/labels';

export function ProfilePage(): ReactElement {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hồ sơ cá nhân & Tùy chọn"
        description="Thông tin tài khoản và vai trò truy cập của bạn trên hệ thống."
        icon={UserIcon}
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center gap-4">
            <UserAvatar name={user?.fullName ?? 'Người dùng'} src={user?.avatarUrl} size="lg" />
            <div>
              <CardTitle className="text-lg">{user?.fullName ?? 'Người dùng'}</CardTitle>
              <p className="text-sm text-slate-500">@{user?.username ?? '—'}</p>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <div className="flex items-center gap-2">
              <Mail className="size-4 text-slate-400" aria-hidden="true" />
              <span>{user?.email ?? 'Chưa cập nhật email'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="size-4 text-slate-400" aria-hidden="true" />
              {(user?.roles ?? []).map((role) => (
                <Badge key={role} variant="neutral">
                  {getRoleLabel(role)}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tùy chọn hiển thị</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p>
              <span className="font-medium text-slate-900">Ngôn ngữ giao diện:</span> Tiếng Việt
            </p>
            <p>
              <span className="font-medium text-slate-900">Chế độ màu:</span> Xanh Navy trầm (mặc định)
            </p>
            <p className="text-xs text-slate-500">
              Các thiết lập hiển thị được tối ưu tự động cho việc giảng dạy và ôn thi.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default ProfilePage;
