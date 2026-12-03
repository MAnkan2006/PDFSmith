import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import SignaturePad from 'signature_pad';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import {
  applySignatures,
  convertImageToSignaturePng,
  dataUrlToUint8Array,
  renderTypedSignaturePng,
  trimTransparentCanvas,
} from '../lib/pdf/sign.js';
import { saveBytes } from '../lib/download.js';

const STORAGE_KEY = 'pdfforge_saved_signatures';

const HANDWRITING_STYLES = [
  { id: 'script', name: 'Classic Script', css: 'italic 76px "Segoe Script", "Brush Script MT", cursive' },
  { id: 'calligraphy', name: 'Calligraphy', css: 'italic 74px "Lucida Handwriting", "Apple Chancery", cursive' },
  { id: 'flowing', name: 'Flowing Print', css: '82px "Gabriola", "Segoe Print", cursive' },
  { id: 'formal', name: 'Formal Serif', css: 'italic 68px "Georgia", "Palatino Linotype", serif' },
];

function loadSavedSignatures() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function SignTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  // Signature creator state
  const [creatorTab, setCreatorTab] = useState('draw'); // 'draw' | 'type' | 'upload'
  const [penColor, setPenColor] = useState('#0f172a');
  const [typedName, setTypedName] = useState('');
  const [typedStyleId, setTypedStyleId] = useState('script');
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [activeSig, setActiveSig] = useState(null); // { pngBytes, dataUrl, width, height }
  const [savedSigs, setSavedSigs] = useState(() => loadSavedSignatures());
  const [sigError, setSigError] = useState('');

  // Placements on PDF pages (visual bottom-left PDF coordinates)
  const [placements, setPlacements] = useState([]);
  const [includeDate, setIncludeDate] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const padCanvasRef = useRef(null);
  const sigPadRef = useRef(null);
  const pageCanvasRef = useRef(null);
  const metricsRef = useRef({ ptW: 595, ptH: 842, scale: 1 });
  const [canvasDims, setCanvasDims] = useState({ w: 560, h: 790 });
  const dragStateRef = useRef(null);

  useEffect(() => {
    return () => {
      destroyPdf(pdfDoc);
    };
  }, [pdfDoc]);

  // Initialize SignaturePad when Draw tab is active
  useEffect(() => {
    if (!file || creatorTab !== 'draw' || !padCanvasRef.current) return;
    const canvas = padCanvasRef.current;
    const pad = new SignaturePad(canvas, {
      penColor,
      minWidth: 1.5,
      maxWidth: 3.5,
    });
    sigPadRef.current = pad;
    return () => {
      pad.off();
      sigPadRef.current = null;
    };
  }, [file, creatorTab, penColor]);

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
      setPlacements([]);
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

      const canvas = pageCanvasRef.current;
      if (!canvas) return;
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;

      if (!cancelled) {
        metricsRef.current = { ptW: baseVp.width, ptH: baseVp.height, scale };
        setCanvasDims({ w: canvas.width, h: canvas.height });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage]);

  const useDrawnSignature = async () => {
    setSigError('');
    try {
      if (!sigPadRef.current || sigPadRef.current.isEmpty()) {
        throw new Error('Draw your signature in the box first.');
      }
      const sig = await trimTransparentCanvas(padCanvasRef.current);
      setActiveSig(sig);
    } catch (err) {
      setSigError(err.message);
    }
  };

  const useTypedSignature = async () => {
    setSigError('');
    try {
      const styleObj =
        HANDWRITING_STYLES.find((s) => s.id === typedStyleId) || HANDWRITING_STYLES[0];
      const sig = await renderTypedSignaturePng(typedName, styleObj.css, penColor);
      setActiveSig(sig);
    } catch (err) {
      setSigError(err.message);
    }
  };

  const handleUploadSignature = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    setSigError('');
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer());
      const sig = await convertImageToSignaturePng(bytes, picked.type, removeWhiteBg);
      setActiveSig(sig);
    } catch (err) {
      setSigError(err?.message || 'Could not process signature image.');
    }
  };

  const saveSigToBrowser = () => {
    if (!activeSig) return;
    const entry = {
      id: crypto.randomUUID(),
      dataUrl: activeSig.dataUrl,
      width: activeSig.width,
      height: activeSig.height,
    };
    const next = [entry, ...savedSigs].slice(0, 6);
    setSavedSigs(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const deleteSavedSig = (id) => {
    const next = savedSigs.filter((s) => s.id !== id);
    setSavedSigs(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const placeOnCurrentPage = () => {
    if (!activeSig) return;
    const { ptW, ptH } = metricsRef.current;
    const targetW = Math.min(180, ptW * 0.35);
    const targetH = targetW * (activeSig.height / activeSig.width);
    const dateStamp = includeDate ? new Date().toISOString().slice(0, 10) : '';

    setPlacements((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        pageIndex: currentPage - 1,
        x: Math.max(12, (ptW - targetW) / 2),
        y: Math.max(24, (ptH - targetH) / 2),
        width: targetW,
        height: targetH,
        aspect: activeSig.width / activeSig.height,
        dataUrl: activeSig.dataUrl,
        pngBytes: activeSig.pngBytes,
        dateStamp,
      },
    ]);
  };

  const startDragPlacement = (e, placement, mode) => {
    e.stopPropagation();
    e.preventDefault();
    dragStateRef.current = {
      id: placement.id,
      mode, // 'move' | 'resize'
      startX: e.clientX,
      startY: e.clientY,
      origX: placement.x,
      origY: placement.y,
      origW: placement.width,
      origH: placement.height,
      aspect: placement.aspect,
    };

    const container = pageCanvasRef.current;
    const rect = container?.getBoundingClientRect();
    const scaleX = rect ? canvasDims.w / rect.width : 1;
    const { scale, ptW, ptH } = metricsRef.current;

    const onMove = (ev) => {
      const st = dragStateRef.current;
      if (!st) return;
      const dxPt = ((ev.clientX - st.startX) * scaleX) / scale;
      const dyPt = ((ev.clientY - st.startY) * scaleX) / scale;

      setPlacements((prev) =>
        prev.map((item) => {
          if (item.id !== st.id) return item;
          if (st.mode === 'move') {
            return {
              ...item,
              x: Math.max(0, Math.min(ptW - item.width, st.origX + dxPt)),
              y: Math.max(0, Math.min(ptH - item.height, st.origY - dyPt)),
            };
          }
          const nextW = Math.max(40, Math.min(ptW - st.origX, st.origW + dxPt));
          const nextH = nextW / st.aspect;
          const deltaH = nextH - st.origH;
          return {
            ...item,
            width: nextW,
            height: nextH,
            y: Math.max(0, st.origY - deltaH),
          };
        })
      );
    };

    const onUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleApply = async () => {
    if (!file || placements.length === 0 || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);
    try {
      const bytes = await applySignatures(file.bytes, placements, (r) => setProgress(r * 100));
      setResultBytes(bytes);
    } catch (err) {
      setActionError(err?.message || 'Failed to sign PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = async () => {
    if (pdfDoc) await destroyPdf(pdfDoc);
    setFile(null);
    setPdfDoc(null);
    setPageCount(0);
    setPlacements([]);
    setResultBytes(null);
    setActionError('');
    setFileError('');
  };

  const outName = useMemo(() => {
    const base = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
    return `${base}-signed.pdf`;
  }, [file]);

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, outName)}
          onReset={handleReset}
          title="PDF signed!"
        />
      </ToolLayout>
    );
  }

  const currentPlacements = placements.filter((p) => p.pageIndex === currentPage - 1);
  const { ptH, scale } = metricsRef.current;

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {['draw', 'type', 'upload'].map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => {
              setCreatorTab(tab);
              setSigError('');
            }}
            className={`rounded-lg py-1.5 text-xs font-semibold capitalize transition ${
              creatorTab === tab
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {creatorTab === 'draw' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Ink color</span>
            <div className="flex gap-1.5">
              {['#0f172a', '#1d4ed8', '#dc2626'].map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => setPenColor(c)}
                  className={`h-5 w-5 rounded-full border-2 ${
                    penColor === c ? 'border-slate-900 dark:border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <canvas
            ref={padCanvasRef}
            width={320}
            height={140}
            className="w-full touch-none rounded-xl border border-slate-300 bg-white dark:border-slate-700"
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => sigPadRef.current?.clear()}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={useDrawnSignature}
              className="flex-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
            >
              Use signature
            </button>
          </div>
        </div>
      )}

      {creatorTab === 'type' && (
        <div className="space-y-2.5">
          <input
            type="text"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder="Type your full name"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <div className="grid grid-cols-2 gap-1.5">
            {HANDWRITING_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setTypedStyleId(st.id)}
                className={`rounded-lg border px-2 py-2 text-left text-xs transition ${
                  typedStyleId === st.id
                    ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <span className="block truncate text-[11px] font-semibold">{st.name}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={useTypedSignature}
            className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
          >
            Generate typed signature
          </button>
        </div>
      )}

      {creatorTab === 'upload' && (
        <div className="space-y-2.5">
          <input
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            onChange={handleUploadSignature}
            className="block w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200"
          />
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={removeWhiteBg}
              onChange={(e) => setRemoveWhiteBg(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
            />
            Remove white background automatically
          </label>
        </div>
      )}

      {sigError && (
        <p className="text-xs font-medium text-red-600 dark:text-red-400">{sigError}</p>
      )}

      {activeSig && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Active signature
            </span>
            <button
              type="button"
              onClick={saveSigToBrowser}
              className="text-[11px] font-semibold text-red-600 hover:underline dark:text-red-400"
            >
              Save in this browser
            </button>
          </div>
          <div className="flex h-14 items-center justify-center rounded-lg bg-white p-1 dark:bg-slate-900">
            <img src={activeSig.dataUrl} alt="Active signature" className="max-h-full object-contain" />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={includeDate}
              onChange={(e) => setIncludeDate(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-red-600"
            />
            Include today&apos;s date stamp
          </label>
          <button
            type="button"
            onClick={placeOnCurrentPage}
            className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
          >
            + Place on Page {currentPage}
          </button>
        </div>
      )}

      {savedSigs.length > 0 && (
        <div className="space-y-1.5 border-t border-slate-200 pt-3 dark:border-slate-800">
          <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Saved in this browser
          </span>
          <div className="grid grid-cols-2 gap-2">
            {savedSigs.map((s) => (
              <div
                key={s.id}
                className="group relative flex h-12 items-center justify-center rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-950"
              >
                <button
                  type="button"
                  onClick={() =>
                    setActiveSig({
                      dataUrl: s.dataUrl,
                      width: s.width,
                      height: s.height,
                      pngBytes: dataUrlToUint8Array(s.dataUrl),
                    })
                  }
                  className="h-full w-full"
                >
                  <img src={s.dataUrl} alt="Saved signature" className="mx-auto max-h-full object-contain" />
                </button>
                <button
                  type="button"
                  aria-label="Delete saved signature"
                  onClick={() => deleteSavedSig(s.id)}
                  className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] text-white group-hover:flex"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {actionError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {actionError}
        </p>
      )}

      <div className="flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={handleApply}
          disabled={placements.length === 0 || processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Signing...' : `Apply & Download (${placements.length})`}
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
            hint="Draw, type, or upload your signature and place it anywhere"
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
          {processing && <Progress value={progress} label="Embedding signatures..." />}

          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              Page {currentPage} of {pageCount} • Drag placed signatures to move or resize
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
            <div
              className="relative inline-block shadow-md"
              style={{ width: canvasDims.w, height: canvasDims.h }}
            >
              <canvas ref={pageCanvasRef} className="block rounded-lg bg-white" />

              {currentPlacements.map((p) => {
                const leftPx = p.x * scale;
                const topPx = (ptH - p.y - p.height) * scale;
                const widthPx = p.width * scale;
                const heightPx = p.height * scale;
                return (
                  <div
                    key={p.id}
                    onPointerDown={(e) => startDragPlacement(e, p, 'move')}
                    style={{
                      left: leftPx,
                      top: topPx,
                      width: widthPx,
                      height: heightPx,
                    }}
                    className="group absolute cursor-move select-none rounded border-2 border-dashed border-red-500 bg-white/10"
                  >
                    <img
                      src={p.dataUrl}
                      alt="Placed signature"
                      draggable={false}
                      className="h-full w-full object-contain"
                    />
                    {p.dateStamp && (
                      <span className="pointer-events-none absolute -bottom-4 left-0 text-[10px] font-medium text-slate-700">
                        {p.dateStamp}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label="Remove placed signature"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() =>
                        setPlacements((prev) => prev.filter((item) => item.id !== p.id))
                      }
                      className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[11px] font-bold text-white shadow"
                    >
                      ×
                    </button>
                    <div
                      onPointerDown={(e) => startDragPlacement(e, p, 'resize')}
                      title="Drag to resize"
                      className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border-2 border-red-600 bg-white"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
