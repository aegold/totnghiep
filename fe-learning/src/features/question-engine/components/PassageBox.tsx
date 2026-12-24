import { BookOpen } from 'lucide-react';
import { Fragment, type ReactElement, type ReactNode } from 'react';

export interface PassageMeta {
  groupId?: string;
  groupTitle?: string;
  instruction?: string;
  passage?: string;
}

/** Extracts optional reading-passage metadata from any question contentPayload. */
export function extractPassageMeta(payload: unknown): PassageMeta | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const passage = typeof obj['passage'] === 'string' ? obj['passage'].trim() : '';
  const instruction = typeof obj['instruction'] === 'string' ? obj['instruction'].trim() : '';
  const groupId = typeof obj['groupId'] === 'string' ? obj['groupId'].trim() : '';
  const groupTitle = typeof obj['groupTitle'] === 'string' ? obj['groupTitle'].trim() : '';
  if (!passage && !instruction) return null;
  return {
    ...(groupId ? { groupId } : {}),
    ...(groupTitle ? { groupTitle } : {}),
    ...(instruction ? { instruction } : {}),
    ...(passage ? { passage } : {}),
  };
}

/**
 * Safely renders inline `**bold**`, `*italic*`, and `<u>underline</u>` markers
 * into React nodes without using dangerouslySetInnerHTML.
 */
function renderFormattedInline(text: string): ReactNode[] {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|<u>[^<]+<\/u>)/gi;
  const parts = text.split(tokenRe);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2);
      if (/^<u>.+<\/u>$/i.test(inner)) {
        return (
          <strong key={idx} className="font-semibold text-slate-950">
            <u className="decoration-brand-600 decoration-2 underline-offset-2">
              {inner.slice(3, -4)}
            </u>
          </strong>
        );
      }
      return (
        <strong key={idx} className="font-semibold text-slate-950">
          {inner}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (/^<u>.+<\/u>$/i.test(part)) {
      return (
        <u key={idx} className="font-medium text-slate-950 decoration-brand-600 decoration-2 underline-offset-2">
          {part.slice(3, -4)}
        </u>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function PassageBox({ meta }: { meta: PassageMeta }): ReactElement {
  const paragraphs = (meta.passage ?? '')
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50/80 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700">
          <BookOpen className="size-3.5" aria-hidden="true" />
          {meta.groupTitle ?? 'Ngữ liệu / Bài đọc chung'}
        </span>
      </div>

      {meta.instruction && (
        <p className="mb-2.5 text-xs italic text-slate-600">{meta.instruction}</p>
      )}

      {paragraphs.length > 0 && (
        <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-md border border-slate-200/80 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800">
          {paragraphs.map((para, idx) => (
            <p key={idx} className="whitespace-pre-line">
              {renderFormattedInline(para)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
