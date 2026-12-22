import { Loader2, Users } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { http } from '@/lib/apiClient';

interface TeacherStudentRow {
  userId: number;
  username: string;
  fullName: string;
  email: string;
  submissionCount: number;
  avgScorePercent: number;
}

export function TeacherStudentsPage(): ReactElement {
  const [students, setStudents] = useState<TeacherStudentRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void http
      .get<TeacherStudentRow[]>('/teacher/students')
      .then((res) => {
        if (active) setStudents(Array.isArray(res) ? res : []);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách học sinh.');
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
        title="Học sinh"
        description="Danh sách học sinh đã tham gia làm bài trong các môn học bạn phụ trách."
        icon={Users}
      />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải danh sách học sinh…
        </div>
      ) : students.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Chưa có học sinh nào nộp bài trong môn học của bạn.
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Họ và tên</th>
                  <th className="px-4 py-3">Tài khoản</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3 text-right">Số lượt nộp</th>
                  <th className="px-4 py-3 text-right">Điểm TB</th>
                  <th className="px-4 py-3">Đánh giá</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((s) => (
                  <tr key={s.userId} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{s.fullName}</td>
                    <td className="px-4 py-3 text-slate-600">{s.username}</td>
                    <td className="px-4 py-3 text-slate-600">{s.email}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{s.submissionCount}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {s.avgScorePercent.toFixed(1)}%
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          s.avgScorePercent >= 80
                            ? 'success'
                            : s.avgScorePercent >= 50
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {s.avgScorePercent >= 80
                          ? 'Tốt'
                          : s.avgScorePercent >= 50
                            ? 'Trung bình'
                            : 'Cần hỗ trợ'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default TeacherStudentsPage;
