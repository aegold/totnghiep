import { memo, useMemo, type ReactElement } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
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
      const withUnderline = part.replace(/<u>([\s\S]*?)<\/u>/gi, '[$1](#u)');
      return withUnderline.replace(/([^\n])\n(?!\n)/g, '$1  \n');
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
  return (
    <div className={cn('text-sm leading-relaxed text-slate-700', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={richTextComponents}
        /* Raw HTML is never enabled, so untrusted content cannot inject nodes. */
        skipHtml
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
});
