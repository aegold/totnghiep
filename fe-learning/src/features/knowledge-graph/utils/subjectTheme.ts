export type SubjectGroupId = 'CORE' | 'NATURAL' | 'SOCIAL' | 'OTHER';

export interface SubjectGroupMeta {
  id: SubjectGroupId;
  label: string;
  description: string;
}

export const SUBJECT_GROUPS: readonly SubjectGroupMeta[] = [
  {
    id: 'CORE',
    label: 'Bắt buộc & Ngoại ngữ',
    description: 'Toán học, Ngữ văn, Tiếng Anh',
  },
  {
    id: 'NATURAL',
    label: 'Khoa học Tự nhiên',
    description: 'Vật lí, Hóa học, Sinh học',
  },
  {
    id: 'SOCIAL',
    label: 'Khoa học Xã hội',
    description: 'Lịch sử, Địa lí, GDKT & Pháp luật',
  },
];

export interface SubjectTheme {
  shortLabel: string;
  topBorder: string;
  pill: string;
  dot: string;
  groupId: SubjectGroupId;
  order: number;
}

const SUBJECT_THEMES: readonly { match: string[]; theme: SubjectTheme }[] = [
  {
    match: ['toán', 'toan'],
    theme: {
      shortLabel: 'Toán học',
      topBorder: 'border-t-blue-500',
      pill: 'border-blue-200 bg-blue-50 text-blue-700',
      dot: '#3b82f6',
      groupId: 'CORE',
      order: 1,
    },
  },
  {
    match: ['ngữ văn', 'ngu van', 'nguvan', 'van'],
    theme: {
      shortLabel: 'Ngữ văn',
      topBorder: 'border-t-rose-500',
      pill: 'border-rose-200 bg-rose-50 text-rose-700',
      dot: '#f43f5e',
      groupId: 'CORE',
      order: 2,
    },
  },
  {
    match: ['tiếng anh', 'tieng anh', 'anh'],
    theme: {
      shortLabel: 'Tiếng Anh',
      topBorder: 'border-t-amber-500',
      pill: 'border-amber-200 bg-amber-50 text-amber-700',
      dot: '#f59e0b',
      groupId: 'CORE',
      order: 3,
    },
  },
  {
    match: ['vật lý', 'vật lí', 'vat ly', 'vatly'],
    theme: {
      shortLabel: 'Vật lí',
      topBorder: 'border-t-violet-500',
      pill: 'border-violet-200 bg-violet-50 text-violet-700',
      dot: '#8b5cf6',
      groupId: 'NATURAL',
      order: 4,
    },
  },
  {
    match: ['hóa', 'hoa'],
    theme: {
      shortLabel: 'Hóa học',
      topBorder: 'border-t-emerald-500',
      pill: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      dot: '#10b981',
      groupId: 'NATURAL',
      order: 5,
    },
  },
  {
    match: ['sinh học', 'sinh hoc', 'sinh'],
    theme: {
      shortLabel: 'Sinh học',
      topBorder: 'border-t-green-600',
      pill: 'border-green-200 bg-green-50 text-green-700',
      dot: '#16a34a',
      groupId: 'NATURAL',
      order: 6,
    },
  },
  {
    match: ['lịch sử', 'lich su', 'lichsu'],
    theme: {
      shortLabel: 'Lịch sử',
      topBorder: 'border-t-orange-500',
      pill: 'border-orange-200 bg-orange-50 text-orange-700',
      dot: '#f97316',
      groupId: 'SOCIAL',
      order: 7,
    },
  },
  {
    match: ['địa lí', 'địa lý', 'dia li', 'diali'],
    theme: {
      shortLabel: 'Địa lí',
      topBorder: 'border-t-sky-500',
      pill: 'border-sky-200 bg-sky-50 text-sky-700',
      dot: '#0ea5e9',
      groupId: 'SOCIAL',
      order: 8,
    },
  },
  {
    match: ['gdkt', 'pháp luật', 'phap luat', 'gdktpl'],
    theme: {
      shortLabel: 'GDKT & Pháp luật',
      topBorder: 'border-t-pink-500',
      pill: 'border-pink-200 bg-pink-50 text-pink-700',
      dot: '#ec4899',
      groupId: 'SOCIAL',
      order: 9,
    },
  },
];

export function getSubjectTheme(topic: string): SubjectTheme {
  const lower = (topic ?? '').toLowerCase().trim();
  for (const entry of SUBJECT_THEMES) {
    if (entry.match.some((kw) => lower === kw || lower.includes(kw))) {
      return entry.theme;
    }
  }
  return {
    shortLabel: topic || 'Chung',
    topBorder: 'border-t-brand-500',
    pill: 'border-slate-200 bg-slate-100 text-slate-700',
    dot: '#6366f1',
    groupId: 'OTHER',
    order: 99,
  };
}
