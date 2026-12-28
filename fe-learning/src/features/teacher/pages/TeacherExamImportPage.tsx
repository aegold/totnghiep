import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileUp,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { RichFormulaTextarea } from '@/components/ui/RichFormulaTextarea';
import {
  createEmptyResponse,
  DynamicQuestionRenderer,
  RichText,
  type AnyQuestionPayload,
  type QuestionType,
} from '@/features/question-engine';
import {
  extractPassageMeta,
  PassageBox,
} from '@/features/question-engine/components/PassageBox';
import { http } from '@/lib/apiClient';
import { getSubjectLabel, QUESTION_TYPE_LABEL } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { alerts } from '@/stores/alertStore';

const AI_BASE_URL: string =
  (import.meta.env.VITE_AI_BASE_URL as string | undefined) ?? 'http://localhost:8000/api/v1';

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

interface ParsedQuestionDraft {
  orderIndex: number;
  questionType: QuestionType;
  difficultyId: number;
  points: number;
  nodeId: number;
  contentPayload: AnyQuestionPayload;
  solutionPayload: Record<string, unknown>;
  warnings: string[];
}

interface ParseResponseBody {
  success: boolean;
  message?: string;
  data?: {
    filename: string;
    extractionMethod: string;
    pageCount: number;
    ocrPages: number[];
    warnings: string[];
    provider: string;
    hasAnswerKey?: boolean;
    answeredCount?: number;
    missingAnswerCount?: number;
    groupCount?: number;
    cleanedNoiseCount?: number;
    importId?: string;
    mediaCount?: number;
    debugFile?: string | null;
    questions: Array<{
      orderIndex: number;
      questionType: QuestionType;
      difficultyId: number;
      points: number;
      hasAnswer?: boolean;
      contentPayload: AnyQuestionPayload;
      solutionPayload: Record<string, unknown>;
      warnings: string[];
    }>;
  };
}

const EXTRACTION_LABEL: Readonly<Record<string, string>> = {
  docx: 'Word (.docx)',
  pdf_text: 'PDF (Text)',
  vl_ocr: 'Qwen-VL 8B (Vision-Language)',
  hybrid_pdf_vl_ocr: 'PDF + Qwen-VL 8B',
  vietocr: 'PaddleOCR + VietOCR',
  paddle: 'PaddleOCR',
  hybrid_pdf_ocr: 'PDF + PaddleOCR/VietOCR',
};

