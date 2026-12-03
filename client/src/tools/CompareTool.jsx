import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { diffLines, extractPageLines, renderDifferenceOverlay } from '../lib/pdf/compare.js';

const VIEWS = [
  { id: 'side', label: 'Side by side' },
  { id: 'overlay', label: 'Difference overlay' },
  { id: 'text', label: 'Text diff' },
];

export default function CompareTool({ tool }) {
  const [docA, setDocA] = useState(null); // { file, pdf, pageCount }
  const [docB, setDocB] = useState(null);
  const [errA, setErrA] = useState('');
  const [errB, setErrB] = useState('');

  const [view, setView] = useState('side');
  const [currentPage, setCurrentPage] = useState(1);
  const [diffItems, setDiffItems] = useState([]);
  const [rendering, setRendering] = useState(false);

  const canvasARef = useRef(null);
  const canvasBRef = useRef(null);
  const overlayCanvasRef = useRef(null);

  useEffect(() => {
    return () => {
      destroyPdf(docA?.pdf);
      destroyPdf(docB?.pdf);
    };
  }, [docA, docB]);

  const loadSlot = async (incoming, slot) => {
    const next = incoming[0];
    if (!next) return;
    const setErr = slot === 'A' ? setErrA : setErrB;
    const prevDoc = slot === 'A' ? docA : docB;
    const setDoc = slot === 'A' ? setDocA : setDocB;

    setErr('');
    if (prevDoc?.pdf) await destroyPdf(prevDoc.pdf);

    try {
      const checkDoc = await PDFDocument.load(next.bytes, { ignoreEncryption: false });
      const pdf = await loadPdf(next.bytes);
      setDoc({ file: next, pdf, pageCount: checkDoc.getPageCount() });
      setCurrentPage(1);
    } catch (err) {
      const encrypted =
        err?.name === 'EncryptedPDFError' ||
        err?.name === 'PasswordException' ||
        /encrypt|password/i.test(err?.message || '');
      setErr(
        encrypted
          ? 'This PDF is password-protected. Unlock it first.'
          : 'Could not read this PDF.'
      );
      setDoc(null);
    }
  };

  const maxPages = useMemo(
    () => Math.max(docA?.pageCount || 0, docB?.pageCount || 0),
    [docA, docB]
  );

  // Render active comparison view whenever documents, currentPage, or view change.
  useEffect(() => {
    if (!docA?.pdf || !docB?.pdf) return;
    let cancelled = false;
    setRendering(true);

    (async () => {
      try {
        if (view === 'side') {
          const renderSide = async (pdf, canvas) => {
            if (!canvas) return;
            if (currentPage > pdf.numPages) {
              canvas.width = 400;
              canvas.height = 540;
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#f8fafc';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.fillStyle = '#94a3b8';
              ctx.font = '14px sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText('No page at this index', canvas.width / 2, canvas.height / 2);
              return;
            }
            const page = await pdf.getPage(currentPage);
            if (cancelled) return;
            const baseVp = page.getViewport({ scale: 1 });
            const scale = 480 / baseVp.width;
            const vp = page.getViewport({ scale });
            canvas.width = Math.max(1, Math.floor(vp.width));
            canvas.height = Math.max(1, Math.floor(vp.height));
            await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
          };

          await Promise.all([
            renderSide(docA.pdf, canvasARef.current),
            renderSide(docB.pdf, canvasBRef.current),
          ]);
        } else if (view === 'overlay' && overlayCanvasRef.current) {
          await renderDifferenceOverlay(
            docA.pdf,
            docB.pdf,
            currentPage,
            overlayCanvasRef.current,
            660
          );
        } else if (view === 'text') {
          const [linesA, linesB] = await Promise.all([
            extractPageLines(docA.pdf, currentPage),
            extractPageLines(docB.pdf, currentPage),
          ]);
          if (!cancelled) {
            setDiffItems(diffLines(linesA, linesB));
          }
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [docA, docB, currentPage, view]);

  const handleReset = async () => {
    await destroyPdf(docA?.pdf);
    await destroyPdf(docB?.pdf);
    setDocA(null);
    setDocB(null);
    setErrA('');
    setErrB('');
    setDiffItems([]);
    setCurrentPage(1);
  };

  const diffStats = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const d of diffItems) {
      if (d.type === 'add') added++;
      if (d.type === 'remove') removed++;
    }
    return { added, removed };
  }, [diffItems]);

  return (
    <ToolLayout tool={tool}>
      {!docA || !docB ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Original PDF (Document A)
            </h2>
            {docA ? (
              <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{docA.file.name}</p>
                  <p className="text-xs text-slate-500">{docA.pageCount} pages</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    destroyPdf(docA.pdf);
                    setDocA(null);
                  }}
                  className="text-xs font-semibold text-red-600 hover:underline"
                >
                  Replace
                </button>
              </div>
            ) : (
              <Dropzone
                accept="application/pdf,.pdf"
                multiple={false}
                onFiles={(inc) => loadSlot(inc, 'A')}
                label="Drop Document A"
              />
            )}
            {errA && (
              <p className="text-xs font-medium text-red-600">
                {errA} <Link to="/unlock" className="underline">Unlock &rarr;</Link>
              </p>
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Modified PDF (Document B)
            </h2>
            {docB ? (
              <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{docB.file.name}</p>
                  <p className="text-xs text-slate-500">{docB.pageCount} pages</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    destroyPdf(docB.pdf);
                    setDocB(null);
                  }}
                  className="text-xs font-semibold text-red-600 hover:underline"
                >
                  Replace
                </button>
              </div>
            ) : (
              <Dropzone
                accept="application/pdf,.pdf"
                multiple={false}
                onFiles={(inc) => loadSlot(inc, 'B')}
                label="Drop Document B"
              />
            )}
            {errB && (
              <p className="text-xs font-medium text-red-600">
                {errB} <Link to="/unlock" className="underline">Unlock &rarr;</Link>
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setView(v.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    view === v.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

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
                Page {currentPage} of {maxPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= maxPages}
                onClick={() => setCurrentPage((p) => Math.min(maxPages, p + 1))}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                Next
              </button>
            </div>

            <button
              type="button"
              onClick={handleReset}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Compare new files
            </button>
          </div>

          {rendering && (
            <p className="text-xs text-slate-500 dark:text-slate-400">Rendering comparison...</p>
          )}

          {view === 'side' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-slate-100 p-3 dark:border-slate-800 dark:bg-slate-950">
                <p className="mb-2 truncate text-xs font-bold text-slate-700 dark:text-slate-300">
                  A: {docA.file.name} ({docA.pageCount}p)
                </p>
                <canvas ref={canvasARef} className="mx-auto max-w-full rounded-lg bg-white shadow" />
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-100 p-3 dark:border-slate-800 dark:bg-slate-950">
                <p className="mb-2 truncate text-xs font-bold text-slate-700 dark:text-slate-300">
                  B: {docB.file.name} ({docB.pageCount}p)
                </p>
                <canvas ref={canvasBRef} className="mx-auto max-w-full rounded-lg bg-white shadow" />
              </div>
            </div>
          )}

          {view === 'overlay' && (
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-100 p-4 text-center dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Identical areas render black; visual differences appear highlighted.
              </p>
              <canvas
                ref={overlayCanvasRef}
                className="mx-auto max-w-full rounded-lg bg-black shadow-md"
              />
            </div>
          )}

          {view === 'text' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center gap-4 text-xs font-semibold">
                <span className="text-emerald-600 dark:text-emerald-400">
                  + {diffStats.added} added
                </span>
                <span className="text-red-600 dark:text-red-400">
                  - {diffStats.removed} removed
                </span>
              </div>
              {diffItems.length === 0 ? (
                <p className="text-xs text-slate-500">No extractable text on this page.</p>
              ) : (
                <div className="max-h-[540px] space-y-1 overflow-auto font-mono text-xs">
                  {diffItems.map((line, idx) => (
                    <div
                      key={idx}
                      className={`rounded px-2 py-1 ${
                        line.type === 'add'
                          ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                          : line.type === 'remove'
                            ? 'bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="mr-2 inline-block w-3 font-bold">
                        {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                      </span>
                      {line.text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </ToolLayout>
  );
}
