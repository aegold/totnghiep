import { Eraser, Loader2, MessageSquare, Send, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';

import { TutorMarkdown } from '@/components/markdown/TutorMarkdown';
import { Button } from '@/components/ui/button';
import { getSubjectTheme } from '@/features/knowledge-graph/utils/subjectTheme';
import { useSSEChat } from '@/hooks/useSSEChat';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { cn } from '@/lib/utils';

interface CourseSummaryDto {
  courseId: number;
  code: string;
  title: string;
}

const PROMPTS_BY_SUBJECT: Readonly<Record<string, readonly string[]>> = {
  TOAN: [
    'Tóm tắt quy tắc xét tính đơn điệu và cực trị hàm số bậc ba.',
    'Giải thích cách tính tích phân từng phần bằng một ví dụ ngắn.',
    'Cho tôi 1 câu trắc nghiệm nhanh về Xác suất có điều kiện kèm lời giải.',
  ],
  NGUVAN: [
    'Phân biệt điểm nhìn ngôi thứ ba toàn tri và hạn tri trong truyện hiện đại.',
    'Công thức nêu tác dụng biện pháp tu từ trong bài đọc hiểu Ngữ văn.',
    'Gợi ý dàn ý đoạn văn Nghị luận xã hội 200 chữ đạt điểm cao.',
  ],
  ANH: [
    'Tóm tắt cách rút gọn mệnh đề quan hệ (V-ing, V3/ed, to-V).',
    'Phân biệt câu điều kiện loại 2, loại 3 và đảo ngữ loại 3.',
    'Liệt kê 5 phrasal verb hay gặp nhất trong đề thi THPT.',
  ],
  VATLY: [
    'Phát biểu định luật I Nhiệt động lực học và quy ước dấu của A, Q.',
    'So sánh phương trình trạng thái khí lí tưởng và các đẳng quá trình.',
    'Cho tôi 1 bài tập ngắn về độ hụt khối và năng lượng liên kết hạt nhân.',
  ],
  HOA: [
    'Phân biệt Glucose, Fructose và Saccharose bằng phản ứng hóa học.',
    'Tóm tắt cách tính suất điện động chuẩn của pin Galvani và định luật Faraday.',
    'Nêu điều kiện để xảy ra ăn mòn điện hóa kim loại.',
  ],
  SINH: [
    'Giải thích cơ chế điều hòa biểu hiện gene của Operon lac khi có lactose.',
    'Tóm tắt điều kiện nghiệm đúng của định luật Hardy–Weinberg.',
    'Phân biệt quan hệ cộng sinh, hợp tác và hội sinh trong quần xã.',
  ],
  LICHSU: [
    'Nêu ý nghĩa lịch sử của Cách mạng tháng Tám năm 1945.',
    'Tóm tắt 3 trụ cột chính của Cộng đồng ASEAN thành lập năm 2015.',
    'Những dấu mốc quan trọng trong công cuộc Đổi mới từ năm 1986.',
  ],
  DIALI: [
    'Giải thích sự phân hóa thiên nhiên theo chiều Bắc – Nam qua dãy Bạch Mã.',
    'Phân biệt thế mạnh kinh tế giữa Đông Nam Bộ và Đồng bằng sông Cửu Long.',
    'Nêu công thức tính tốc độ tăng trưởng và mật độ dân số từ bảng số liệu.',
  ],
  GDKTPL: [
    'Phân biệt chỉ tiêu tăng trưởng kinh tế (GDP, GNI) và phát triển kinh tế (HDI).',
    'So sánh 4 loại hình bảo hiểm ở Việt Nam: BHXH, BHYT, BHTN và thương mại.',
    'Nêu các nguyên tắc cơ bản của pháp luật quốc tế theo Hiến chương LHQ.',
  ],
};

/**
 * Standalone full-screen AI Tutor workspace (separate from Course PDF viewer).
 * Students pick a THPT subject at the top and ask free-form questions backed
 * by the subject's RAG knowledge base.
 */
export function StudentAiTutorPage(): ReactElement {
  const [searchParams] = useSearchParams();
  const initialCourseParam = Number(searchParams.get('courseId') ?? '0');
  const initialPromptParam = searchParams.get('prompt') ?? '';
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<number>(initialCourseParam || 0);
  const [loadingCourses, setLoadingCourses] = useState<boolean>(true);
  const [input, setInput] = useState<string>(initialPromptParam);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void http
      .get<CourseSummaryDto[]>('/student/courses')
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : [];
        const sorted = [...list].sort(
          (a, b) => getSubjectTheme(a.code).order - getSubjectTheme(b.code).order,
        );
        setCourses(sorted);
        if (initialCourseParam && sorted.some((c) => c.courseId === initialCourseParam)) {
          setSelectedCourseId(initialCourseParam);
        } else if (sorted[0]) {
          setSelectedCourseId(sorted[0].courseId);
        }
      })
      .finally(() => {
        if (active) setLoadingCourses(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.courseId === selectedCourseId) ?? courses[0],
    [courses, selectedCourseId],
  );

  const chat = useSSEChat({
    courseId: selectedCourse?.courseId ?? 0,
    subjectCode: selectedCourse?.code ?? null,
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.messages, chat.streamingContent, chat.isStreaming]);

  const prompts =
    PROMPTS_BY_SUBJECT[selectedCourse?.code ?? ''] ?? [
      'Tóm tắt các công thức trọng tâm của môn này.',
      'Cho tôi 1 câu hỏi ôn tập kèm lời giải từng bước.',
      'Giải thích khái niệm quan trọng nhất bằng ví dụ dễ hiểu.',
    ];

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || chat.isStreaming || !selectedCourse) return;
    setInput('');
    void chat.send(trimmed);
  };

  return (
    <div className="flex h-[calc(100vh-7.5rem)] flex-col overflow-hidden rounded-[--radius-card] border border-slate-200 bg-white">
      {/* Top context bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
            <MessageSquare className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-900">Trợ giảng AI ôn thi THPT</h1>
            <p className="truncate text-xs text-slate-500">
              {selectedCourse
                ? `Ngữ cảnh tài liệu: ${getSubjectLabel(selectedCourse.code)} — ${selectedCourse.title}`
                : 'Chọn môn học để bắt đầu'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {courses.map((course) => {
            const theme = getSubjectTheme(course.code);
            const active = selectedCourse?.courseId === course.courseId;
            return (
              <button
                key={course.courseId}
                type="button"
                onClick={() => {
                  setSelectedCourseId(course.courseId);
                  chat.clear();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-[--radius-field] border px-2.5 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                )}
              >
                <span
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: active ? '#ffffff' : theme.dot }}
                  aria-hidden="true"
                />
                {getSubjectLabel(course.code)}
              </button>
            );
          })}
          {chat.messages.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={chat.clear}
              aria-label="Xóa hội thoại"
              title="Xóa hội thoại"
            >
              <Eraser className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {/* Messages area */}
      <div className="scrollbar-slim flex-1 overflow-y-auto px-5 py-6">
        {loadingCourses ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Đang tải ngữ cảnh môn học…
          </div>
        ) : chat.messages.length === 0 && !chat.streamingContent && !chat.isStreaming ? (
          <div className="mx-auto flex h-full max-w-xl flex-col justify-center gap-5">
            <div className="text-center">
              <p className="text-base font-semibold text-slate-900">
                Hỏi nhanh bất kỳ kiến thức {getSubjectLabel(selectedCourse?.code)}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Trả lời dựa trên kho tài liệu ôn thi đã lập chỉ mục, hỗ trợ công thức toán học và
                trích dẫn nguồn.
              </p>
            </div>
            <div className="space-y-2">
              {prompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void chat.send(prompt)}
                  className="w-full rounded-[--radius-field] border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-left text-sm text-slate-700 transition-colors hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-800"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-4">
            {chat.messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  'rounded-[--radius-card] px-4 py-3 text-sm',
                  msg.role === 'user'
                    ? 'ml-auto max-w-[80%] bg-brand-600 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-900',
                )}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                ) : (
                  <TutorMarkdown content={msg.content} />
                )}
              </div>
            ))}

            {chat.isStreaming && !chat.streamingContent && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2.5 rounded-[--radius-card] border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm text-brand-800"
              >
                <Loader2 className="size-4 shrink-0 animate-spin text-brand-600" aria-hidden="true" />
                <span>AI đang suy nghĩ và tìm kiếm tài liệu liên quan…</span>
              </div>
            )}

            {chat.streamingContent && (
              <div className="rounded-[--radius-card] border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900">
                <TutorMarkdown content={chat.streamingContent} isStreaming={chat.isStreaming} />
                {chat.isStreaming && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-2 flex items-center gap-1.5 text-xs font-medium text-brand-600"
                  >
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    <span>AI đang trả lời…</span>
                  </div>
                )}
              </div>
            )}

            {chat.error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800"
              >
                {chat.error}
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-slate-200 bg-white px-5 py-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Nhập câu hỏi môn ${getSubjectLabel(selectedCourse?.code)}…`}
          disabled={!selectedCourse}
          className="h-10 flex-1 rounded-[--radius-field] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none"
        />
        {chat.isStreaming ? (
          <Button type="button" variant="secondary" onClick={chat.abort}>
            <Square className="size-4" aria-hidden="true" />
            Dừng
          </Button>
        ) : (
          <Button type="submit" disabled={!input.trim() || !selectedCourse}>
            <Send className="size-4" aria-hidden="true" />
            Gửi
          </Button>
        )}
      </form>
    </div>
  );
}

export default StudentAiTutorPage;
