import { ChevronDown, ChevronUp, Sigma } from 'lucide-react';
import { lazy, Suspense, useRef, useState, type ReactElement } from 'react';

import { cn } from '@/lib/utils';

const MathLiveModal = lazy(() =>
  import('@/components/ui/MathLiveModal').then((m) => ({ default: m.MathLiveModal })),
);

type PaletteTab = 'math' | 'chem' | 'greek' | 'format';

interface SnippetItem {
  label: string;
  title: string;
  /** Template supporting `$SEL$` (selected text) and `$CUR$` (caret position). */
  template: string;
  isMath: boolean;
}

const QUICK_PINNED: readonly SnippetItem[] = [
  { label: 'a/b', title: 'Phân số', template: '\\frac{$SEL$$CUR$}{}', isMath: true },
  { label: 'x²', title: 'Số mũ', template: '$SEL$^{$CUR$}', isMath: true },
  { label: 'xₙ', title: 'Chỉ số dưới', template: '$SEL$_{$CUR$}', isMath: true },
  { label: '√x', title: 'Căn bậc 2', template: '\\sqrt{$SEL$$CUR$}', isMath: true },
  { label: '→', title: 'Mũi tên phản ứng / suy ra', template: '\\xrightarrow{$CUR$}', isMath: true },
  { label: '⇌', title: 'Phản ứng thuận nghịch', template: '\\rightleftharpoons ', isMath: true },
  { label: '±', title: 'Cộng trừ', template: '\\pm ', isMath: true },
  { label: '°', title: 'Độ', template: '^\\circ', isMath: true },
  { label: 'B', title: 'In đậm', template: '**$SEL$$CUR$**', isMath: false },
  { label: 'I', title: 'In nghiêng', template: '*$SEL$$CUR$*', isMath: false },
  { label: 'U', title: 'Gạch chân', template: '<u>$SEL$$CUR$</u>', isMath: false },
];