function extractMarkdownImages(text: string): Array<{ full: string; url: string }> {
  const matches: Array<{ full: string; url: string }> = [];
  const rx = /!\[[^\]]*\]\(([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    if (m[1]) {
      matches.push({ full: m[0], url: m[1] });
    }
  }
  return matches;
}

function stripMarkdownImage(text: string, targetFull: string): string {
  return text
    .replace(targetFull, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isDraftMissingAnswer(d: ParsedQuestionDraft): boolean {
  if (d.questionType === 'MULTIPLE_CHOICE') {
    const ids = d.solutionPayload['correctOptionIds'];
    return !Array.isArray(ids) || ids.length === 0;
  }
  if (d.questionType === 'FILL_IN_BLANK') {
    const ans = d.solutionPayload['acceptedAnswers'] as Record<string, string[]> | undefined;
    return !ans || !Object.values(ans).some((arr) => Array.isArray(arr) && arr.length > 0);
  }
  if (d.questionType === 'ORDERING') {
    const order = d.solutionPayload['correctOrder'];
    return !Array.isArray(order) || order.length === 0;
  }
  if (d.questionType === 'MATCHING') {
    const pairs = d.solutionPayload['correctPairs'] as Record<string, string> | undefined;
    return !pairs || Object.keys(pairs).length === 0;
  }
  return false;
}

export function TeacherExamImportPage(): ReactElement {
  const navigate = useNavigate();

  const [courses, setCourses] = useState<TeacherCourseDto[]>([]);
  const [nodes, setNodes] = useState<KnowledgeNodeDto[]>([]);
  const [courseId, setCourseId] = useState<number>(0);
  const [defaultNodeId, setDefaultNodeId] = useState<number>(0);

  const [title, setTitle] = useState<string>('');
  const [durationMinutes, setDurationMinutes] = useState<number>(45);
  const [maxAttempts, setMaxAttempts] = useState<number>(3);
  const [ocrMode, setOcrMode] = useState<'auto' | 'vl_ocr' | 'force_ocr' | 'text_only'>('auto');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [parsing, setParsing] = useState<boolean>(false);
  const [parseProgress, setParseProgress] = useState<{
    percent: number;
    stage: string;
    message: string;
  } | null>(null);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [importId, setImportId] = useState<string>('');
  const [parseMeta, setParseMeta] = useState<{
    method: string;
    pageCount: number;
    ocrPages: number[];
    provider: string;
    hasAnswerKey: boolean;
    groupCount: number;
    cleanedNoiseCount: number;
    debugFile: string | null;
    warnings: string[];
  } | null>(null);
  const [drafts, setDrafts] = useState<ParsedQuestionDraft[]>([]);
  const [showOnlyWarned, setShowOnlyWarned] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      http.get<TeacherCourseDto[]>('/teacher/courses/mine'),
      http.get<KnowledgeNodeDto[]>('/knowledge/nodes'),
    ]).then(([cRes, nRes]) => {
      if (!active) return;
      if (cRes.status === 'fulfilled' && Array.isArray(cRes.value)) {
        setCourses(cRes.value);
        if (cRes.value[0]) setCourseId(cRes.value[0].courseId);
      }
      if (nRes.status === 'fulfilled' && Array.isArray(nRes.value)) {
        setNodes(nRes.value);
        if (nRes.value[0]) setDefaultNodeId(Number(nRes.value[0].id));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.courseId === courseId) ?? courses[0],
    [courses, courseId],
  );

  const filteredNodes = useMemo(() => {
    if (!selectedCourse) return nodes;
    const subjectLabel = getSubjectLabel(selectedCourse.code).toLowerCase();
    const matching = nodes.filter(
      (n) => !n.topic || n.topic.toLowerCase().includes(subjectLabel) || subjectLabel.includes(n.topic.toLowerCase()),
    );
    return matching.length > 0 ? matching : nodes;
  }, [nodes, selectedCourse]);

  useEffect(() => {
    if (filteredNodes[0] && !filteredNodes.some((n) => Number(n.id) === defaultNodeId)) {
      setDefaultNodeId(Number(filteredNodes[0].id));
    }
  }, [filteredNodes, defaultNodeId]);

  const handleParse = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedFile) {
      alerts.warning('Chưa chọn tệp', 'Vui lòng chọn tệp Word (.docx), PDF hoặc ảnh đề thi.');
      return;
    }

    setParsing(true);
    setParseMeta(null);
    setParseProgress({ percent: 3, stage: 'extract', message: 'Đang tải tệp lên máy chủ AI…' });
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('subjectCode', selectedCourse?.code ?? 'TOAN');
      formData.append('ocrMode', ocrMode);

      const resp = await fetch(`${AI_BASE_URL}/ai/exams/parse-file-stream`, {
        method: 'POST',
        body: formData,
      });

      if (!resp.ok) {
        const errText = await resp.text();
        let errMsg = `Không biên dịch được tệp (HTTP ${resp.status}).`;
        try {
          const parsedErr = JSON.parse(errText) as { message?: string };
          if (parsedErr.message) errMsg = parsedErr.message;
        } catch {
          if (errText) errMsg = `${errMsg} ${errText.slice(0, 140)}`;
        }
        throw new Error(errMsg);
      }

      if (!resp.body) {
        throw new Error('Trình duyệt không hỗ trợ đọc luồng tiến trình.');
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let body: ParseResponseBody | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          let eventName = 'message';
          let dataLine = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLine += line.slice(5).trim();
            }
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine) as Record<string, unknown>;
          if (eventName === 'progress') {
            setParseProgress({
              percent: Number(payload['percent'] ?? 0),
              stage: String(payload['stage'] ?? 'extract'),
              message: String(payload['message'] ?? 'Đang xử lý…'),
            });
          } else if (eventName === 'error') {
            throw new Error(String(payload['message'] ?? 'Lỗi biên dịch đề thi.'));
          } else if (eventName === 'result') {
            body = payload as unknown as ParseResponseBody;
          }
        }
      }

      if (!body || !body.success || !body.data) {
        throw new Error(body?.message || 'Không nhận được kết quả biên dịch từ AI.');
      }
      setParseProgress({ percent: 100, stage: 'done', message: 'Hoàn tất biên dịch đề thi!' });

      const data = body.data;
      setImportId(data.importId ?? '');
      setParseMeta({
        method: data.extractionMethod,
        pageCount: data.pageCount,
        ocrPages: data.ocrPages,
        provider: data.provider,
        hasAnswerKey: Boolean(data.hasAnswerKey),
        groupCount: data.groupCount ?? 0,
        cleanedNoiseCount: data.cleanedNoiseCount ?? 0,
        debugFile: data.debugFile ?? null,
        warnings: data.warnings ?? [],
      });

      const fallbackNode = Number(filteredNodes[0]?.id ?? defaultNodeId) || 0;
      setDrafts(
        data.questions.map((q) => ({
          ...q,
          nodeId: fallbackNode,
        })),
      );
      if (!title.trim()) {
        const cleanName = selectedFile.name.replace(/\.[^.]+$/, '');
        setTitle(`Đề ôn tập ${getSubjectLabel(selectedCourse?.code)} — ${cleanName}`);
      }
      alerts.success(
        'Biên dịch đề thành công',
        `AI đã tách được ${data.questions.length} câu hỏi. Vui lòng rà soát trước khi xuất bản.`,
      );
    } catch (cause: unknown) {
      alerts.error(
        'Lỗi biên dịch đề thi',
        cause instanceof Error ? cause.message : 'Không thể xử lý tệp này.',
      );
    } finally {
      setParsing(false);
      setParseProgress(null);
    }
  };

  const missingAnswerCount = useMemo(
    () => drafts.filter((d) => isDraftMissingAnswer(d)).length,
    [drafts],
  );
  const hasInvalidQuestion = missingAnswerCount > 0;

  const updateDraft = (index: number, updater: (prev: ParsedQuestionDraft) => ParsedQuestionDraft) => {
    setDrafts((curr) => curr.map((item, idx) => (idx === index ? updater(item) : item)));
  };

  const handleUploadQuestionImage = async (realIdx: number, file: File): Promise<void> => {
    const fd = new FormData();
    fd.append('file', file);
    if (importId) fd.append('importId', importId);
    try {
      const resp = await fetch(`${AI_BASE_URL}/ai/exams/media/upload`, { method: 'POST', body: fd });
      const body = (await resp.json()) as {
        success?: boolean;
        message?: string;
        data?: { importId?: string; url?: string };
      };
      if (!resp.ok || !body.success || !body.data?.url) {
        throw new Error(body.message || 'Không tải lên được ảnh.');
      }
      if (!importId && body.data.importId) setImportId(body.data.importId);
      const imageUrl = body.data.url;
      updateDraft(realIdx, (p) => {
        const curPrompt = String((p.contentPayload as { prompt?: string }).prompt ?? '').trim();
        return {
          ...p,
          contentPayload: {
            ...p.contentPayload,
            prompt: `${curPrompt}\n\n![Hình minh họa](${imageUrl})`.trim(),
          } as AnyQuestionPayload,
        };
      });
    } catch (cause: unknown) {
      alerts.error(
        'Lỗi tải ảnh minh họa',
        cause instanceof Error ? cause.message : 'Không thể tải ảnh lên.',
      );
    }
  };

  const handleMoveImageToQuestion = (
    fromIdx: number,
    toIdx: number,
    imgMarkdown: string,
  ): void => {
    if (fromIdx === toIdx) return;
    setDrafts((curr) =>
      curr.map((item, idx) => {
        const curPrompt = String((item.contentPayload as { prompt?: string }).prompt ?? '');
        if (idx === fromIdx) {
          return {
            ...item,
            contentPayload: {
              ...item.contentPayload,
              prompt: stripMarkdownImage(curPrompt, imgMarkdown),
            } as AnyQuestionPayload,
          };
        }
        if (idx === toIdx) {
          return {
            ...item,
            contentPayload: {
              ...item.contentPayload,
              prompt: `${curPrompt.trim()}\n\n${imgMarkdown}`.trim(),
            } as AnyQuestionPayload,
          };
        }
        return item;
      }),
    );
  };

  const handlePublish = async (): Promise<void> => {
    if (!courseId || !title.trim() || drafts.length === 0) return;
    if (hasInvalidQuestion) {
      alerts.warning(
        'Còn câu hỏi chưa có đáp án',
        'Vui lòng chọn đáp án đúng cho các câu hỏi đang được đánh dấu cảnh báo.',
      );
      return;
    }

    setPublishing(true);
    setPublishError(null);
    try {
      await http.post('/teacher/exams', {
        courseId,
        title: title.trim(),
        durationMinutes,
        maxAttempts,
        published: true,
        questions: drafts.map((d) => ({
          nodeId: d.nodeId || defaultNodeId,
          difficultyId: d.difficultyId,
          questionType: d.questionType,
          points: d.points,
          contentPayload: d.contentPayload,
          solutionPayload: d.solutionPayload,
        })),
      });
      alerts.success('Xuất bản đề thi thành công', `Đã tạo đề "${title.trim()}" với ${drafts.length} câu hỏi.`);
      navigate(ROUTES.teacher.exams);
    } catch (cause: unknown) {
      const msg = cause instanceof Error ? cause.message : 'Đã có lỗi xảy ra khi xuất bản.';
      setPublishError(msg);
      alerts.error('Không thể lưu đề thi', msg);
    } finally {
      setPublishing(false);
    }
  };

  const visibleDrafts = showOnlyWarned
    ? drafts.filter((d) => isDraftMissingAnswer(d) || d.warnings.length > 0)
    : drafts;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to={ROUTES.teacher.exams}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-brand-700"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Quay lại Đề thi &amp; Bài nộp
          </Link>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900">
            <Sparkles className="size-5 text-brand-600" aria-hidden="true" />
            Nhập đề thi từ Word / PDF bằng AI
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Tải lên tệp .docx, .pdf (tự động OCR qua PaddleOCR + VietOCR nếu là bản scan) hoặc ảnh
            để biên dịch sang đề chuẩn của hệ thống.
          </p>
        </div>
      </div>

      {/* Step 1: Upload & Configuration */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Bước 1 · Tải tệp &amp; Thiết lập đề thi</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleParse(e)} className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Khóa học phụ trách</label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(Number(e.target.value))}
                className="h-10 w-full rounded-[--radius-field] border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {courses.map((c) => (
                  <option key={c.courseId} value={c.courseId}>
                    {getSubjectLabel(c.code)} — {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Chuyên đề kiến thức mặc định</label>
              <select
                value={defaultNodeId}
                onChange={(e) => setDefaultNodeId(Number(e.target.value))}
                className="h-10 w-full rounded-[--radius-field] border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {filteredNodes.map((n) => (
                  <option key={n.id} value={Number(n.id)}>
                    {n.topic ? `${n.topic} — ${n.title}` : n.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Tên đề thi</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Đề thi thử THPT Quốc gia — Toán học (Đề 2)"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Thời gian (phút)</label>
                <Input
                  type="number"
                  min={5}
                  max={300}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Số lượt tối đa</label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Chế độ OCR</label>
                <select
                  value={ocrMode}
                  onChange={(e) =>
                    setOcrMode(e.target.value as 'auto' | 'vl_ocr' | 'force_ocr' | 'text_only')
                  }
                  className="h-10 w-full rounded-[--radius-field] border border-slate-300 bg-white px-2 text-xs text-slate-900"
                >
                  <option value="auto">Tự động (Scan → Qwen-VL / OCR)</option>
                  <option value="vl_ocr">Qwen-VL 8B (giữ đậm/gạch chân &amp; bài đọc)</option>
                  <option value="force_ocr">Luôn dùng PaddleOCR / VietOCR</option>
                  <option value="text_only">Chỉ trích xuất văn bản</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-medium text-slate-700">
                Chọn tệp đề thi (.docx, .pdf, .png, .jpg — tối đa 15MB, tối đa 20 trang / 50 câu)
              </label>
              <div className="flex flex-wrap items-center gap-3 rounded-[--radius-field] border border-dashed border-slate-300 bg-slate-50/70 p-4">
                <input
                  type="file"
                  accept=".docx,.pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="text-sm text-slate-700 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
                />
                <Button type="submit" disabled={parsing || !selectedFile} className="ml-auto">
                  {parsing ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      Đang trích xuất &amp; biên dịch…
                    </>
                  ) : (
                    <>
                      <FileUp className="size-4" aria-hidden="true" />
                      Biên dịch đề bằng AI
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>

          {parsing && parseProgress && (
            <div
              role="status"
              aria-live="polite"
              className="mt-4 space-y-2 rounded-lg border border-brand-200 bg-brand-50/60 p-4"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-medium text-brand-900">
                  <Loader2 className="size-3.5 animate-spin text-brand-600" aria-hidden="true" />
                  <span>{parseProgress.message}</span>
                </div>
                <span className="font-semibold tabular-nums text-brand-700">
                  {parseProgress.percent}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-brand-100">
                <div
                  className="h-full rounded-full bg-brand-600 transition-[width] duration-300"
                  style={{ width: `${Math.max(3, Math.min(100, parseProgress.percent))}%` }}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 2: Review & Edit */}
      {parseMeta && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[--radius-card] border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <Badge variant="neutral">
                Trích xuất: {EXTRACTION_LABEL[parseMeta.method] ?? parseMeta.method}
              </Badge>
              <Badge variant="neutral">{parseMeta.pageCount} trang</Badge>
              {parseMeta.ocrPages.length > 0 && (
                <Badge variant="neutral">OCR trang: {parseMeta.ocrPages.join(', ')}</Badge>
              )}
              <Badge variant="neutral">AI: {parseMeta.provider}</Badge>
              {parseMeta.groupCount > 0 && (
                <Badge variant="neutral">{parseMeta.groupCount} nhóm bài đọc</Badge>
              )}
              {parseMeta.cleanedNoiseCount > 0 && (
                <Badge variant="neutral">Đã lọc {parseMeta.cleanedNoiseCount} dòng watermark/footer</Badge>
              )}
              {parseMeta.debugFile && (
                <a
                  href={`${AI_BASE_URL}/ai/exams/debug/${encodeURIComponent(parseMeta.debugFile)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[0.7rem] font-medium text-brand-700 hover:bg-brand-50"
                >
                  Tải file đối chiếu (JSON)
                </a>
              )}
              <span className="font-medium text-slate-900">
                Tổng {drafts.length} câu hỏi
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowOnlyWarned((v) => !v)}
              >
                {showOnlyWarned
                  ? 'Hiện tất cả câu'
                  : missingAnswerCount > 0
                    ? `Chỉ xem câu thiếu đáp án (${missingAnswerCount})`
                    : 'Chỉ xem câu cần sửa'}
              </Button>
              <Button
                type="button"
                disabled={publishing || drafts.length === 0 || hasInvalidQuestion}
                onClick={() => void handlePublish()}
                title={
                  hasInvalidQuestion
                    ? `Còn ${missingAnswerCount} câu chưa có đáp án`
                    : 'Lưu và xuất bản đề thi'
                }
              >
                {publishing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Đang xuất bản…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    Lưu &amp; Xuất bản đề ({drafts.length} câu)
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Answer-key detection status banner */}
          {missingAnswerCount > 0 ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[--radius-card] border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>
                  {parseMeta.hasAnswerKey
                    ? `Phát hiện đáp án một phần trong tệp gốc (${drafts.length - missingAnswerCount}/${drafts.length} câu). `
                    : 'Tệp đề thi gốc không chứa bảng đáp án. '}
                  <strong>
                    Còn {missingAnswerCount} câu chưa có đáp án — Giáo viên bắt buộc gán đáp án đúng
                    cho toàn bộ câu hỏi mới có thể xuất bản đề thi.
                  </strong>
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-[--radius-card] border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>
                {parseMeta.hasAnswerKey
                  ? `Đã tự động phát hiện bảng đáp án và điền đủ ${drafts.length}/${drafts.length} câu hỏi. Bạn có thể rà soát và xuất bản đề thi ngay.`
                  : `Đã có đầy đủ đáp án cho ${drafts.length}/${drafts.length} câu hỏi. Bạn có thể rà soát và xuất bản đề thi ngay.`}
              </span>
            </div>
          )}

          {publishError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[--radius-card] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{publishError}</span>
            </div>
          )}

          {visibleDrafts.map((draft, visibleIdx) => {
            const realIdx = drafts.indexOf(draft);
            const passageMeta = extractPassageMeta(draft.contentPayload);
            const prevDraft = visibleIdx > 0 ? visibleDrafts[visibleIdx - 1] : null;
            const prevGroupId = prevDraft ? extractPassageMeta(prevDraft.contentPayload)?.groupId : undefined;
            const showGroupHeader = Boolean(
              passageMeta && (!passageMeta.groupId || passageMeta.groupId !== prevGroupId),
            );
            const missingAns = isDraftMissingAnswer(draft);
            const isMcq = draft.questionType === 'MULTIPLE_CHOICE';
            const mcqPayload = isMcq
              ? (draft.contentPayload as {
                  prompt: string;
                  options: Array<{ id: string; text: string }>;
                  allowMultiple?: boolean;
                })
              : null;
            const correctIds = isMcq
              ? ((draft.solutionPayload['correctOptionIds'] as string[]) ?? [])
              : [];

            return (
              <div key={realIdx} className="space-y-3">
                {showGroupHeader && passageMeta && <PassageBox meta={passageMeta} />}
                <Card className={missingAns ? 'border-amber-300' : undefined}>
                <CardHeader className="flex-row items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">Câu {realIdx + 1}</span>
                    <Badge variant="neutral">
                      {QUESTION_TYPE_LABEL[draft.questionType] ?? draft.questionType}
                    </Badge>
                    {passageMeta?.groupTitle && (
                      <Badge variant="neutral">{passageMeta.groupTitle}</Badge>
                    )}
                    {missingAns ? (
                      <Badge variant="warning">
                        <AlertTriangle className="mr-1 size-3" aria-hidden="true" />
                        Chưa gán đáp án
                      </Badge>
                    ) : (
                      <Badge variant="success">Đã có đáp án</Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      step="0.5"
                      min={0.25}
                      max={20}
                      value={draft.points}
                      onChange={(e) =>
                        updateDraft(realIdx, (p) => ({
                          ...p,
                          points: Number(e.target.value) || 1,
                        }))
                      }
                      className="h-8 w-20 text-xs"
                      aria-label="Điểm câu hỏi"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setDrafts((curr) => curr.filter((_, i) => i !== realIdx))}
                      aria-label="Xóa câu hỏi này"
                    >
                      <Trash2 className="size-4 text-rose-600" aria-hidden="true" />
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="grid gap-6 pt-4 lg:grid-cols-2">
                  {/* Left: quick editor */}
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-600">
                        Nội dung câu hỏi (hỗ trợ LaTeX $...$)
                      </label>
                      <RichFormulaTextarea
                        rows={3}
                        value={String((draft.contentPayload as { prompt?: string }).prompt ?? '')}
                        onChange={(nextPrompt) =>
                          updateDraft(realIdx, (p) => ({
                            ...p,
                            contentPayload: {
                              ...p.contentPayload,
                              prompt: nextPrompt,
                            } as AnyQuestionPayload,
                          }))
                        }
                      />
                    </div>

                    {(() => {
                      const promptStr = String((draft.contentPayload as { prompt?: string }).prompt ?? '');
                      const attachedImages = extractMarkdownImages(promptStr);
                      return (
                        <div className="space-y-2 rounded-[--radius-field] border border-slate-200 bg-slate-50/70 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Hình minh họa ({attachedImages.length})
                            </span>
                            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
                              <ImagePlus className="size-3.5" aria-hidden="true" />
                              Thêm ảnh
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/bmp"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) void handleUploadQuestionImage(realIdx, f);
                                  e.currentTarget.value = '';
                                }}
                              />
                            </label>
                          </div>
                          {attachedImages.length > 0 && (
                            <div className="space-y-1.5">
                              {attachedImages.map((img, imgIdx) => (
                                <div
                                  key={`${img.url}-${imgIdx}`}
                                  className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-white p-1.5"
                                >
                                  <img
                                    src={img.url}
                                    alt={`Ảnh câu ${realIdx + 1}`}
                                    className="h-12 w-16 rounded border border-slate-200 object-contain"
                                  />
                                  <select
                                    value={realIdx}
                                    onChange={(e) =>
                                      handleMoveImageToQuestion(realIdx, Number(e.target.value), img.full)
                                    }
                                    aria-label="Chuyển ảnh sang câu khác"
                                    className="h-7 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-700"
                                  >
                                    {drafts.map((_, qIdx) => (
                                      <option key={qIdx} value={qIdx}>
                                        {qIdx === realIdx ? `Ở Câu ${qIdx + 1}` : `Chuyển → Câu ${qIdx + 1}`}
                                      </option>
                                    ))}
                                  </select>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="ml-auto h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                    onClick={() =>
                                      updateDraft(realIdx, (p) => ({
                                        ...p,
                                        contentPayload: {
                                          ...p.contentPayload,
                                          prompt: stripMarkdownImage(
                                            String((p.contentPayload as { prompt?: string }).prompt ?? ''),
                                            img.full,
                                          ),
                                        } as AnyQuestionPayload,
                                      }))
                                    }
                                  >
                                    Xóa ảnh
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {isMcq && mcqPayload && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-600">
                          {mcqPayload.allowMultiple
                            ? 'Chọn các đáp án đúng (nhiều lựa chọn)'
                            : 'Chọn đáp án đúng'}
                        </label>
                        {mcqPayload.options.map((opt) => {
                          const checked = correctIds.includes(opt.id);
                          const isMulti = Boolean(mcqPayload.allowMultiple);
                          return (
                            <label
                              key={opt.id}
                              className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-sm hover:bg-slate-50"
                            >
                              <input
                                type={isMulti ? 'checkbox' : 'radio'}
                                name={isMulti ? undefined : `correct-${realIdx}`}
                                checked={checked}
                                onChange={() =>
                                  updateDraft(realIdx, (p) => {
                                    const prevIds = (p.solutionPayload['correctOptionIds'] as string[]) ?? [];
                                    const nextIds = isMulti
                                      ? checked
                                        ? prevIds.filter((id) => id !== opt.id)
                                        : [...prevIds, opt.id]
                                      : [opt.id];
                                    return {
                                      ...p,
                                      solutionPayload: {
                                        ...p.solutionPayload,
                                        correctOptionIds: nextIds,
                                      },
                                      warnings: p.warnings.filter(
                                        (w) => !w.includes('Chưa xác định được đáp án'),
                                      ),
                                    };
                                  })
                                }
                              />
                              <span className="font-semibold uppercase text-slate-500">
                                {opt.id}.
                              </span>
                              <RichText content={opt.text} className="min-w-0 flex-1 [&>p]:my-0" />
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {draft.questionType === 'FILL_IN_BLANK' && (
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">
                          Đáp án đúng (cách nhau bằng dấu phẩy nếu có nhiều biến thể)
                        </label>
                        <Input
                          value={(
                            ((draft.solutionPayload['acceptedAnswers'] as Record<
                              string,
                              string[]
                            >) ?? {})['b1'] ?? []
                          ).join(', ')}
                          onChange={(e) => {
                            const vals = e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            updateDraft(realIdx, (p) => ({
                              ...p,
                              solutionPayload: { ...p.solutionPayload, acceptedAnswers: { b1: vals } },
                              warnings:
                                vals.length > 0
                                  ? p.warnings.filter((w) => !w.includes('Chưa có đáp án'))
                                  : p.warnings,
                            }));
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Right: Live Student Preview */}
                  <div className="rounded-[--radius-field] border border-slate-200 bg-slate-50/60 p-4">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Xem trước hiển thị học sinh (KaTeX)
                    </p>
                    <DynamicQuestionRenderer
                      questionType={draft.questionType}
                      payload={draft.contentPayload}
                      value={createEmptyResponse(draft.questionType, draft.contentPayload)}
                      onChange={() => undefined}
                      hidePassage
                      disabled
                    />
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-600">
                        Giải thích đáp án (tùy chọn — tự động lấy từ lời giải nếu có)
                      </label>
                      <RichFormulaTextarea
                        rows={2}
                        value={String(draft.solutionPayload['gradingNote'] ?? '')}
                        onChange={(nextNote) =>
                          updateDraft(realIdx, (p) => ({
                            ...p,
                            solutionPayload: {
                              ...p.solutionPayload,
                              gradingNote: nextNote,
                            },
                          }))
                        }
                        placeholder="Nhập hoặc chỉnh sửa giải thích cho câu hỏi này…"
                        className="border-slate-200 bg-slate-50/50 p-2 text-xs text-slate-800"
                      />
                      {String(draft.solutionPayload['gradingNote'] ?? '').trim() && (
                        <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                          <RichText
                            content={String(draft.solutionPayload['gradingNote'])}
                            className="text-xs text-slate-700"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default TeacherExamImportPage;
