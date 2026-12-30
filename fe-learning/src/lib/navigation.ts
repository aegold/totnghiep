import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FilePlus2,
  FileStack,
  GraduationCap,
  LayoutDashboard,
  MessageSquare,
  Network,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { ROUTES } from '@/lib/routes';
import { RoleType } from '@/types/auth';

export interface NavigationItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Visible in the sidebar, collapsed or not. */
  showInSidebar: boolean;
}

/** Per-role navigation. Order here is the order shown in the sidebar. */
const NAVIGATION_BY_ROLE: Readonly<Record<RoleType, readonly NavigationItem[]>> = {
  [RoleType.STUDENT]: [
    { label: 'Tổng quan học tập', to: ROUTES.student.dashboard, icon: LayoutDashboard, showInSidebar: true },
    { label: 'Khóa học & Tài liệu', to: ROUTES.student.courses, icon: BookOpen, showInSidebar: true },
    { label: 'Luyện đề & Lịch sử', to: ROUTES.student.exams, icon: ClipboardCheck, showInSidebar: true },
    { label: 'Trợ giảng AI', to: ROUTES.student.aiTutor, icon: MessageSquare, showInSidebar: true },
    { label: 'Lộ trình tri thức', to: ROUTES.student.skills, icon: Network, showInSidebar: true },
  ],
  [RoleType.TEACHER]: [
    { label: 'Tổng quan lớp học', to: ROUTES.teacher.dashboard, icon: LayoutDashboard, showInSidebar: true },
    { label: 'Môn học & Học liệu', to: ROUTES.teacher.courses, icon: BookOpen, showInSidebar: true },
    { label: 'Ngân hàng câu hỏi', to: ROUTES.teacher.questions, icon: FilePlus2, showInSidebar: true },
    { label: 'Đề thi & Bài làm', to: ROUTES.teacher.exams, icon: FileStack, showInSidebar: true },
    { label: 'Kết quả & Chấm điểm', to: ROUTES.teacher.grading, icon: ClipboardCheck, showInSidebar: true },
    { label: 'Học sinh', to: ROUTES.teacher.students, icon: Users, showInSidebar: true },
    { label: 'Phân tích học tập', to: ROUTES.teacher.analytics, icon: BarChart3, showInSidebar: true },
  ],
  [RoleType.ADMIN]: [
    { label: 'Tổng quan hệ thống', to: ROUTES.admin.dashboard, icon: LayoutDashboard, showInSidebar: true },
    { label: 'Quản lý người dùng', to: ROUTES.admin.users, icon: UserCog, showInSidebar: true },
    { label: 'Danh mục môn học', to: ROUTES.admin.courses, icon: GraduationCap, showInSidebar: true },
    { label: 'Nhật ký & Log lỗi', to: ROUTES.admin.logs, icon: ScrollText, showInSidebar: true },
    { label: 'Cài đặt hệ thống', to: ROUTES.admin.settings, icon: Settings, showInSidebar: true },
  ],
};

/**
 * Flattens the navigation of every role the principal holds.
 * Duplicates (identical `to`) are removed while preserving first-seen order.
 */
export const buildNavigation = (roles: readonly RoleType[]): NavigationItem[] => {
  const seen = new Set<string>();
  const items: NavigationItem[] = [];

  for (const role of roles) {
    for (const item of NAVIGATION_BY_ROLE[role] ?? []) {
      if (!seen.has(item.to)) {
        seen.add(item.to);
        items.push(item);
      }
    }
  }

  return items;
};

/** Path prefixes a role is allowed to enter. */
export const ROLE_HOME_PREFIX: Readonly<Record<RoleType, string>> = {
  [RoleType.ADMIN]: ROUTES.admin.root,
  [RoleType.TEACHER]: ROUTES.teacher.root,
  [RoleType.STUDENT]: ROUTES.student.root,
};

/** Every guarded path prefix, used by the catch-all guard. */
export const ALL_GUARDED_PREFIXES: readonly string[] = [
  ROLE_HOME_PREFIX[RoleType.STUDENT],
  ROLE_HOME_PREFIX[RoleType.TEACHER],
  ROLE_HOME_PREFIX[RoleType.ADMIN],
];

export const ROLE_ICON: Readonly<Record<RoleType, LucideIcon>> = {
  [RoleType.ADMIN]: ShieldCheck,
  [RoleType.TEACHER]: GraduationCap,
  [RoleType.STUDENT]: BookOpen,
};

export const ROLE_LABEL: Readonly<Record<RoleType, string>> = {
  [RoleType.ADMIN]: 'Quản trị viên',
  [RoleType.TEACHER]: 'Giáo viên',
  [RoleType.STUDENT]: 'Học sinh',
};