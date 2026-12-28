import { memo, useMemo, useState, type ReactElement } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import 'katex/dist/katex.min.css';

import { markdownComponents } from '@/components/markdown/markdownComponents';
import { cn } from '@/lib/utils';

export interface RichTextProps {
  /** Markdown + `$...$` / `$$...$$` LaTeX source. */
  content: string;
  className?: string;
}

/**
 * Normalizes line breaks and converts safe `<u>...</u>` tags into `[...](#u)`
 * markdown links so underline, italic `*...*`, bold `**...**`, and KaTeX
 * all render safely with `skipHtml` enabled.
 */
function preprocessRichText(src: string): string {
  const normalized = src.replace(/\r\n/g, '\n');
  const parts = normalized.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      const withUnderline = part
        .replace(/<u>([\s\S]*?)<\/u>/gi, '[$1](#u)')
        .replace(/\*\*[ \t]+([^*\n]+?)\*\*/g, ' **$1**')
        .replace(/\*\*([^*\n]+?)[ \t]+\*\*/g, '**$1** ');
      const lines = withUnderline.split('\n');
      const out: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const cur = lines[i] ?? '';
        const prev = i > 0 ? (lines[i - 1] ?? '') : '';
        const next = i < lines.length - 1 ? (lines[i + 1] ?? '') : '';
        const curTrim = cur.trim();
        const prevTrim = prev.trim();
        const nextTrim = next.trim();
        const isTableLine = curTrim.startsWith('|') && curTrim.includes('|', 1);
        const prevIsTable = prevTrim.startsWith('|') && prevTrim.includes('|', 1);
        const nextIsTable = nextTrim.startsWith('|') && nextTrim.includes('|', 1);
        const isImgLine = /^!\[[^\]]*\]\([^)]+\)$/.test(curTrim);

        // Ensure blank line before table/image block so remark-gfm parses cleanly
        if ((isTableLine && !prevIsTable && prevTrim !== '') || (isImgLine && prevTrim !== '')) {
          out.push('');
        }

        if (isTableLine || isImgLine || curTrim === '' || nextTrim === '' || nextIsTable) {
          out.push(cur);
        } else {
          out.push(`${cur}  `);
        }

        // Ensure blank line after table/image block so following prose is not swallowed into the table
        if ((isTableLine && !nextIsTable && nextTrim !== '') || (isImgLine && nextTrim !== '')) {
          out.push('');
        }
      }
      return out.join('\n');
    })
    .join('');
}

const richTextComponents: Components = {
  ...markdownComponents,
  p: ({ className, children, ...props }) => (
    <p className={cn('whitespace-pre-line leading-relaxed', className)} {...props}>
      {children}
    </p>
  ),
  a: ({ href, className, children, ...props }) => {
    if (href === '#u') {
      return (
        <u className="font-medium text-slate-950 decoration-brand-600 decoration-2 underline-offset-2">
          {children}
        </u>
      );
    }
    return (
      <a
        href={href}
        className={cn('text-brand-600 underline underline-offset-2', className)}
        rel="noopener noreferrer nofollow"
        {...props}
      >
        {children}
      </a>
    );
  },
};

export const RichText = memo(function RichText({
  content,
  className,
}: RichTextProps): ReactElement {
  const processed = useMemo(() => preprocessRichText(content), [content]);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);

  const components = useMemo<Components>(
    () => ({
      ...richTextComponents,
      img: ({ src, alt, className: imgClassName, ...props }) => (
        <img
          src={src}
          alt={alt ?? 'Hình minh họa'}
          loading="lazy"
          onClick={() => src && setZoomSrc(src)}
          className={cn(
            'my-2 block max-h-80 w-auto max-w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain p-1 shadow-xs transition hover:border-brand-400',
            imgClassName,
          )}
          {...props}
        />
      ),
    }),
    [],
  );

  return (
    <div className={cn('text-sm leading-relaxed text-slate-700', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={components}
        /* Raw HTML is never enabled, so untrusted content cannot inject nodes. */
        skipHtml
      >
        {processed}
      </ReactMarkdown>
      {zoomSrc && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomSrc(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
        >
          <img
            src={zoomSrc}
            alt="Phóng to hình minh họa"
            className="max-h-[90vh] max-w-[92vw] rounded-xl bg-white object-contain p-2 shadow-2xl"
          />
        </div>
      )}
    </div>
  );
});
