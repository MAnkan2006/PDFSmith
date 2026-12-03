import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { applyAnnotations } from '../lib/pdf/annotate.js';
import { saveBytes } from '../lib/download.js';

const TOOLS_LIST = [
  { id: 'pen', label: 'Pen' },
  { id: 'highlight', label: 'Highlight' },
  { id: 'rect', label: 'Rectangle' },
  { id: 'ellipse', label: 'Ellipse' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'text', label: 'Text' },
  { id: 'eraser', label: 'Eraser' },
];

const MAX_HISTORY = 50;

function hitTestAnnotation(ann, px, py) {
  const tol = 10;
  if (ann.type === 'pen' && ann.points?.length) {
    return ann.points.some((pt) => Math.hypot(pt.x - px, pt.y - py) <= tol);
  }
  if (ann.type === 'text') {
    const estW = Math.max(30, (ann.text?.length || 1) * (ann.fontSize || 14) * 0.6);
    const estH = (ann.fontSize || 14) * 1.3;
    return px >= ann.x - 4 && px <= ann.x + estW && py >= ann.y - 4 && py <= ann.y + estH;
  }
  if (ann.type === 'arrow') {
    const minX = Math.min(ann.x, ann.x + ann.w) - tol;
    const maxX = Math.max(ann.x, ann.x + ann.w) + tol;
    const minY = Math.min(ann.y, ann.y + ann.h) - tol;
    const maxY = Math.max(ann.y, ann.y + ann.h) + tol;
    return px >= minX && px <= maxX && py >= minY && py <= maxY;
  }
  const minX = Math.min(ann.x, ann.x + ann.w) - 4;
  const maxX = Math.max(ann.x, ann.x + ann.w) + 4;
  const minY = Math.min(ann.y, ann.y + ann.h) - 4;
  const maxY = Math.max(ann.y, ann.y + ann.h) + 4;
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

export default function AnnotateTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [activeTool, setActiveTool] = useState('pen');
  const [color, setColor] = useState('#dc2626');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [fontSize, setFontSize] = useState(16);
  const [zoom, setZoom] = useState(1.2);

  // History of annotationsByPage ({ [pageIdx]: Annotation[] })
  const [history, setHistory] = useState([{}]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [draftAnn, setDraftAnn] = useState(null);
  const [pendingText, setPendingText] = useState(null); // { vx, vy, value }

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const displayCanvasRef = useRef(null);
  const baseCanvasRef = useRef(null);
  const metricsRef = useRef({ ptW: 595, ptH: 842, scale: 1 });
  const isDrawingRef = useRef(false);
  const [renderTick, setRenderTick] = useState(0);

  const annotationsByPage = useMemo(() => history[historyIdx] || {}, [history, historyIdx]);
  const pageIdx = currentPage - 1;
  const canUndo = historyIdx > 0;
  const canRedo = historyIdx < history.length - 1;

  useEffect(() => {
    return () => {
      destroyPdf(pdfDoc);
    };
  }, [pdfDoc]);

  const commitAnnotations = useCallback(
    (updater) => {
      setHistory((prev) => {
        const curr = prev[historyIdx] || {};
        const next = updater(curr);
        const sliced = prev.slice(0, historyIdx + 1);
        const appended = [...sliced, next];
        const trimmed =
          appended.length > MAX_HISTORY
            ? appended.slice(appended.length - MAX_HISTORY)
            : appended;
        setHistoryIdx(trimmed.length - 1);
        return trimmed;
      });
    },
    [historyIdx]
  );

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
      setCurrentPage(1);
      setHistory([{}]);
      setHistoryIdx(0);
      setPendingText(null);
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

  // Render current PDF page onto offscreen base canvas when page or zoom changes.
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;

    (async () => {
      const page = await pdfDoc.getPage(currentPage);
      if (cancelled) return;
      const baseVp = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: zoom });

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
      metricsRef.current = { ptW: baseVp.width, ptH: baseVp.height, scale: zoom };
      setRenderTick((t) => t + 1);
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, zoom]);

  // Composite PDF page + annotations onto visible canvas.
  useEffect(() => {
    const display = displayCanvasRef.current;
    const base = baseCanvasRef.current;
    if (!display || !base || base.width === 0) return;

    display.width = base.width;
    display.height = base.height;
    const ctx = display.getContext('2d');
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(base, 0, 0);

    const { ptH, scale } = metricsRef.current;
    const toCanvasY = (vy) => (ptH - vy) * scale;
    const list = [...(annotationsByPage[pageIdx] || []), ...(draftAnn ? [draftAnn] : [])];

    for (const ann of list) {
      ctx.save();
      ctx.strokeStyle = ann.color || '#dc2626';
      ctx.fillStyle = ann.color || '#dc2626';
      ctx.lineWidth = (ann.strokeWidth || 2) * scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (ann.type === 'highlight') {
        ctx.globalAlpha = 0.32;
        const x1 = ann.x * scale;
        const y1 = toCanvasY(ann.y);
        const w = ann.w * scale;
        const h = -ann.h * scale;
        ctx.fillRect(x1, y1, w, h);
      } else if (ann.type === 'rect') {
        const x1 = ann.x * scale;
        const y1 = toCanvasY(ann.y);
        ctx.strokeRect(x1, y1, ann.w * scale, -ann.h * scale);
      } else if (ann.type === 'ellipse') {
        const cx = (ann.x + ann.w / 2) * scale;
        const cy = toCanvasY(ann.y + ann.h / 2);
        const rx = Math.abs(ann.w * scale) / 2;
        const ry = Math.abs(ann.h * scale) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ann.type === 'arrow') {
        const x1 = ann.x * scale;
        const y1 = toCanvasY(ann.y);
        const x2 = (ann.x + ann.w) * scale;
        const y2 = toCanvasY(ann.y + ann.h);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        const angle = Math.atan2(y2 - y1, x2 - x1);
        const headLen = Math.max(10, (ann.strokeWidth || 2) * 4) * scale;
        for (const d of [Math.PI / 7, -Math.PI / 7]) {
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - headLen * Math.cos(angle + d), y2 - headLen * Math.sin(angle + d));
          ctx.stroke();
        }
      } else if (ann.type === 'pen' && ann.points?.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(ann.points[0].x * scale, toCanvasY(ann.points[0].y));
        for (let i = 1; i < ann.points.length; i++) {
          ctx.lineTo(ann.points[i].x * scale, toCanvasY(ann.points[i].y));
        }
        ctx.stroke();
      } else if (ann.type === 'text' && ann.text) {
        const px = (ann.fontSize || 16) * scale;
        ctx.font = `${px}px Helvetica, Arial, sans-serif`;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(ann.text, ann.x * scale, toCanvasY(ann.y));
      }

      ctx.restore();
    }
  }, [renderTick, annotationsByPage, pageIdx, draftAnn]);

  const eventToPdfPoint = (e) => {
    const canvas = displayCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const { ptH, scale } = metricsRef.current;
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return {
      vx: cx / scale,
      vy: ptH - cy / scale,
    };
  };

  const eraseAt = (vx, vy) => {
    commitAnnotations((curr) => {
      const list = curr[pageIdx] || [];
      const filtered = list.filter((ann) => !hitTestAnnotation(ann, vx, vy));
      if (filtered.length === list.length) return curr;
      return { ...curr, [pageIdx]: filtered };
    });
  };

  const handlePointerDown = (e) => {
    const { vx, vy } = eventToPdfPoint(e);

    if (activeTool === 'text') {
      setPendingText({ vx, vy, value: '' });
      return;
    }

    if (activeTool === 'eraser') {
      isDrawingRef.current = true;
      eraseAt(vx, vy);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    isDrawingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (activeTool === 'pen') {
      setDraftAnn({
        id: crypto.randomUUID(),
        type: 'pen',
        color,
        strokeWidth,
        points: [{ x: vx, y: vy }],
      });
    } else {
      setDraftAnn({
        id: crypto.randomUUID(),
        type: activeTool,
        x: vx,
        y: vy,
        w: 0,
        h: 0,
        color: activeTool === 'highlight' && color === '#dc2626' ? '#facc15' : color,
        strokeWidth,
      });
    }
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current) return;
    const { vx, vy } = eventToPdfPoint(e);

    if (activeTool === 'eraser') {
      eraseAt(vx, vy);
      return;
    }

    setDraftAnn((prev) => {
      if (!prev) return null;
      if (prev.type === 'pen') {
        return { ...prev, points: [...prev.points, { x: vx, y: vy }] };
      }
      return { ...prev, w: vx - prev.x, h: vy - prev.y };
    });
  };

  const handlePointerUp = (e) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (draftAnn) {
      const valid =
        draftAnn.type === 'pen'
          ? draftAnn.points.length >= 2
          : Math.abs(draftAnn.w) > 2 || Math.abs(draftAnn.h) > 2;
      if (valid) {
        const finished = draftAnn;
        commitAnnotations((curr) => ({
          ...curr,
          [pageIdx]: [...(curr[pageIdx] || []), finished],
        }));
      }
      setDraftAnn(null);
    }
  };

  const submitPendingText = (e) => {
    e.preventDefault();
    if (!pendingText || !pendingText.value.trim()) {
      setPendingText(null);
      return;
    }
    const ann = {
      id: crypto.randomUUID(),
      type: 'text',
      x: pendingText.vx,
      y: pendingText.vy,
      color,
      fontSize,
      text: pendingText.value.trim(),
    };
    commitAnnotations((curr) => ({
      ...curr,
      [pageIdx]: [...(curr[pageIdx] || []), ann],
    }));
    setPendingText(null);
  };

  const totalAnnotations = useMemo(
    () => Object.values(annotationsByPage).reduce((sum, list) => sum + list.length, 0),
    [annotationsByPage]
  );

  const handleExport = async () => {
    if (!file || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);
    try {
      const bytes = await applyAnnotations(file.bytes, annotationsByPage, (r) =>
        setProgress(r * 100)
      );
      setResultBytes(bytes);
    } catch (err) {
      setActionError(err?.message || 'Failed to save annotated PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = async () => {
    if (pdfDoc) await destroyPdf(pdfDoc);
    setFile(null);
    setPdfDoc(null);
    setPageCount(0);
    setHistory([{}]);
    setHistoryIdx(0);
    setResultBytes(null);
    setActionError('');
    setFileError('');
    setPendingText(null);
  };

  const outName = useMemo(() => {
    const base = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
    return `${base}-annotated.pdf`;
  }, [file]);

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, outName)}
          onReset={handleReset}
          title="Annotations saved!"
        />
      </ToolLayout>
    );
  }

  return (
    <ToolLayout tool={tool}>
      {!file ? (
        <div className="space-y-4">
          <Dropzone
            accept="application/pdf,.pdf"
            multiple={false}
            onFiles={handleFile}
            label="Drop a PDF here or click to browse"
            hint="Highlight, draw, add shapes or text boxes directly in your browser"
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
          {processing && <Progress value={progress} label="Applying annotations..." />}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                Prev
              </button>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Page {currentPage} / {pageCount}
              </span>
              <button
                type="button"
                disabled={currentPage >= pageCount}
                onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                Next
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={!canUndo}
                onClick={() => setHistoryIdx((i) => Math.max(0, i - 1))}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                Undo
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={() => setHistoryIdx((i) => Math.min(history.length - 1, i + 1))}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                Redo
              </button>
              <select
                aria-label="Zoom level"
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                {[0.75, 1, 1.2, 1.5, 2].map((z) => (
                  <option key={z} value={z}>
                    {Math.round(z * 100)}%
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                New file
              </button>
              <button
                type="button"
                onClick={handleExport}
                disabled={processing || totalAnnotations === 0}
                className="rounded-xl bg-red-600 px-4 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
              >
                {processing ? 'Exporting...' : `Export PDF (${totalAnnotations})`}
              </button>
            </div>
          </div>

          {actionError && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {actionError}
            </p>
          )}

          <div className="flex flex-col gap-4 lg:flex-row">
            {/* Left Toolbar */}
            <aside className="flex shrink-0 flex-row flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:w-52 lg:flex-col dark:border-slate-800 dark:bg-slate-900">
              <div className="grid w-full grid-cols-4 gap-1.5 lg:grid-cols-2">
                {TOOLS_LIST.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTool(t.id);
                      if (t.id === 'highlight' && color === '#dc2626') {
                        setColor('#facc15');
                      }
                    }}
                    className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                      activeTool === t.id
                        ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="w-full space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Color
                  </label>
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="mt-1 h-8 w-full cursor-pointer rounded border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                {activeTool === 'text' ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Font size ({fontSize} pt)
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={48}
                      value={fontSize}
                      onChange={(e) => setFontSize(Number(e.target.value))}
                      className="mt-1 w-full accent-red-600"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Stroke ({strokeWidth} pt)
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={12}
                      value={strokeWidth}
                      onChange={(e) => setStrokeWidth(Number(e.target.value))}
                      className="mt-1 w-full accent-red-600"
                    />
                  </div>
                )}

                {(annotationsByPage[pageIdx]?.length || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      commitAnnotations((curr) => ({ ...curr, [pageIdx]: [] }))
                    }
                    className="w-full rounded-lg border border-red-200 px-2 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400"
                  >
                    Clear page annotations
                  </button>
                )}
              </div>
            </aside>

            {/* Page Viewer */}
            <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-slate-100 p-4 dark:border-slate-800 dark:bg-slate-950">
              {pendingText && (
                <form
                  onSubmit={submitPendingText}
                  className="mb-3 flex items-center gap-2 rounded-xl border border-slate-300 bg-white p-2.5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  <input
                    type="text"
                    autoFocus
                    value={pendingText.value}
                    onChange={(e) =>
                      setPendingText((p) => (p ? { ...p, value: e.target.value } : null))
                    }
                    placeholder="Type annotation text and press Enter..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Place
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingText(null)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700"
                  >
                    Cancel
                  </button>
                </form>
              )}

              <div className="flex justify-center">
                <canvas
                  ref={displayCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className={`touch-none rounded-lg bg-white shadow-md ${
                    activeTool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair'
                  }`}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
