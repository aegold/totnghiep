import { FilePlus2, HelpCircle, Loader2, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { RichText, type QuestionType } from '@/features/question-engine';
import { http } from '@/lib/apiClient';
import { getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';

interface TeacherQuestionSummaryRow {
  questionId: number;
  versionId: number;
  nodeId: number;
  nodeName: string | null;
  subjectCode: string | null;
  difficultyId: number;
  questionType: string;
  prompt: string;
  createdAt: string | null;
}

const DIFFICULTY_LABEL: Readonly<Record<number, string>> = {
  1: 'Dễ',
  2: 'Trung bình',
  3: 'Khó',
};

export function TeacherQuestionsPage(): ReactElement {
  const [rows, setRows] = useState<TeacherQuestionSummaryRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');

  useEffect(() => {
    let active = true;
    void http
      .get<TeacherQuestionSummaryRow[]>('/teacher/questions')
      .then((res) => {
        if (active) setRows(Array.isArray(res) ? res : []);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được ngân hàng câu hỏi.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (r.subjectCode) set.add(r.subjectCode);
    }
    return Array.from(set);
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const matchSub = subjectFilter === 'ALL' || r.subjectCode === subjectFilter;
      const matchText =
        !q ||
        r.prompt.toLowerCase().includes(q) ||
        (r.nodeName ?? '').toLowerCase().includes(q);
      return matchSub && matchText;
    });
  }, [rows, query, subjectFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ngân hàng câu hỏi"
        description="Danh sách các câu hỏi đã soạn thảo hoặc biên dịch từ AI."
        icon={HelpCircle}
        actions={
          <Button asChild>
            <Link to={ROUTES.teacher.questionBuilder}>
              <FilePlus2 className="size-4" aria-hidden="true" />
              Soạn câu hỏi mới
            </Link>
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm nội dung câu hỏi hoặc chuyên đề…"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={subjectFilter === 'ALL' ? 'default' : 'secondary'}
            onClick={() => setSubjectFilter('ALL')}
          >
            Tất cả ({rows.length})
          </Button>
          {subjects.map((code) => (
            <Button
              key={code}
              type="button"
              size="sm"
              variant={subjectFilter === code ? 'default' : 'secondary'}
              onClick={() => setSubjectFilter(code)}
            >
              {getSubjectLabel(code)}
            </Button>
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
          Đang tải ngân hàng câu hỏi…
        </div>
      ) : filtered.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Không có câu hỏi nào phù hợp với bộ lọc.
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((q) => (
            <Card key={q.questionId}>
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500">#{q.questionId}</span>
                    <Badge variant="neutral">{getSubjectLabel(q.subjectCode ?? undefined)}</Badge>
                    <Badge variant="neutral">
                      {QUESTION_TYPE_LABEL[q.questionType as QuestionType] ?? q.questionType}
                    </Badge>
                    {q.nodeName && <Badge variant="neutral">{q.nodeName}</Badge>}
                  </div>
                  <Badge variant="neutral">
                    {DIFFICULTY_LABEL[q.difficultyId] ?? `Mức ${q.difficultyId}`}
                  </Badge>
                </div>
                <RichText
                  content={q.prompt || '(Không có nội dung văn bản)'}
                  className="line-clamp-3 text-sm text-slate-900"
                />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default TeacherQuestionsPage;