const PALETTE_TABS: Readonly<Record<PaletteTab, { label: string; items: readonly SnippetItem[] }>> = {
  math: {
    label: 'Toán học',
    items: [
      { label: 'Phân số', title: '\\frac{a}{b}', template: '\\frac{$SEL$$CUR$}{}', isMath: true },
      { label: 'Căn √', title: '\\sqrt{x}', template: '\\sqrt{$SEL$$CUR$}', isMath: true },
      { label: 'Căn bậc n', title: '\\sqrt[n]{x}', template: '\\sqrt[$CUR$]{$SEL$}', isMath: true },
      { label: 'Mũ xⁿ', title: 'x^{n}', template: '$SEL$^{$CUR$}', isMath: true },
      { label: 'Chỉ số xₙ', title: 'x_{n}', template: '$SEL$_{$CUR$}', isMath: true },
      { label: 'Tích phân ∫', title: '\\int_{a}^{b}', template: '\\int_{$CUR$}^{} $SEL$ dx', isMath: true },
      { label: 'Giới hạn lim', title: '\\lim_{x \\to }', template: '\\lim_{x \\to $CUR$} $SEL$', isMath: true },
      { label: 'Vectơ', title: '\\overrightarrow{AB}', template: '\\overrightarrow{$SEL$$CUR$}', isMath: true },
      { label: 'Góc', title: '\\widehat{ABC}', template: '\\widehat{$SEL$$CUR$}', isMath: true },
      { label: 'Hệ PT', title: 'Hệ phương trình 2 ẩn', template: '\\begin{cases} $CUR$ \\\\ \\end{cases}', isMath: true },
      { label: '≤', title: 'Nhỏ hơn hoặc bằng', template: '\\le ', isMath: true },
      { label: '≥', title: 'Lớn hơn hoặc bằng', template: '\\ge ', isMath: true },
      { label: '≠', title: 'Khác', template: '\\neq ', isMath: true },
      { label: '≈', title: 'Xấp xỉ', template: '\\approx ', isMath: true },
      { label: '∈', title: 'Thuộc', template: '\\in ', isMath: true },
      { label: '∉', title: 'Không thuộc', template: '\\notin ', isMath: true },
      { label: '⊂', title: 'Tập con', template: '\\subset ', isMath: true },
      { label: '∪', title: 'Hợp', template: '\\cup ', isMath: true },
      { label: '∩', title: 'Giao', template: '\\cap ', isMath: true },
      { label: '∀', title: 'Với mọi', template: '\\forall ', isMath: true },
      { label: '∃', title: 'Tồn tại', template: '\\exists ', isMath: true },
      { label: '⇒', title: 'Suy ra', template: '\\Rightarrow ', isMath: true },
      { label: '⇔', title: 'Tương đương', template: '\\Leftrightarrow ', isMath: true },
      { label: '∞', title: 'Vô cực', template: '\\infty', isMath: true },
      { label: 'ℝ', title: 'Tập số thực', template: '\\mathbb{R}', isMath: true },
      { label: 'ℕ', title: 'Tập số tự nhiên', template: '\\mathbb{N}', isMath: true },
      { label: 'ℤ', title: 'Tập số nguyên', template: '\\mathbb{Z}', isMath: true },
    ],
  },
  chem: {
    label: 'Hóa học',
    items: [
      { label: '₂', title: 'Chỉ số dưới 2', template: '_{2}', isMath: true },
      { label: '₃', title: 'Chỉ số dưới 3', template: '_{3}', isMath: true },
      { label: '₄', title: 'Chỉ số dưới 4', template: '_{4}', isMath: true },
      { label: '²⁺', title: 'Ion 2+', template: '^{2+}', isMath: true },
      { label: '³⁺', title: 'Ion 3+', template: '^{3+}', isMath: true },
      { label: '⁻', title: 'Ion âm -', template: '^{-}', isMath: true },
      { label: '⟶ (t°)', title: 'Mũi tên điều kiện t°', template: '\\xrightarrow{t^\\circ$CUR$}', isMath: true },
      { label: '⇌', title: 'Cân bằng thuận nghịch', template: '\\rightleftharpoons ', isMath: true },
      { label: '↓', title: 'Kết tủa', template: '\\downarrow ', isMath: true },
      { label: '↑', title: 'Bay hơi', template: '\\uparrow ', isMath: true },
      { label: 'ΔrH°298', title: 'Biến thiên enthalpy chuẩn', template: '\\Delta_r H^\\circ_{298}', isMath: true },
      { label: '· (ngậm nước)', title: 'Dấu chấm tinh thể ngậm nước', template: '\\cdot ', isMath: true },
    ],
  },
  greek: {
    label: 'Hy Lạp & Ký hiệu',
    items: [
      { label: 'α', title: 'Alpha', template: '\\alpha', isMath: true },
      { label: 'β', title: 'Beta', template: '\\beta', isMath: true },
      { label: 'γ', title: 'Gamma', template: '\\gamma', isMath: true },
      { label: 'Δ', title: 'Delta hoa', template: '\\Delta', isMath: true },
      { label: 'π', title: 'Pi', template: '\\pi', isMath: true },
      { label: 'θ', title: 'Theta', template: '\\theta', isMath: true },
      { label: 'λ', title: 'Lambda', template: '\\lambda', isMath: true },
      { label: 'μ', title: 'Mu', template: '\\mu', isMath: true },
      { label: 'σ', title: 'Sigma', template: '\\sigma', isMath: true },
      { label: 'φ', title: 'Phi', template: '\\varphi', isMath: true },
      { label: 'ω', title: 'Omega thường', template: '\\omega', isMath: true },
      { label: 'Ω', title: 'Omega hoa (Ohm)', template: '\\Omega', isMath: true },
      { label: '°', title: 'Độ (°)', template: '^\\circ', isMath: true },
      { label: '′', title: 'Phẩy (A\')', template: '^{\\prime}', isMath: true },
      { label: '×', title: 'Nhân (×)', template: '\\times ', isMath: true },
      { label: '·', title: 'Nhân (·)', template: '\\cdot ', isMath: true },
    ],
  },
  format: {
    label: 'Định dạng & Bảng',
    items: [
      { label: 'In đậm', title: '**Chữ đậm**', template: '**$SEL$$CUR$**', isMath: false },
      { label: 'In nghiêng', title: '*Chữ nghiêng*', template: '*$SEL$$CUR$*', isMath: false },
      { label: 'Gạch chân', title: '<u>Gạch chân</u>', template: '<u>$SEL$$CUR$</u>', isMath: false },
      { label: 'Công thức khối $$', title: 'Công thức căn giữa', template: '\n$$\n$SEL$$CUR$\n$$\n', isMath: false },
      {
        label: 'Bảng 3×2',
        title: 'Chèn bảng Markdown 3 cột × 2 hàng',
        template: '\n| Cột 1 | Cột 2 | Cột 3 |\n| --- | --- | --- |\n| $CUR$ |  |  |\n',
        isMath: false,
      },
    ],
  },
};

function isInsideInlineMath(text: string, pos: number): boolean {
  let count = 0;
  for (let i = 0; i < pos; i++) {
    if (text[i] === '$' && (i === 0 || text[i - 1] !== '\\')) {
      // Skip $$ display-math pairs
      if (text[i + 1] === '$') {
        i++;
        continue;
      }
      count++;
    }
  }
  return count % 2 === 1;
}

