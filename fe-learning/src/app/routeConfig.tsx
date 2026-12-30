import { BookOpen, ClipboardCheck, FileStack, Gauge, GraduationCap, Settings, TrendingUp, UserCog, Users, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, type ComponentType } from 'react';
/**
 * The preview page is lazily loaded because it pulls in KaTeX + react-markdown
 * (~250 kB gzipped). Keeping it out of the initial chunk means the rest of the
 * LMS — including any host that does not render questions — pays nothing.
 */
export const QuestionEnginePreviewPage = lazy<ComponentType>(
  () => import('@/features/question-engine/pages/QuestionEnginePreviewPage'),
);

/*
 * Both teacher tools are lazy: the analytics page pulls in Recharts (~110 kB
 * gzipped), which no other part of the LMS needs.
 */
export const TeacherAnalyticsPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherAnalyticsPage'),
);

export const TeacherQuestionBuilderPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherQuestionBuilderPage'),
);
import { ROUTES } from '@/lib/routes';
import { RoleType } from '@/types/auth';

/** Route-level code splitting: only landing dashboards load lazily. */
export const StudentDashboard = lazy<ComponentType>(
  () => import('@/features/student/pages/StudentDashboard'),
);
export const StudentCoursesPage = lazy<ComponentType>(
  () => import('@/features/student/pages/StudentCoursesPage'),
);
export const StudentExamsPage = lazy<ComponentType>(
  () => import('@/features/student/pages/StudentExamsPage'),
);
export const StudentAiTutorPage = lazy<ComponentType>(
  () => import('@/features/student/pages/StudentAiTutorPage'),
);
export const StudentProgressPage = lazy<ComponentType>(
  () => import('@/features/student/pages/StudentProgressPage'),
);
export const SkillTreePage = lazy<ComponentType>(
  () => import('@/features/knowledge-graph/pages/SkillTreePage'),
);
export const TeacherDashboard = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherDashboard'),
);
export const TeacherCoursesPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherCoursesPage'),
);
export const TeacherExamsPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherExamsPage'),
);
export const TeacherExamCreatePage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherExamCreatePage'),
);
export const TeacherExamImportPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherExamImportPage'),
);
export const TeacherExamDetailPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherExamDetailPage'),
);
export const TeacherQuestionsPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherQuestionsPage'),
);
export const TeacherStudentsPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherStudentsPage'),
);
export const TeacherGradingPage = lazy<ComponentType>(
  () => import('@/features/teacher/pages/TeacherGradingPage'),
);
export const AdminDashboard = lazy<ComponentType>(
  () => import('@/features/admin/pages/AdminDashboard'),
);
export const AdminUsersPage = lazy<ComponentType>(
  () => import('@/features/admin/pages/AdminUsersPage'),
);
export const AdminCoursesPage = lazy<ComponentType>(
  () => import('@/features/admin/pages/AdminCoursesPage'),
);
export const AdminSettingsPage = lazy<ComponentType>(
  () => import('@/features/admin/pages/AdminSettingsPage'),
);
export const AdminLogsPage = lazy<ComponentType>(
  () => import('@/features/admin/pages/AdminLogsPage'),
);

export interface SubtreePage {
  /** Absolute path, e.g. `/student/courses`. */
  path: string;
  /** Label exposed to breadcrumb tooling via `handle`. */
  crumb: string;
  /** Inline module for screens landing in a later stage. */
  render: () => JSX.Element;
}

export interface SubtreeConfig {
  role: RoleType;
  /** Parent path itself, which also renders the dashboard as its index route. */
  indexRoute: string;
  dashboardPath: string;
  dashboard: ComponentType;
  pages: readonly SubtreePage[];
}

/** Icons reserved for the upcoming feature slices. */
export const FUTURE_ICONS: Readonly<Record<string, LucideIcon>> = {
  courses: BookOpen,
  exams: ClipboardCheck,
  grading: Gauge,
  tutor: GraduationCap,
  progress: TrendingUp,
  users: Users,
  accounts: UserCog,
  settings: Settings,
  assessments: FileStack,
};

export const STUDENT_SUBTREE: SubtreeConfig = {
  role: RoleType.STUDENT,
  indexRoute: ROUTES.student.root,
  dashboardPath: ROUTES.student.dashboard,
  dashboard: StudentDashboard,
  pages: [
    {
      path: ROUTES.student.courses,
      crumb: 'Môn học của tôi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <StudentCoursesPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.student.exams,
      crumb: 'Bài thi của tôi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <StudentExamsPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.student.aiTutor,
      crumb: 'Trợ giảng AI',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <StudentAiTutorPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.student.skills,
      crumb: 'Lộ trình tri thức',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <SkillTreePage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.student.progress,
      crumb: 'Tiến độ',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <StudentProgressPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.student.enginePreview,
      crumb: 'Trình soạn câu hỏi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <QuestionEnginePreviewPage />
        </Suspense>
      ),
    },
  ],
};

/** Placeholder shown while the heavy KaTeX chunk downloads. */
function EnginePreviewSkeleton(): JSX.Element {
  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <div className="h-8 w-56 animate-pulse rounded-md bg-slate-200" />
      {[0, 1, 2].map((index: number) => (
        <div key={index} className="h-40 animate-pulse rounded-[--radius-card] bg-slate-100" />
      ))}
      <span className="sr-only">Đang tải trình soạn câu hỏi…</span>
    </div>
  );
}

export const TEACHER_SUBTREE: SubtreeConfig = {
  role: RoleType.TEACHER,
  indexRoute: ROUTES.teacher.root,
  dashboardPath: ROUTES.teacher.dashboard,
  dashboard: TeacherDashboard,
  pages: [
    {
      path: ROUTES.teacher.courses,
      crumb: 'Môn học của tôi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherCoursesPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.exams,
      crumb: 'Bài thi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherExamsPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.examCreate,
      crumb: 'Tạo đề thủ công',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherExamCreatePage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.examImport,
      crumb: 'Nhập đề AI',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherExamImportPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.examDetailPattern,
      crumb: 'Chi tiết đề thi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherExamDetailPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.questions,
      crumb: 'Ngân hàng câu hỏi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherQuestionsPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.grading,
      crumb: 'Chấm điểm',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherGradingPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.students,
      crumb: 'Sinh viên',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherStudentsPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.questionBuilder,
      crumb: 'Trình soạn câu hỏi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherQuestionBuilderPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.teacher.analytics,
      crumb: 'Phân tích',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <TeacherAnalyticsPage />
        </Suspense>
      ),
    },
  ],
};

export const ADMIN_SUBTREE: SubtreeConfig = {
  role: RoleType.ADMIN,
  indexRoute: ROUTES.admin.root,
  dashboardPath: ROUTES.admin.dashboard,
  dashboard: AdminDashboard,
  pages: [
    {
      path: ROUTES.admin.users,
      crumb: 'Người dùng',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <AdminUsersPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.admin.courses,
      crumb: 'Môn học',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <AdminCoursesPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.admin.logs,
      crumb: 'Nhật ký & Log lỗi',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <AdminLogsPage />
        </Suspense>
      ),
    },
    {
      path: ROUTES.admin.settings,
      crumb: 'Cài đặt hệ thống',
      render: () => (
        <Suspense fallback={<EnginePreviewSkeleton />}>
          <AdminSettingsPage />
        </Suspense>
      ),
    },
  ],
};