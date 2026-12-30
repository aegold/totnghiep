import { ArrowLeft, BookOpen, ChevronRight, FileText, Loader2, Video } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link, useParams } from 'react-router-dom';

import { ChatSidebar } from '@/features/course-learning/ai-tutor/ChatSidebar';
import { ContentViewer } from '@/features/course-learning/components/ContentViewer';
import { WorkspaceLayout } from '@/features/course-learning/WorkspaceLayout';
import { useSSEChat } from '@/hooks/useSSEChat';
import type {
  CourseMaterial,
  CourseOutline,
  MaterialProgress,
  MaterialSelection,
  MaterialType,
  TutorSuggestion,
} from '@/features/course-learning/types';
import { http } from '@/lib/apiClient';
import { getSubjectLabel } from '@/lib/i18n/labels';
import { ROUTES } from '@/lib/routes';
import { cn } from '@/lib/utils';

interface BackendCourseOutline {
  courseId: number;
  code: string;
  title: string;
  term: string;
  published: boolean;
  chapters: Array<{
    chapterId: number;
    title: string;
    orderIndex: number;
    lessons: Array<{
      lessonId: number;
      title: string;
      orderIndex: number;
      materials: Array<{
        materialId: number;
        title: string;
        materialType: MaterialType;
        videoUrl?: string | null;
        documentUrl?: string | null;
        durationSeconds?: number | null;
        totalSlides?: number | null;
        textContent?: string | null;
      }>;
    }>;
  }>;
}

/** Icon per material type in the outline rail. */
const TYPE_ICON = {
  VIDEO: Video,
  PDF: FileText,
  DOCUMENT: BookOpen,
  SLIDES: FileText,
} as const;

const TUTOR_SUGGESTIONS: readonly TutorSuggestion[] = [
  {
    id: 'summary',
    label: 'Tóm tắt trọng tâm',
    prompt: 'Tóm tắt các ý chính và công thức trọng tâm trong bài học này.',
  },
  {
    id: 'example',
    label: 'Bài tập ví dụ',
    prompt: 'Cho tôi một câu hỏi trắc nghiệm ôn tập kèm giải thích từng bước.',
  },
  {
    id: 'explain',
    label: 'Giải thích dễ hiểu',
    prompt: 'Giải thích nội dung bài học này bằng ví dụ dễ hiểu hơn.',
  },
];

/**
 * The interactive learning workspace.
 *
 * Ties together the outline rail, the `ContentViewer`, and the streaming
 * `ChatSidebar`, all split by the resizable `WorkspaceLayout`.
 */