export interface RichFormulaTextareaProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  rows?: number;
  placeholder?: string;
  className?: string;
  'aria-invalid'?: boolean;
}

/**
 * Enhanced Markdown + LaTeX textarea with a 1-click math/chemistry symbol toolbar
 * and an optional lazy-loaded MathLive visual equation editor modal.
 */
export function RichFormulaTextarea({
  id,
  value,
  onChange,
  rows = 3,
  placeholder,
  className,
  'aria-invalid': ariaInvalid,
}: RichFormulaTextareaProps): ReactElement {
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<PaletteTab>('math');
  const [mathLiveOpen, setMathLiveOpen] = useState(false);
  const [savedRange, setSavedRange] = useState<{ start: number; end: number }>({
    start: value.length,
    end: value.length,
  });

  const insertAtCursor = (
    template: string,
    isMath: boolean,
    explicitRange?: { start: number; end: number },
  ): void => {
    const el = taRef.current;
    const start = explicitRange?.start ?? el?.selectionStart ?? value.length;
    const end = explicitRange?.end ?? el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);

    let body = template.replace('$SEL$', selected);
    const curPlaceholderIdx = body.indexOf('$CUR$');
    body = body.replace('$CUR$', '');

    let prefix = '';
    let suffix = '';
    if (isMath && !isInsideInlineMath(value, start)) {
      prefix = '$';
      suffix = '$';
    }

    const inserted = `${prefix}${body}${suffix}`;
    const nextValue = `${value.slice(0, start)}${inserted}${value.slice(end)}`;
    onChange(nextValue);

    const nextCaret =
      curPlaceholderIdx !== -1
        ? start + prefix.length + curPlaceholderIdx
        : start + inserted.length;

    requestAnimationFrame(() => {
      if (!taRef.current) return;
      taRef.current.focus();
      taRef.current.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handleOpenMathLive = (): void => {
    const el = taRef.current;
    setSavedRange({
      start: el?.selectionStart ?? value.length,
      end: el?.selectionEnd ?? value.length,
    });
    setMathLiveOpen(true);
  };

  return (
    <div className="space-y-1.5">
      {/* Compact quick-insert toolbar */}
      <div className="rounded-[--radius-field] border border-slate-200 bg-slate-50/90 p-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {QUICK_PINNED.map((item) => (
            <button
              key={item.label}
              type="button"
              title={item.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertAtCursor(item.template, item.isMath)}
              className="inline-flex h-6 min-w-[26px] items-center justify-center rounded border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
            >
              {item.label}
            </button>
          ))}

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleOpenMathLive}
            className="ml-auto inline-flex h-6 items-center gap-1 rounded border border-brand-200 bg-brand-50 px-2 text-[11px] font-medium text-brand-700 hover:bg-brand-100"
            title="Mở trình soạn thảo công thức trực quan (MathLive)"
          >
            <Sigma className="size-3" aria-hidden="true" />
            Soạn trực quan
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex h-6 items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
            aria-expanded={expanded}
          >
            {expanded ? 'Thu gọn' : 'Thêm ký tự'}
            {expanded ? (
              <ChevronUp className="size-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3" aria-hidden="true" />
            )}
          </button>
        </div>

        {expanded && (
          <div className="mt-1.5 border-t border-slate-200 pt-1.5">
            <div className="mb-1.5 flex flex-wrap gap-1">
              {(Object.keys(PALETTE_TABS) as PaletteTab[]).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setActiveTab(tabKey)}
                  className={cn(
                    'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                    activeTab === tabKey
                      ? 'bg-brand-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100',
                  )}
                >
                  {PALETTE_TABS[tabKey].label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {PALETTE_TABS[activeTab].items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  title={item.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertAtCursor(item.template, item.isMath)}
                  className="inline-flex h-6 items-center justify-center rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <textarea
        ref={taRef}
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-invalid={ariaInvalid}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          'w-full rounded-[--radius-field] border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none',
          className,
        )}
      />

      {mathLiveOpen && (
        <Suspense fallback={null}>
          <MathLiveModal
            open={mathLiveOpen}
            initialLatex={value.slice(savedRange.start, savedRange.end).replace(/^\$+|\$+$/g, '')}
            onClose={() => setMathLiveOpen(false)}
            onInsert={(latex, displayMode) => {
              const snippet = displayMode ? `\n$$\n${latex}\n$$\n` : `$${latex}$`;
              insertAtCursor(snippet, false, savedRange);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
