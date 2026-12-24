export interface SubjectTheme {
  shortLabel: string;
  topBorder: string;
  pill: string;
  dot: string;
}

const SUBJECT_THEMES: readonly { match: string[]; theme: SubjectTheme }[] = [
  {
    match: ['toán', 'toan'],
    theme: {
      shortLabel: 'Toán học',
      topBorder: 'border-t-blue-500',
      pill: 'border-blue-200 bg-blue-50 text-blue-700',
      dot: '#3b82f6',
    },
  },
  {
    match: ['vật lý', 'vat ly', 'vatly', 'lý'],
    theme: {
      shortLabel: 'Vật lý',
      topBorder: 'border-t-violet-500',
      pill: 'border-violet-200 bg-violet-50 text-violet-700',
      dot: '#8b5cf6',
    },
  },
  {
    match: ['hóa', 'hoa'],
    theme: {
      shortLabel: 'Hóa học',
      topBorder: 'border-t-emerald-500',
      pill: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      dot: '#10b981',
    },
  },
  {
    match: ['tiếng anh', 'tieng anh', 'anh'],
    theme: {
      shortLabel: 'Tiếng Anh',
      topBorder: 'border-t-amber-500',
      pill: 'border-amber-200 bg-amber-50 text-amber-700',
      dot: '#f59e0b',
    },
  },
];

export function getSubjectTheme(topic: string): SubjectTheme {
  const lower = topic.toLowerCase();
  for (const entry of SUBJECT_THEMES) {
    if (entry.match.some((kw) => lower.includes(kw))) {
      return entry.theme;
    }
  }
  return {
    shortLabel: topic || 'Chung',
    topBorder: 'border-t-brand-500',
    pill: 'border-slate-200 bg-slate-100 text-slate-700',
    dot: '#6366f1',
  };
}
