import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { addPageNumbers, formatPageNumberLabel } from '../lib/pdf/pageNumbers.js';
import { saveBytes } from '../lib/download.js';

const POSITIONS = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

const FORMATS = [
  { id: 'Page n of N', label: 'Page 1 of 10' },
  { id: 'n / N', label: '1 / 10' },
  { id: 'n', label: '1' },
];

export default function NumbersTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [position, setPosition] = useState('bottom-center');
  const [format, setFormat] = useState('Page n of N');
  const [start, setStart] = useState(1);
  const [fontSize, setFontSize] = useState(12);
  const [margin, setMargin] = useState(24);
  const [color, setColor] = useState('#334155');
  const [skipFirst, setSkipFirst] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const displayCanvasRef = useRef(null);
  const baseCanvasRef = useRef(null);
  const scaleRef = useRef(1);
  const [renderTick, setRenderTick] = useState(0);

  useEffect(() => {
    return () => {
      destroyPdf(pdfDoc);
    };
  }, [pdfDoc]);

  const handleFile = async (incoming) => {
    const next = incoming[0];
    if (!next) return;

    setFileError('');
    setActionError('');
    setIsEncrypted(false);
    setResultBytes(null);
    if (pdfDoc) await destroyPdf(pdfDoc);

    try {
      const checkDoc = await PDFDocument.load(next.bytes, { ignoreEncryption: false });
      const loaded = await loadPdf(next.bytes);
      setFile(next);
      setPdfDoc(loaded);
      setPageCount(checkDoc.getPageCount());
      setPreviewPage(1);
    } catch (err) {
      const encrypted =
        err?.name === 'EncryptedPDFError' ||
        err?.name === 'PasswordException' ||
        /encrypt|password/i.test(err?.message || '');
      setIsEncrypted(encrypted);
      setFileError(
        encrypted ? 'This PDF is password-protected.' : 'Could not read this PDF.'
      );
      setFile(null);
      setPdfDoc(null);
      setPageCount(0);
    }
  };

  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;

    (async () => {
      const page = await pdfDoc.getPage(previewPage);
      if (cancelled) return;
      const baseVp = page.getViewport({ scale: 1 });
      const scale = 560 / baseVp.width;
      const viewport = page.getViewport({ scale });

      const base = document.createElement('canvas');
      base.width = Math.max(1, Math.floor(viewport.width));
      base.height = Math.max(1, Math.floor(viewport.height));
      await page.render({ canvasContext: base.getContext('2d'), viewport }).promise;
      if (cancelled) {
        base.width = 0;
        base.height = 0;
        return;
      }

      baseCanvasRef.current = base;
      scaleRef.current = scale;
      setRenderTick((t) => t + 1);
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, previewPage]);

  useEffect(() => {
    const display = displayCanvasRef.current;
    const base = baseCanvasRef.current;
    if (!display || !base || base.width === 0) return;

    display.width = base.width;
    display.height = base.height;
    const ctx = display.getContext('2d');
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(base, 0, 0);

    if (skipFirst && previewPage === 1) return;

    const scale = scaleRef.current;
    const effectiveTotal = start - 1 + (skipFirst ? Math.max(0, pageCount - 1) : pageCount);
    const displayNum = start + (skipFirst ? previewPage - 2 : previewPage - 1);
    const label = formatPageNumberLabel(format, displayNum, effectiveTotal);

    const fontPx = fontSize * scale;
    const m = margin * scale;
    const w = display.width;
    const h = display.height;

    ctx.save();
    ctx.font = `${fontPx}px Helvetica, Arial, sans-serif`;
    ctx.fillStyle = color;

    const isTop = position.startsWith('top-');
    ctx.textBaseline = isTop ? 'top' : 'bottom';
    const y = isTop ? m : h - m;

    let x;
    if (position.endsWith('-left')) {
      ctx.textAlign = 'left';
      x = m;
    } else if (position.endsWith('-right')) {
      ctx.textAlign = 'right';
      x = w - m;
    } else {
      ctx.textAlign = 'center';
      x = w / 2;
    }

    ctx.fillText(label, x, y);
    ctx.restore();
  }, [
    renderTick,
    position,
    format,
    start,
    fontSize,
    margin,
    color,
    skipFirst,
    previewPage,
    pageCount,
  ]);

  const handleApply = async () => {
    if (!file || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);
    try {
      const bytes = await addPageNumbers(
        file.bytes,
        { position, format, start, fontSize, skipFirst, margin, color },
        (r) => setProgress(r * 100)
      );
      setResultBytes(bytes);
    } catch (err) {
      setActionError(err?.message || 'Failed to add page numbers.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = async () => {
    if (pdfDoc) await destroyPdf(pdfDoc);
    setFile(null);
    setPdfDoc(null);
    setPageCount(0);
    setResultBytes(null);
    setActionError('');
    setFileError('');
  };

  const outName = useMemo(() => {
    const base = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
    return `${base}-numbered.pdf`;
  }, [file]);

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, outName)}
          onReset={handleReset}
          title="Page numbers added!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Position
        </label>
        <div className="mt-1.5 grid grid-cols-3 gap-1.5">
          {POSITIONS.map((pos) => (
            <button
              key={pos.id}
              type="button"
              onClick={() => setPosition(pos.id)}
              className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                position === pos.id
                  ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                  : 'border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {pos.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Format
        </label>
        <select
          value={format}
          onChange={(e) => setFormat(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        >
          {FORMATS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            First number
          </label>
          <input
            type="number"
            min={1}
            value={start}
            onChange={(e) => setStart(Math.max(1, parseInt(e.target.value || '1', 10)))}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Font size (pt)
          </label>
          <input
            type="number"
            min={8}
            max={48}
            value={fontSize}
            onChange={(e) => setFontSize(Math.max(8, parseInt(e.target.value || '12', 10)))}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Margin ({margin} pt)
          </label>
          <input
            type="range"
            min={10}
            max={72}
            value={margin}
            onChange={(e) => setMargin(Number(e.target.value))}
            className="mt-2 w-full accent-red-600"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Color
          </label>
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="mt-1 h-9 w-full cursor-pointer rounded-lg border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          checked={skipFirst}
          onChange={(e) => setSkipFirst(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
        />
        Skip first page (cover page)
      </label>

      {actionError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {actionError}
        </p>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          onClick={handleApply}
          disabled={processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Numbering...' : 'Add Page Numbers'}
        </button>
        <button
          type="button"
          onClick={handleReset}
          disabled={processing}
          className="w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Choose another file
        </button>
      </div>
    </div>
  ) : null;

  return (
    <ToolLayout tool={tool} options={optionsPanel}>
      {!file ? (
        <div className="space-y-4">
          <Dropzone
            accept="application/pdf,.pdf"
            multiple={false}
            onFiles={handleFile}
            label="Drop a PDF here or click to browse"
            hint="Add customizable page numbers with live preview"
          />
          {fileError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {fileError}{' '}
              {isEncrypted && (
                <Link to="/unlock" className="underline">
                  Unlock it first &rarr;
                </Link>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {processing && <Progress value={progress} label="Adding page numbers..." />}
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              Live preview (Page {previewPage} of {pageCount}
              {skipFirst && previewPage === 1 ? ' — skipped' : ''})
            </span>
            {pageCount > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={previewPage <= 1}
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-slate-300 px-2 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={previewPage >= pageCount}
                  onClick={() => setPreviewPage((p) => Math.min(pageCount, p + 1))}
                  className="rounded border border-slate-300 px-2 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
                >
                  Next
                </button>
              </div>
            )}
          </div>
          <div className="flex justify-center rounded-2xl border border-slate-200 bg-slate-100 p-4 dark:border-slate-800 dark:bg-slate-950">
            <canvas
              ref={displayCanvasRef}
              className="max-w-full rounded-lg bg-white shadow-md"
            />
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
