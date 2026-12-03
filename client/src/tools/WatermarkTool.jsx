import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { addImageWatermark, addTextWatermark } from '../lib/pdf/watermark.js';
import { saveBytes } from '../lib/download.js';

const POSITIONS = [
  { id: 'center', label: 'Center' },
  { id: 'tile', label: 'Tiled' },
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

export default function WatermarkTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [mode, setMode] = useState('text'); // 'text' | 'image'
  const [text, setText] = useState('CONFIDENTIAL');
  const [size, setSize] = useState(48);
  const [opacity, setOpacity] = useState(0.25);
  const [rotation, setRotation] = useState(45);
  const [color, setColor] = useState('#dc2626');
  const [position, setPosition] = useState('center');
  const [pagesSpec, setPagesSpec] = useState('all');

  const [wmImage, setWmImage] = useState(null); // { bytes, type, name, bitmap }
  const [imgScale, setImgScale] = useState(0.4);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const displayCanvasRef = useRef(null);
  const baseCanvasRef = useRef(null);
  const pageMetricsRef = useRef({ ptW: 595, ptH: 842, scale: 1 });
  const [renderTick, setRenderTick] = useState(0);

  useEffect(() => {
    return () => {
      destroyPdf(pdfDoc);
      wmImage?.bitmap?.close?.();
    };
  }, [pdfDoc, wmImage]);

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

  // Render the selected PDF page onto an offscreen base canvas whenever pdfDoc or previewPage changes.
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;

    (async () => {
      const page = await pdfDoc.getPage(previewPage);
      if (cancelled) return;
      const baseVp = page.getViewport({ scale: 1 });
      const targetWidth = 560;
      const scale = targetWidth / baseVp.width;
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
      pageMetricsRef.current = { ptW: baseVp.width, ptH: baseVp.height, scale };
      setRenderTick((t) => t + 1);
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, previewPage]);

  // Draw live watermark preview overlay onto the visible canvas whenever options or base page update.
  useEffect(() => {
    const display = displayCanvasRef.current;
    const base = baseCanvasRef.current;
    if (!display || !base || base.width === 0) return;

    display.width = base.width;
    display.height = base.height;
    const ctx = display.getContext('2d');
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(base, 0, 0);

    const { scale } = pageMetricsRef.current;
    const w = display.width;
    const h = display.height;
    const margin = 36 * scale;
    const rad = (-rotation * Math.PI) / 180; // PDF CCW rotation -> Canvas CW negation

    const anchorCenter = (pos, boxW, boxH) => {
      switch (pos) {
        case 'top-left':
          return { cx: margin + boxW / 2, cy: margin + boxH / 2 };
        case 'top-right':
          return { cx: w - margin - boxW / 2, cy: margin + boxH / 2 };
        case 'bottom-left':
          return { cx: margin + boxW / 2, cy: h - margin - boxH / 2 };
        case 'bottom-right':
          return { cx: w - margin - boxW / 2, cy: h - margin - boxH / 2 };
        case 'center':
        default:
          return { cx: w / 2, cy: h / 2 };
      }
    };

    ctx.save();
    ctx.globalAlpha = opacity;

    if (mode === 'text' && text.trim()) {
      const fontPx = size * scale;
      ctx.font = `bold ${fontPx}px Helvetica, Arial, sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const measuredW = ctx.measureText(text).width;

      const drawTextAt = (cx, cy) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);
        ctx.fillText(text, 0, 0);
        ctx.restore();
      };

      if (position === 'tile') {
        const stepX = Math.max(measuredW + 60 * scale, w / 3);
        const stepY = Math.max(fontPx + 90 * scale, h / 4);
        for (let cy = stepY / 2; cy < h; cy += stepY) {
          for (let cx = stepX / 2; cx < w; cx += stepX) {
            drawTextAt(cx, cy);
          }
        }
      } else {
        const { cx, cy } = anchorCenter(position, measuredW, fontPx);
        drawTextAt(cx, cy);
      }
    } else if (mode === 'image' && wmImage?.bitmap) {
      const drawW = w * imgScale;
      const drawH = drawW * (wmImage.bitmap.height / wmImage.bitmap.width);
      const drawImgAt = (cx, cy) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);
        ctx.drawImage(wmImage.bitmap, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      };

      if (position === 'tile') {
        const stepX = Math.max(drawW + 40 * scale, w / 2);
        const stepY = Math.max(drawH + 40 * scale, h / 3);
        for (let cy = stepY / 2; cy < h; cy += stepY) {
          for (let cx = stepX / 2; cx < w; cx += stepX) {
            drawImgAt(cx, cy);
          }
        }
      } else {
        const { cx, cy } = anchorCenter(position, drawW, drawH);
        drawImgAt(cx, cy);
      }
    }

    ctx.restore();
  }, [renderTick, mode, text, size, opacity, rotation, color, position, wmImage, imgScale]);

  const handleWatermarkImagePick = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    const bytes = new Uint8Array(await picked.arrayBuffer());
    const blob = new Blob([bytes], { type: picked.type || 'image/png' });
    const bitmap = await createImageBitmap(blob);
    wmImage?.bitmap?.close?.();
    setWmImage({ bytes, type: picked.type, name: picked.name, bitmap });
  };

  const handleApply = async () => {
    if (!file || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);
    try {
      const bytes =
        mode === 'text'
          ? await addTextWatermark(
              file.bytes,
              { text, size, opacity, rotation, color, pages: pagesSpec, position },
              (r) => setProgress(r * 100)
            )
          : await addImageWatermark(
              file.bytes,
              {
                imageBytes: wmImage?.bytes,
                imageType: wmImage?.type,
                scale: imgScale,
                opacity,
                rotation,
                pages: pagesSpec,
                position: position === 'tile' ? 'center' : position,
              },
              (r) => setProgress(r * 100)
            );
      setResultBytes(bytes);
    } catch (err) {
      setActionError(err?.message || 'Failed to apply watermark.');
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
    return `${base}-watermarked.pdf`;
  }, [file]);

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, outName)}
          onReset={handleReset}
          title="Watermark added!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {['text', 'image'].map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`rounded-lg py-1.5 text-xs font-semibold capitalize transition ${
              mode === m
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {m} watermark
          </button>
        ))}
      </div>

      {mode === 'text' ? (
        <>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Text
            </label>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Font size ({size} pt)
              </label>
              <input
                type="range"
                min={14}
                max={120}
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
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
        </>
      ) : (
        <div className="space-y-3">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Watermark image (PNG or JPG)
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              onChange={handleWatermarkImagePick}
              className="mt-1.5 block w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200 dark:file:bg-slate-800 dark:file:text-slate-200"
            />
          </label>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Width ({Math.round(imgScale * 100)}% of page)
            </label>
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={imgScale}
              onChange={(e) => setImgScale(Number(e.target.value))}
              className="mt-1.5 w-full accent-red-600"
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Opacity ({Math.round(opacity * 100)}%)
          </label>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="mt-1.5 w-full accent-red-600"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Rotation ({rotation}°)
          </label>
          <input
            type="range"
            min={-180}
            max={180}
            step={5}
            value={rotation}
            onChange={(e) => setRotation(Number(e.target.value))}
            className="mt-1.5 w-full accent-red-600"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Position
        </label>
        <select
          value={position}
          onChange={(e) => setPosition(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        >
          {POSITIONS.filter((p) => mode === 'text' || p.id !== 'tile').map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Pages (&ldquo;all&rdquo; or e.g. 1-3, 5)
        </label>
        <input
          type="text"
          value={pagesSpec}
          onChange={(e) => setPagesSpec(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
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
          disabled={processing || (mode === 'image' && !wmImage)}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Applying...' : 'Add Watermark'}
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
            hint="Stamp a customizable text or image watermark with live preview"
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
          {processing && <Progress value={progress} label="Applying watermark..." />}
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              Live preview (Page {previewPage} of {pageCount})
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
