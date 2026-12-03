import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { cropPages, toPoints } from '../lib/pdf/crop.js';
import { saveBytes } from '../lib/download.js';

const PT_PER_MM = 72 / 25.4;

function fromPoints(pt, unit) {
  const val = unit === 'mm' ? pt / PT_PER_MM : pt;
  return Math.round(val * 10) / 10;
}

export default function CropTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [unit, setUnit] = useState('mm');
  // Store crop margins in PDF points internally so switching units stays exact.
  const [marginsPt, setMarginsPt] = useState({ top: 0, right: 0, bottom: 0, left: 0 });
  const [pagesSpec, setPagesSpec] = useState('all');

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const displayCanvasRef = useRef(null);
  const baseCanvasRef = useRef(null);
  const metricsRef = useRef({ ptW: 595, ptH: 842, scale: 1 });
  const dragModeRef = useRef(null);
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
      setMarginsPt({ top: 0, right: 0, bottom: 0, left: 0 });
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
      const page = await pdfDoc.getPage(1);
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
      metricsRef.current = { ptW: baseVp.width, ptH: baseVp.height, scale };
      setRenderTick((t) => t + 1);
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc]);

  // Draw page + semi-transparent crop mask + draggable handles.
  useEffect(() => {
    const display = displayCanvasRef.current;
    const base = baseCanvasRef.current;
    if (!display || !base || base.width === 0) return;

    display.width = base.width;
    display.height = base.height;
    const ctx = display.getContext('2d');
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(base, 0, 0);

    const { scale } = metricsRef.current;
    const w = display.width;
    const h = display.height;
    const l = marginsPt.left * scale;
    const r = w - marginsPt.right * scale;
    const t = marginsPt.top * scale;
    const b = h - marginsPt.bottom * scale;

    // Darken cropped-out border
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.fillRect(0, 0, w, t);
    ctx.fillRect(0, b, w, h - b);
    ctx.fillRect(0, t, l, b - t);
    ctx.fillRect(r, t, w - r, b - t);

    // Crop box outline
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(l, t, Math.max(1, r - l), Math.max(1, b - t));
    ctx.setLineDash([]);

    // Handle squares on edges and corners
    const handles = [
      [l, t],
      [(l + r) / 2, t],
      [r, t],
      [r, (t + b) / 2],
      [r, b],
      [(l + r) / 2, b],
      [l, b],
      [l, (t + b) / 2],
    ];
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2;
    for (const [hx, hy] of handles) {
      ctx.fillRect(hx - 5, hy - 5, 10, 10);
      ctx.strokeRect(hx - 5, hy - 5, 10, 10);
    }
    ctx.restore();
  }, [renderTick, marginsPt]);

  const getCanvasPoint = (e) => {
    const canvas = displayCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return { x, y };
  };

  const detectHandle = (x, y) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const { scale } = metricsRef.current;
    const l = marginsPt.left * scale;
    const r = canvas.width - marginsPt.right * scale;
    const t = marginsPt.top * scale;
    const b = canvas.height - marginsPt.bottom * scale;
    const hit = 14;

    const nearL = Math.abs(x - l) <= hit;
    const nearR = Math.abs(x - r) <= hit;
    const nearT = Math.abs(y - t) <= hit;
    const nearB = Math.abs(y - b) <= hit;

    if (nearT && nearL) return 'tl';
    if (nearT && nearR) return 'tr';
    if (nearB && nearL) return 'bl';
    if (nearB && nearR) return 'br';
    if (nearT && x >= l - hit && x <= r + hit) return 't';
    if (nearB && x >= l - hit && x <= r + hit) return 'b';
    if (nearL && y >= t - hit && y <= b + hit) return 'l';
    if (nearR && y >= t - hit && y <= b + hit) return 'r';
    return null;
  };

  const handlePointerDown = (e) => {
    const pt = getCanvasPoint(e);
    const handle = detectHandle(pt.x, pt.y);
    if (!handle) return;
    dragModeRef.current = handle;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    const handle = dragModeRef.current;
    if (!handle) return;
    const { x, y } = getCanvasPoint(e);
    const { ptW, ptH, scale } = metricsRef.current;
    const minKeep = 20; // minimum 20 pt remaining width/height

    const px = x / scale;
    const py = y / scale;

    setMarginsPt((prev) => {
      const next = { ...prev };
      if (handle.includes('l')) {
        next.left = Math.max(0, Math.min(ptW - prev.right - minKeep, px));
      }
      if (handle.includes('r')) {
        next.right = Math.max(0, Math.min(ptW - prev.left - minKeep, ptW - px));
      }
      if (handle.includes('t')) {
        next.top = Math.max(0, Math.min(ptH - prev.bottom - minKeep, py));
      }
      if (handle.includes('b')) {
        next.bottom = Math.max(0, Math.min(ptH - prev.top - minKeep, ptH - py));
      }
      return next;
    });
  };

  const handlePointerUp = (e) => {
    if (dragModeRef.current) {
      dragModeRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const updateEdgeFromInput = (edge, rawVal) => {
    const val = Math.max(0, Number(rawVal) || 0);
    const ptVal = toPoints(val, unit);
    const { ptW, ptH } = metricsRef.current;
    setMarginsPt((prev) => {
      const next = { ...prev };
      if (edge === 'left') next.left = Math.min(ptVal, ptW - prev.right - 20);
      if (edge === 'right') next.right = Math.min(ptVal, ptW - prev.left - 20);
      if (edge === 'top') next.top = Math.min(ptVal, ptH - prev.bottom - 20);
      if (edge === 'bottom') next.bottom = Math.min(ptVal, ptH - prev.top - 20);
      return next;
    });
  };

  const handleApply = async () => {
    if (!file || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);
    try {
      const bytes = await cropPages(
        file.bytes,
        {
          top: marginsPt.top,
          right: marginsPt.right,
          bottom: marginsPt.bottom,
          left: marginsPt.left,
          unit: 'pt',
          pages: pagesSpec,
        },
        (r) => setProgress(r * 100)
      );
      setResultBytes(bytes);
    } catch (err) {
      setActionError(err?.message || 'Failed to crop PDF.');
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
    return `${base}-cropped.pdf`;
  }, [file]);

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, outName)}
          onReset={handleReset}
          title="PDF cropped!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Unit</span>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
          {['mm', 'pt'].map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnit(u)}
              className={`rounded-md px-3 py-1 text-xs font-semibold uppercase ${
                unit === u
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-500'
              }`}
            >
              {u}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {['top', 'right', 'bottom', 'left'].map((edge) => (
          <div key={edge}>
            <label className="block text-xs font-semibold capitalize text-slate-700 dark:text-slate-300">
              {edge} ({unit})
            </label>
            <input
              type="number"
              min={0}
              step={unit === 'mm' ? 1 : 5}
              value={fromPoints(marginsPt[edge], unit)}
              onChange={(e) => updateEdgeFromInput(edge, e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => setMarginsPt({ top: 0, right: 0, bottom: 0, left: 0 })}
        className="text-xs font-semibold text-slate-500 hover:underline dark:text-slate-400"
      >
        Reset crop margins
      </button>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Apply to pages (&ldquo;all&rdquo; or e.g. 1-3, 5)
        </label>
        <input
          type="text"
          value={pagesSpec}
          onChange={(e) => setPagesSpec(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          Document has {pageCount} {pageCount === 1 ? 'page' : 'pages'}.
        </p>
      </div>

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
          {processing ? 'Cropping...' : 'Crop PDF'}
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
            hint="Drag crop handles on the page preview to trim margins"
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
          {processing && <Progress value={progress} label="Cropping PDF..." />}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Drag the red handles on the edges or corners to adjust the crop box (Page 1 preview).
          </p>
          <div className="flex justify-center rounded-2xl border border-slate-200 bg-slate-100 p-4 dark:border-slate-800 dark:bg-slate-950">
            <canvas
              ref={displayCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="max-w-full touch-none rounded-lg bg-white shadow-md cursor-crosshair"
            />
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
