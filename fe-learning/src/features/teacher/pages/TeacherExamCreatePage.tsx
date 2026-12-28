import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Database,
  Loader2,
  PenLine,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  createEmptyResponse,
  DynamicQuestionRenderer,
  RichText,
  type AnyQuestionPayload,
  type QuestionType,
} from '@/features/question-engine';
import { VisualQuestionBuilder } from '@/features/teacher/components/VisualQuestionBuilder';
import type { QuestionPayloadPair } from '@/features/teacher/schemas/questionFormSchema';
import { http } from '@/lib/apiClient';
import { getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { alerts } from '@/stores/alertStore';
import { cn } from '@/lib/utils';

interface TeacherCourseDto {
  courseId: number;
  code: string;
  title: string;
}

interface KnowledgeNodeDto {
  id: string;
  title: string;
  topic?: string;
}

interface BankQuestionSummaryDto {
  questionId: number;
  nodeId: number;
  nodeName: string | null;
  subjectCode: string | null;
  difficultyId: number;
  questionType: QuestionType;
  prompt: string;
}

interface BankQuestionDetailDto {
  questionId: number;
  nodeId: number;
  difficultyId: number;
  questionType: QuestionType;
  contentPayload: AnyQuestionPayload;
  solutionPayload: Record<string, unknown>;
}

interface ManualQuestionItem {
  localId: string;
  nodeId: number;
  difficultyId: number;
  questionType: QuestionType;
  points: number;
  contentPayload: AnyQuestionPayload;
  solutionPayload: Record<string, unknown>;
}

const DIFFICULTY_LABEL: Readonly<Record<number, string>> = {
  1: 'Dễ',
  2: 'Trung bình',
  3: 'Khó',
};

function inferQuestionType(payload: AnyQuestionPayload): QuestionType {
  if ('options' in payload) return 'MULTIPLE_CHOICE' as QuestionType;
  if ('blanks' in payload) return 'FILL_IN_BLANK' as QuestionType;
  if ('leftItems' in payload) return 'MATCHING' as QuestionType;
  return 'ORDERING' as QuestionType;
}

export function TeacherExamCreatePage(): ReactElement {
  const navigate = useNavigate();

  const [courses, setCourses] = useState<TeacherCourseDto[]>([]);
  const [nodes, setNodes] = useState<KnowledgeNodeDto[]>([]);
  const [bankQuestions, setBankQuestions] = useState<BankQuestionSummaryDto[]>([]);

  const [courseId, setCourseId] = useState<number>(0);
  const [title, setTitle] = useState<string>('');
  const [durationMinutes, setDurationMinutes] = useState<number>(45);
  const [maxAttempts, setMaxAttempts] = useState<number>(3);
  const [published, setPublished] = useState<boolean>(true);

  const [activeTab, setActiveTab] = useState<'author' | 'bank'>('author');
  const [authorNodeId, setAuthorNodeId] = useState<number>(0);
  const [authorDifficultyId, setAuthorDifficultyId] = useState<number>(2);
  const [authorPoints, setAuthorPoints] = useState<number>(1);
  const [builderKey, setBuilderKey] = useState<number>(0);

  const [bankSearch, setBankSearch] = useState<string>('');
  const [addingBankId, setAddingBankId] = useState<number | null>(null);

  const [items, setItems] = useState<ManualQuestionItem[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      http.get<TeacherCourseDto[]>('/teacher/courses/mine'),
      http.get<KnowledgeNodeDto[]>('/knowledge/nodes'),
      http.get<BankQuestionSummaryDto[]>('/teacher/questions'),
    ]).then(([cRes, nRes, qRes]) => {
      if (!active) return;
      if (cRes.status === 'fulfilled' && Array.isArray(cRes.value)) {
        setCourses(cRes.value);
        if (cRes.value[0]) setCourseId(cRes.value[0].courseId);
      }
      if (nRes.status === 'fulfilled' && Array.isArray(nRes.value)) {
        setNodes(nRes.value);
        if (nRes.value[0]) setAuthorNodeId(Number(nRes.value[0].id));
      }
      if (qRes.status === 'fulfilled' && Array.isArray(qRes.value)) {
        setBankQuestions(qRes.value);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.courseId === courseId),
    [courses, courseId],
  );

  const filteredBank = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return bankQuestions.filter((row) => {
      const matchSubject =
        !selectedCourse || !row.subjectCode || row.subjectCode === selectedCourse.code;
      const matchQuery =
        !q ||
        row.prompt.toLowerCase().includes(q) ||
        (row.nodeName ?? '').toLowerCase().includes(q);
      return matchSubject && matchQuery;
    });
  }, [bankQuestions, selectedCourse, bankSearch]);

  const handleAuthorSubmit = (pair: QuestionPayloadPair): void => {
    const fallbackNodeId = authorNodeId || (nodes[0] ? Number(nodes[0].id) : 1);
    const qType = inferQuestionType(pair.content_payload);
    setItems((prev) => [
      ...prev,
      {
        localId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        nodeId: fallbackNodeId,
        difficultyId: authorDifficultyId,
        questionType: qType,
        points: authorPoints > 0 ? authorPoints : 1,
        contentPayload: pair.content_payload,
        solutionPayload: pair.solution_payload as unknown as Record<string, unknown>,
      },
    ]);
    setBuilderKey((k) => k + 1);
    alerts.success('Đã thêm câu hỏi', 'Câu hỏi đã được đưa vào danh sách đề thi.');
  };

  const handleAddFromBank = async (questionId: number): Promise<void> => {
    setAddingBankId(questionId);
    try {
      const detail = await http.get<BankQuestionDetailDto>(`/teacher/questions/${questionId}`);
      setItems((prev) => [
        ...prev,
        {
          localId: `bank-${questionId}-${Date.now()}`,
          nodeId: detail.nodeId,
          difficultyId: detail.difficultyId,
          questionType: detail.questionType,
          points: 1,
          contentPayload: detail.contentPayload,
          solutionPayload: detail.solutionPayload,
        },
      ]);
      alerts.success('Đã thêm từ ngân hàng', `Câu hỏi #${questionId} đã được thêm vào đề.`);
    } catch (cause: unknown) {
      alerts.error(
        'Không lấy được chi tiết câu hỏi',
        cause instanceof Error ? cause.message : 'Vui lòng thử lại.',
      );
    } finally {
      setAddingBankId(null);
    }
  };

  const moveItem = (idx: number, delta: -1 | 1): void => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      if (moved) copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handlePublish = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setSubmitError(null);

    if (!courseId) {
      setSubmitError('Vui lòng chọn môn học.');
      return;
    }
    if (!title.trim()) {
      setSubmitError('Vui lòng nhập tên đề thi.');
      return;
    }
    if (items.length === 0) {
      setSubmitError('Đề thi cần ít nhất 1 câu hỏi.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await http.post<{ examId: number }>('/teacher/exams', {
        courseId,
        title: title.trim(),
        durationMinutes,
        maxAttempts,
        published,
        questions: items.map((q) => ({
          nodeId: q.nodeId,
          difficultyId: q.difficultyId,
          questionType: q.questionType,
          points: q.points,
          contentPayload: q.contentPayload,
          solutionPayload: q.solutionPayload,
        })),
      });
      alerts.success('Tạo đề thi thành công', `Đã tạo "${title.trim()}" với ${items.length} câu hỏi.`);
      if (created?.examId) {
        void navigate(ROUTES.teacher.examDetail(created.examId));
      } else {
        void navigate(ROUTES.teacher.exams);
      }
    } catch (cause: unknown) {
      setSubmitError(cause instanceof Error ? cause.message : 'Không thể tạo đề thi.');
    } finally {
      setSubmitting(false);
    }
  };

  const totalPoints = items.reduce((sum, item) => sum + item.points, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm">
            <Link to={ROUTES.teacher.exams}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              Quay lại
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Tạo đề thi thủ công</h1>
            <p className="text-xs text-slate-500">
              Thiết lập thông tin đề thi, tự soạn câu hỏi hoặc chọn từ ngân hàng câu hỏi.
            </p>
          </div>
        </div>
      </div>

      {/* Exam Metadata */}
      <form onSubmit={handlePublish} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Thông tin chung của đề thi</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700" htmlFor="manual-course">
                Môn học / Khóa học
              </label>
              <select
                id="manual-course"
                value={courseId}
                onChange={(e) => setCourseId(Number(e.target.value))}
                className="h-9 w-full rounded-[--radius-field] border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              >
                {courses.map((c) => (
                  <option key={c.courseId} value={c.courseId}>
                    {getSubjectLabel(c.code)} — {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
              <label className="text-xs font-medium text-slate-700" htmlFor="manual-title">
                Tên đề thi
              </label>
              <Input
                id="manual-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Kiểm tra 45 phút Chương 1"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700" htmlFor="manual-duration">
                Thời gian (phút)
              </label>
              <Input
                id="manual-duration"
                type="number"
                min={1}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700" htmlFor="manual-attempts">
                Số lượt làm tối đa
              </label>
              <div className="flex items-center gap-3">
                <Input
                  id="manual-attempts"
                  type="number"
                  min={1}
                  max={20}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Number(e.target.value))}
                />
                <label className="inline-flex shrink-0 items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={published}
                    onChange={(e) => setPublished(e.target.checked)}
                    className="size-4 rounded border-slate-300 text-brand-600"
                  />
                  Xuất bản ngay
                </label>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Add Questions Section */}
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">2. Thêm câu hỏi vào đề ({items.length}/50)</CardTitle>
            <div className="inline-flex rounded-[--radius-field] border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('author')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors',
                  activeTab === 'author'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <PenLine className="size-3.5" aria-hidden="true" />
                Soạn câu hỏi mới
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('bank')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors',
                  activeTab === 'bank'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <Database className="size-3.5" aria-hidden="true" />
                Chọn từ Ngân hàng ({filteredBank.length})
              </button>
            </div>
          </CardHeader>

          <CardContent>
            {activeTab === 'author' ? (
              <div className="space-y-4">
                <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-700" htmlFor="author-node">
                      Chủ đề kiến thức
                    </label>
                    <select
                      id="author-node"
                      value={authorNodeId}
                      onChange={(e) => setAuthorNodeId(Number(e.target.value))}
                      className="h-9 w-full rounded-[--radius-field] border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                    >
                      {nodes.map((n) => (
                        <option key={n.id} value={Number(n.id)}>
                          {n.topic ? `${n.topic} — ` : ''}
                          {n.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-700" htmlFor="author-diff">
                      Mức độ khó
                    </label>
                    <select
                      id="author-diff"
                      value={authorDifficultyId}
                      onChange={(e) => setAuthorDifficultyId(Number(e.target.value))}
                      className="h-9 w-full rounded-[--radius-field] border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                    >
                      <option value={1}>Dễ</option>
                      <option value={2}>Trung bình</option>
                      <option value={3}>Khó</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-700" htmlFor="author-pts">
                      Điểm câu hỏi
                    </label>
                    <Input
                      id="author-pts"
                      type="number"
                      min={0.25}
                      step={0.25}
                      value={authorPoints}
                      onChange={(e) => setAuthorPoints(Number(e.target.value))}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <VisualQuestionBuilder key={builderKey} onSubmit={handleAuthorSubmit} />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative max-w-sm">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <Input
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder="Tìm câu hỏi trong ngân hàng…"
                    className="pl-9"
                  />
                </div>

                {filteredBank.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-500">
                    Không có câu hỏi nào phù hợp trong ngân hàng cho môn học này.
                  </p>
                ) : (
                  <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                    {filteredBank.map((row) => (
                      <div
                        key={row.questionId}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-slate-50"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="neutral">
                              {QUESTION_TYPE_LABEL[row.questionType] ?? row.questionType}
                            </Badge>
                            <Badge variant="neutral">
                              {DIFFICULTY_LABEL[row.difficultyId] ?? 'Trung bình'}
                            </Badge>
                            {row.nodeName && (
                              <span className="text-xs text-slate-500">{row.nodeName}</span>
                            )}
                          </div>
                          <RichText
                            content={row.prompt}
                            className="line-clamp-2 text-sm text-slate-800"
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={addingBankId === row.questionId || items.length >= 50}
                          onClick={() => void handleAddFromBank(row.questionId)}
                        >
                          {addingBankId === row.questionId ? (
                            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Plus className="size-3.5" aria-hidden="true" />
                          )}
                          Thêm
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Selected Questions Review */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">
              3. Danh sách câu hỏi trong đề ({items.length} câu · Tổng {totalPoints} điểm)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {items.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Chưa có câu hỏi nào. Hãy soạn câu hỏi mới hoặc thêm từ ngân hàng ở bước 2.
              </p>
            ) : (
              <div className="space-y-3">
                {items.map((item, idx) => (
                  <div
                    key={item.localId}
                    className="rounded-lg border border-slate-200 bg-slate-50/40 p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-700">Câu {idx + 1}</span>
                        <Badge variant="neutral">
                          {QUESTION_TYPE_LABEL[item.questionType] ?? item.questionType}
                        </Badge>
                        <Badge variant="neutral">
                          {DIFFICULTY_LABEL[item.difficultyId] ?? 'Trung bình'}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <label className="inline-flex items-center gap-1 text-xs text-slate-600">
                          Điểm:
                          <input
                            type="number"
                            min={0.25}
                            step={0.25}
                            value={item.points}
                            onChange={(e) => {
                              const pts = Number(e.target.value) || 1;
                              setItems((prev) =>
                                prev.map((it) =>
                                  it.localId === item.localId ? { ...it, points: pts } : it,
                                ),
                              );
                            }}
                            className="h-7 w-16 rounded border border-slate-300 bg-white px-2 text-xs"
                          />
                        </label>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={idx === 0}
                          onClick={() => moveItem(idx, -1)}
                          aria-label="Lên"
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={idx === items.length - 1}
                          onClick={() => moveItem(idx, 1)}
                          aria-label="Xuống"
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() =>
                            setItems((prev) => prev.filter((it) => it.localId !== item.localId))
                          }
                          aria-label="Xóa câu hỏi"
                        >
                          <Trash2 className="size-3.5 text-rose-500" />
                        </Button>
                      </div>
                    </div>

                    <DynamicQuestionRenderer
                      questionType={item.questionType}
                      payload={item.contentPayload}
                      value={createEmptyResponse(item.questionType, item.contentPayload)}
                      onChange={() => undefined}
                      disabled
                    />
                  </div>
                ))}
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800"
              >
                {submitError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button asChild type="button" variant="secondary">
                <Link to={ROUTES.teacher.exams}>Hủy</Link>
              </Button>
              <Button type="submit" disabled={submitting || items.length === 0}>
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Đang tạo đề thi…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    Tạo và xuất bản đề thi
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}

export default TeacherExamCreatePage;
