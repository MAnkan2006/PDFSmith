import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { applyRedactions, findTextRedactionBoxes } from '../lib/pdf/redact.js';
import { saveBytes } from '../lib/download.js';

export default function RedactTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [boxesByPage, setBoxesByPage] = useState({});
  const [draftBox, setDraftBox] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [searchStatus, setSearchStatus] = useState('');
  const [searching, setSearching] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const displayCanvasRef = useRef(null);
  const baseCanvasRef = useRef(null);
  const metricsRef = useRef({ ptW: 595, ptH: 842, scale: 1 });
  const drawingRef = useRef(false);
  const [renderTick, setRenderTick] = useState(0);

  const pageIdx = currentPage - 1;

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
    setSearchStatus('');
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
      setBoxesByPage({});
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
      const page = await pdfDoc.getPage(currentPage);
      if (cancelled) return;
      const baseVp = page.getViewport({ scale: 1 });
      const scale = 600 / baseVp.width;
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
  }, [pdfDoc, currentPage]);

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
    const boxes = [...(boxesByPage[pageIdx] || []), ...(draftBox ? [draftBox] : [])];

    ctx.save();
    for (const box of boxes) {
      const minX = Math.min(box.x, box.x + box.w);
      const minY = Math.min(box.y, box.y + box.h);
      const absW = Math.abs(box.w);
      const absH = Math.abs(box.h);
      const cx = minX * scale;
      const cy = (ptH - minY - absH) * scale;
      const cw = absW * scale;
      const ch = absH * scale;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.88)';
      ctx.fillRect(cx, cy, cw, ch);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, cy, cw, ch);
    }
    ctx.restore();
  }, [renderTick, boxesByPage, pageIdx, draftBox]);

  const toPdfPoint = (e) => {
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

  const handlePointerDown = (e) => {
    const { vx, vy } = toPdfPoint(e);
    drawingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraftBox({
      id: crypto.randomUUID(),
      x: vx,
      y: vy,
      w: 0,
      h: 0,
      source: 'manual',
    });
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current) return;
    const { vx, vy } = toPdfPoint(e);
    setDraftBox((prev) => (prev ? { ...prev, w: vx - prev.x, h: vy - prev.y } : null));
  };

  const handlePointerUp = (e) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (draftBox) {
      const absW = Math.abs(draftBox.w);
      const absH = Math.abs(draftBox.h);
      if (absW >= 4 && absH >= 4) {
        const normalized = {
          id: draftBox.id,
          x: Math.min(draftBox.x, draftBox.x + draftBox.w),
          y: Math.min(draftBox.y, draftBox.y + draftBox.h),
          w: absW,
          h: absH,
          source: 'manual',
        };
        setBoxesByPage((prev) => ({
          ...prev,
          [pageIdx]: [...(prev[pageIdx] || []), normalized],
        }));
      } else {
        // Treat small click as removing an overlapping redaction box.
        const clickX = draftBox.x;
        const clickY = draftBox.y;
        setBoxesByPage((prev) => {
          const list = prev[pageIdx] || [];
          const nextList = list.filter(
            (b) =>
              !(
                clickX >= b.x &&
                clickX <= b.x + b.w &&
                clickY >= b.y &&
                clickY <= b.y + b.h
              )
          );
          if (nextList.length === list.length) return prev;
          return { ...prev, [pageIdx]: nextList };
        });
      }
      setDraftBox(null);
    }
  };

  const handleFindAndMark = async (e) => {
    e.preventDefault();
    if (!pdfDoc || !searchQuery.trim() || searching) return;
    setSearching(true);
    setSearchStatus('');
    try {
      const found = await findTextRedactionBoxes(pdfDoc, searchQuery, caseSensitive);
      const foundPages = Object.keys(found);
      const totalFound = foundPages.reduce((sum, k) => sum + found[k].length, 0);

      if (totalFound === 0) {
        setSearchStatus(`No matches found for "${searchQuery.trim()}".`);
        return;
      }

      setBoxesByPage((prev) => {
        const next = { ...prev };
        for (const pIdx of foundPages) {
          next[pIdx] = [...(next[pIdx] || []), ...found[pIdx]];
        }
        return next;
      });
      setCurrentPage(Number(foundPages[0]) + 1);
      setSearchStatus(
        `Marked ${totalFound} ${totalFound === 1 ? 'match' : 'matches'} across ${foundPages.length} ${
          foundPages.length === 1 ? 'page' : 'pages'
        }.`
      );
    } catch (err) {
      setSearchStatus(err?.message || 'Text search failed.');
    } finally {
      setSearching(false);
    }
  };

  const totalBoxes = useMemo(
    () => Object.values(boxesByPage).reduce((sum, list) => sum + list.length, 0),
    [boxesByPage]
  );

  const redactedPageCount = useMemo(
    () => Object.values(boxesByPage).filter((list) => list.length > 0).length,
    [boxesByPage]
  );

  const handleApply = async () => {
    if (!file || totalBoxes === 0 || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);
    try {
      const bytes = await applyRedactions(file.bytes, boxesByPage, (r) => setProgress(r * 100));
      setResultBytes(bytes);
    } catch (err) {
      setActionError(err?.message || 'Failed to apply redactions.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = async () => {
    if (pdfDoc) await destroyPdf(pdfDoc);
    setFile(null);
    setPdfDoc(null);
    setPageCount(0);
    setBoxesByPage({});
    setSearchQuery('');
    setSearchStatus('');
    setResultBytes(null);
    setActionError('');
    setFileError('');
  };

  const outName = useMemo(() => {
    const base = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
    return `${base}-redacted.pdf`;
  }, [file]);

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, outName)}
          onReset={handleReset}
          title="PDF permanently redacted!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
        <strong>Permanent redaction:</strong> Redacted pages are rasterized at 200 DPI into images so
        hidden text cannot be selected or recovered. Non-redacted pages remain vector.
      </div>

      <form onSubmit={handleFindAndMark} className="space-y-2.5">
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Find &amp; mark text
        </label>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Word or phrase to redact..."
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <input
            type="checkbox"
            checked={caseSensitive}
            onChange={(e) => setCaseSensitive(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-red-600"
          />
          Case sensitive
        </label>
        <button
          type="submit"
          disabled={!searchQuery.trim() || searching}
          className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900"
        >
          {searching ? 'Searching...' : 'Mark all matches'}
        </button>
        {searchStatus && (
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{searchStatus}</p>
        )}
      </form>

      <div className="space-y-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
        <div className="flex justify-between text-slate-600 dark:text-slate-300">
          <span>Marked redactions</span>
          <span className="font-bold">
            {totalBoxes} ({redactedPageCount} {redactedPageCount === 1 ? 'page' : 'pages'})
          </span>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Drag on the page to draw a box. Click inside a box to remove it.
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={(boxesByPage[pageIdx]?.length || 0) === 0}
            onClick={() => setBoxesByPage((prev) => ({ ...prev, [pageIdx]: [] }))}
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
          >
            Clear page
          </button>
          <button
            type="button"
            disabled={totalBoxes === 0}
            onClick={() => setBoxesByPage({})}
            className="flex-1 rounded-lg border border-red-200 px-2.5 py-1.5 font-semibold text-red-600 disabled:opacity-40 dark:border-red-900/50 dark:text-red-400"
          >
            Clear all
          </button>
        </div>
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
          disabled={totalBoxes === 0 || processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Redacting...' : `Apply Permanent Redaction (${totalBoxes})`}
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
            hint="Draw redaction boxes or search text to permanently black out content"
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
          {processing && <Progress value={progress} label="Rasterizing and redacting pages..." />}

          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              Page {currentPage} of {pageCount} ({boxesByPage[pageIdx]?.length || 0} boxes on this page)
            </span>
            {pageCount > 1 && (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-slate-300 px-2 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={currentPage >= pageCount}
                  onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
                  className="rounded border border-slate-300 px-2 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
                >
                  Next
                </button>
              </div>
            )}
          </div>

          <div className="flex justify-center overflow-auto rounded-2xl border border-slate-200 bg-slate-100 p-4 dark:border-slate-800 dark:bg-slate-950">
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
