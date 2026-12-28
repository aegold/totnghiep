import { Check, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactElement } from 'react';

import { Button } from '@/components/ui/button';

export interface MathLiveModalProps {
  open: boolean;
  initialLatex?: string;
  onClose: () => void;
  onInsert: (latex: string, displayMode: boolean) => void;
}

interface MathfieldLike extends HTMLElement {
  value: string;
  focus: () => void;
  mathVirtualKeyboardPolicy?: string;
}

/**
 * Lazy-loaded visual equation editor powered by MathLive (`<math-field>`).
 * Teachers can compose fractions, integrals, matrices, and chemical formulas
 * visually and insert clean `$...$` / `$$...$$` LaTeX into any question box.
 */
export function MathLiveModal({
  open,
  initialLatex = '',
  onClose,
  onInsert,
}: MathLiveModalProps): ReactElement | null {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mfRef = useRef<MathfieldLike | null>(null);
  const [loading, setLoading] = useState(true);
  const [latex, setLatex] = useState(initialLatex);
  const [displayMode, setDisplayMode] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setLatex(initialLatex);

    void import('mathlive')
      .then(() => {
        if (cancelled || !hostRef.current) return;
        hostRef.current.innerHTML = '';
        const mf = document.createElement('math-field') as MathfieldLike;
        mf.value = initialLatex;
        mf.mathVirtualKeyboardPolicy = 'manual';
        mf.style.width = '100%';
        mf.style.minHeight = '64px';
        mf.style.fontSize = '1.25rem';
        mf.style.padding = '8px 12px';
        mf.style.borderRadius = '8px';
        mf.style.border = '1px solid #cbd5e1';
        mf.style.backgroundColor = '#ffffff';
        mf.addEventListener('input', () => {
          setLatex(mf.value);
        });
        hostRef.current.appendChild(mf);
        mfRef.current = mf;
        setLoading(false);
        requestAnimationFrame(() => {
          mf.focus();
          const vk = (window as unknown as { mathVirtualKeyboard?: { show?: () => void } })
            .mathVirtualKeyboard;
          vk?.show?.();
        });
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      const vk = (window as unknown as { mathVirtualKeyboard?: { hide?: () => void } })
        .mathVirtualKeyboard;
      vk?.hide?.();
      if (hostRef.current) hostRef.current.innerHTML = '';
      mfRef.current = null;
    };
  }, [open, initialLatex]);

  if (!open) return null;

  const handleConfirm = (): void => {
    const val = (mfRef.current?.value ?? latex).trim();
    if (val) {
      onInsert(val, displayMode);
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Soạn công thức trực quan"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Soạn công thức Toán / Hóa trực quan (MathLive)
            </h3>
            <p className="text-xs text-slate-500">
              Gõ trực tiếp hoặc dùng bàn phím toán học bên dưới (VD: <code>/</code> tạo phân số,{' '}
              <code>^</code> tạo mũ, <code>_</code> tạo chỉ số).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="size-4" />
          </button>
        </div>

        {loading ? (
          <div className="flex h-20 items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="size-4 animate-spin" />
            Đang tải bộ soạn thảo công thức…
          </div>
        ) : null}
        <div ref={hostRef} className={loading ? 'hidden' : 'block'} />

        <div className="mt-3 rounded-md bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
          <span className="font-semibold text-slate-500">LaTeX: </span>
          {latex || <span className="italic text-slate-400">(trống)</span>}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={displayMode}
              onChange={(e) => setDisplayMode(e.target.checked)}
            />
            Hiển thị căn giữa dòng riêng (<code>$$...$$</code>)
          </label>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Hủy
            </Button>
            <Button type="button" size="sm" onClick={handleConfirm} disabled={!latex.trim()}>
              <Check className="size-3.5" aria-hidden="true" />
              Chèn công thức
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
