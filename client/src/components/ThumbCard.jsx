import { useEffect, useRef, useState } from 'react';
import { renderThumb } from '../lib/pdf/pdfjs.js';

export default function ThumbCard({
  pdf,
  pageNumber,
  src,
  label,
  width = 180,
  rotation = 0,
  blank = false,
  selected = false,
  onClick,
  overlay,
  dragAttributes,
  dragListeners,
}) {
  const cardRef = useRef(null);
  const [visible, setVisible] = useState(Boolean(src) || blank);
  const [thumbSrc, setThumbSrc] = useState(src || null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (src) {
      setThumbSrc(src);
      return;
    }
    if (blank || !pdf || !pageNumber) return;

    const el = cardRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [src, blank, pdf, pageNumber]);

  useEffect(() => {
    if (!visible || src || blank || !pdf || !pageNumber) return;
    let cancelled = false;
    setLoading(true);

    renderThumb(pdf, pageNumber, width)
      .then((dataUrl) => {
        if (!cancelled) setThumbSrc(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setThumbSrc(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [visible, src, blank, pdf, pageNumber, width]);

  return (
    <div
      ref={cardRef}
      onClick={onClick}
      className={`group relative flex flex-col overflow-hidden rounded-xl border bg-white p-2 shadow-sm transition dark:bg-slate-900 ${
        onClick ? 'cursor-pointer' : ''
      } ${
        selected
          ? 'border-red-500 ring-2 ring-red-500/30 dark:border-red-400'
          : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
      }`}
    >
      <div
        {...dragAttributes}
        {...dragListeners}
        className={`relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 ${
          dragListeners ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        {blank ? (
          <div className="flex h-full w-full items-center justify-center border border-dashed border-slate-300 bg-white text-xs font-medium text-slate-400 dark:border-slate-600 dark:bg-slate-950">
            Blank page
          </div>
        ) : thumbSrc ? (
          <img
            src={thumbSrc}
            alt={label || `Page ${pageNumber}`}
            draggable={false}
            className="max-h-full max-w-full object-contain transition-transform duration-150"
            style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
          />
        ) : (
          <div className="flex flex-col items-center gap-1 text-xs text-slate-400">
            <span className={loading ? 'animate-pulse' : ''}>
              {loading ? 'Rendering...' : `Page ${pageNumber ?? ''}`}
            </span>
          </div>
        )}

        {overlay && (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute inset-x-1.5 top-1.5 flex items-center justify-end gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
          >
            {overlay}
          </div>
        )}

        {selected && (
          <span
            aria-hidden="true"
            className="absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[11px] font-bold text-white shadow"
          >
            ✓
          </span>
        )}
      </div>

      <div className="mt-2 truncate text-center text-xs font-medium text-slate-600 dark:text-slate-300">
        {label || `Page ${pageNumber}`}
      </div>
    </div>
  );
}