export function CourseWorkspacePage(): ReactElement {
  const params = useParams<{ courseId: string }>();
  const parsedId: number = Number.parseInt(params['courseId'] ?? '1', 10);
  const targetCourseId: number = Number.isInteger(parsedId) ? parsedId : 1;

  const [course, setCourse] = useState<CourseOutline | null>(null);
  const [lessonByMaterial, setLessonByMaterial] = useState<Record<number, number>>({});
  const [activeMaterialId, setActiveMaterialId] = useState<number>(0);
  const [progressMap, setProgressMap] = useState<Record<number, MaterialProgress>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    void http
      .get<BackendCourseOutline>(`/student/courses/${targetCourseId}/outline`)
      .then((dto) => {
        if (!active) return;
        const lessonMap: Record<number, number> = {};
        const modules = dto.chapters.map((ch) => {
          const materials: CourseMaterial[] = ch.lessons.flatMap((lesson) =>
            lesson.materials.map((m) => {
              lessonMap[m.materialId] = lesson.lessonId;
              return {
                materialId: m.materialId,
                moduleId: ch.chapterId,
                title: m.title || lesson.title,
                materialType: m.materialType,
                videoUrl: m.videoUrl ?? null,
                documentUrl: m.documentUrl ?? null,
                durationSeconds: m.durationSeconds ?? null,
                totalSlides: m.totalSlides ?? null,
                textContent: m.textContent ?? null,
              };
            }),
          );
          return {
            moduleId: ch.chapterId,
            title: ch.title,
            description: '',
            orderIndex: ch.orderIndex,
            materials,
          };
        });
        const firstMat = modules.flatMap((m) => m.materials)[0];
        setLessonByMaterial(lessonMap);
        setCourse({
          courseId: dto.courseId,
          code: dto.code || `COURSE-${dto.courseId}`,
          title: dto.title,
          term: dto.term || 'Ôn thi THPT Quốc gia',
          modules,
        });
        if (firstMat) {
          setActiveMaterialId(firstMat.materialId);
        }
        setProgressMap({});
      })
      .catch((cause: unknown) => {
        if (active) {
          setLoadError(
            cause instanceof Error ? cause.message : 'Không tải được nội dung khóa học.',
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [targetCourseId]);

  const chat = useSSEChat({
    courseId: course?.courseId ?? targetCourseId,
    subjectCode: course?.code ?? null,
  });

  const activeMaterial: CourseMaterial | undefined = useMemo(
    () =>
      (course?.modules ?? [])
        .flatMap((module) => module.materials)
        .find((material) => material.materialId === activeMaterialId),
    [course, activeMaterialId],
  );

  /** Persists progress locally and to the backend atomic upsert endpoint. */
  const handleProgress = useCallback(
    (update: { lastWatchedSeconds: number; percentComplete: number }): void => {
      setProgressMap((current) => ({
        ...current,
        [activeMaterialId]: {
          materialId: activeMaterialId,
          lastWatchedSeconds: update.lastWatchedSeconds,
          percentComplete: update.percentComplete,
          lastViewedAt: new Date().toISOString(),
        },
      }));
      const lessonId = lessonByMaterial[activeMaterialId];
      if (lessonId !== undefined) {
        void http
          .put(`/student/lessons/${lessonId}/progress`, {
            lastWatchedSeconds: Math.max(0, Math.round(update.lastWatchedSeconds)),
            completed: update.percentComplete >= 0.99,
          })
          .catch(() => undefined);
      }
    },
    [activeMaterialId, lessonByMaterial],
  );

  /** A selection in the material immediately seeds a grounded tutor prompt. */
  const handleAskAi = useCallback(
    (selection: MaterialSelection): void => {
      chat.setSelection(selection);
      void chat.send('Hãy giải thích phần văn bản đã đánh dấu này.', selection);
    },
    [chat],
  );

  const outline = course ? (
    <nav className="w-full space-y-4 overflow-y-auto p-4" aria-label="Danh sách nội dung môn học">
      <div>
        <Link
          to={ROUTES.student.courses}
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-brand-700"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Danh sách khóa học
        </Link>
        <p className="text-[0.7rem] font-semibold uppercase tracking-wide text-slate-400">
          {getSubjectLabel(course.code)} · {course.term}
        </p>
        <h1 className="mt-0.5 text-sm font-semibold text-slate-900">{course.title}</h1>
      </div>

      {course.modules.map((module) => (
        <div key={module.moduleId}>
          <p className="mb-1.5 text-xs font-semibold text-slate-500">{module.title}</p>

          <ul className="space-y-1">
            {module.materials.map((material: CourseMaterial) => {
              const Icon = TYPE_ICON[material.materialType];
              const isActive: boolean = material.materialId === activeMaterialId;
              const percent: number = progressMap[material.materialId]?.percentComplete ?? 0;

              return (
                <li key={material.materialId}>
                  <button
                    type="button"
                    onClick={() => setActiveMaterialId(material.materialId)}
                    aria-current={isActive ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-[--radius-field] px-2 py-1.5 text-left text-xs transition-colors',
                      isActive
                        ? 'bg-brand-50 font-medium text-brand-700'
                        : 'text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{material.title}</span>
                    {percent >= 1 ? (
                      <span className="text-[0.65rem] font-semibold text-emerald-600">xong</span>
                    ) : percent > 0 ? (
                      <span className="text-[0.65rem] tabular-nums text-slate-400">
                        {Math.round(percent * 100)}%
                      </span>
                    ) : null}
                    {isActive && <ChevronRight className="size-3 shrink-0" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  ) : null;

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="size-5 animate-spin text-brand-600" aria-hidden="true" />
        Đang tải nội dung môn học…
      </div>
    );
  }

  if (loadError !== null || course === null) {
    return (
      <div className="flex h-screen items-center justify-center p-6 text-center text-sm text-rose-700">
        {loadError ?? 'Không tìm thấy khóa học này.'}
      </div>
    );
  }

  if (activeMaterial === undefined) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-slate-500">
        Môn học này chưa có tài liệu bài giảng nào.
      </div>
    );
  }

  return (
    <WorkspaceLayout
      content={
        <div className="flex h-full min-w-0">
          {/* Outline rail (desktop) */}
          <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
            {outline}
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <ContentViewer
              material={activeMaterial}
              progress={progressMap[activeMaterial.materialId] ?? null}
              onProgress={handleProgress}
              onAskAi={handleAskAi}
            />

            {/* Outline collapses below the material on smaller screens. */}
            <details className="shrink-0 border-t border-slate-200 bg-white lg:hidden">
              <summary className="cursor-pointer px-4 py-2 text-xs font-medium text-slate-600">
                Danh sách nội dung
              </summary>
              {outline}
            </details>
          </div>
        </div>
      }
      sidebar={
        <ChatSidebar
          messages={chat.messages}
          streamingContent={chat.streamingContent}
          citations={chat.citations}
          isStreaming={chat.isStreaming}
          error={chat.error}
          selectionContext={chat.activeSelection}
          suggestions={TUTOR_SUGGESTIONS}
          onSend={(prompt: string) => void chat.send(prompt)}
          onStop={chat.abort}
          onClear={chat.clear}
          onDismissSelection={() => chat.setSelection(null)}
        />
      }
    />
  );
}

export default CourseWorkspacePage;