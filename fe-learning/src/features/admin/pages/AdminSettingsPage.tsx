import { Server, Settings } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { http } from '@/lib/apiClient';
import { getRoleLabel } from '@/lib/i18n/labels';

interface HealthDto {
  status?: string;
  service?: string;
  timestamp?: string;
}

export function AdminSettingsPage(): ReactElement {
  const [health, setHealth] = useState<HealthDto | null>(null);
  const [roles, setRoles] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      http.get<HealthDto>('/health'),
      http.get<string[]>('/admin/users/roles'),
    ]).then(([healthRes, rolesRes]) => {
      if (!active) return;
      if (healthRes.status === 'fulfilled' && healthRes.value) {
        setHealth(healthRes.value);
      }
      if (rolesRes.status === 'fulfilled' && Array.isArray(rolesRes.value)) {
        setRoles(rolesRes.value);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cài đặt hệ thống"
        description="Thông tin cấu hình vận hành và trạng thái các dịch vụ lõi."
        icon={Settings}
      />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Server className="size-4 text-brand-600" aria-hidden="true" />
              Backend API
            </CardTitle>
            <Badge variant={health?.status === 'UP' ? 'success' : 'neutral'}>
              {health?.status ?? 'CONNECTED'}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p>
              <span className="font-medium text-slate-900">Base Path:</span> /api/v1
            </p>
            <p>
              <span className="font-medium text-slate-900">Tài liệu tĩnh:</span> /uploads/materials/**
            </p>
            <p>
              <span className="font-medium text-slate-900">Trợ giảng AI:</span> Proxy SSE /api/v1/ai/tutor/chat-stream
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Phân quyền (RBAC)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {(roles.length > 0 ? roles : ['ROLE_STUDENT', 'ROLE_TEACHER', 'ROLE_ADMIN']).map(
              (r) => (
                <Badge key={r} variant="neutral">
                  {getRoleLabel(r)}
                </Badge>
              ),
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default AdminSettingsPage;
