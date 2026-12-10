import { Loader2, type LucideIcon } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { http } from '@/lib/apiClient';
import { ROUTES } from '@/lib/routes';
import { alerts } from '@/stores/alertStore';

export interface StudentLaunchButtonProps {
  kind: 'course' | 'exam';
  label: string;
  icon: LucideIcon;
}

/**
 * Resolves the first published course or exam from the backend instead of
 * hardcoding id `1`, which breaks whenever database AUTO_INCREMENT differs.
 */
export async function resolveFirstPublishedId(kind: 'course' | 'exam'): Promise<number | null> {
  try {
    if (kind === 'course') {
      const courses = await http.get<{ courseId: number }[]>('/student/courses');
      return courses[0]?.courseId ?? null;
    }
    const exams = await http.get<{ examId: number }[]>('/student/exams');
    return exams[0]?.examId ?? null;
  } catch {
    return null;
  }
}

export function StudentLaunchButton({
  kind,
  label,
  icon: Icon,
}: StudentLaunchButtonProps): ReactElement {
  const navigate = useNavigate();
  const [loading, setLoading] = useState<boolean>(false);

  const handleClick = async (): Promise<void> => {
    setLoading(true);
    try {
      const id = await resolveFirstPublishedId(kind);
      if (id === null) {
        if (kind === 'course') {
          void navigate(ROUTES.student.learn(1));
        } else {
          alerts.warning('Chưa có bài thi khả dụng', 'Hiện chưa có bài thi nào được công bố.');
        }
        return;
      }

      void navigate(kind === 'course' ? ROUTES.student.learn(id) : ROUTES.student.examRun(id));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button onClick={() => void handleClick()} disabled={loading}>
      {loading ? (
        <Loader2 className="animate-spin" aria-hidden="true" />
      ) : (
        <Icon aria-hidden="true" />
      )}
      {label}
    </Button>
  );
}
