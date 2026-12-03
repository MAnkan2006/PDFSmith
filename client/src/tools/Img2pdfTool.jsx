import { useEffect, useRef, useState } from 'react';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import PageGrid from '../components/PageGrid.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { imagesToPdf } from '../lib/pdf/images.js';
import { saveBytes } from '../lib/download.js';

function arrayMove(list, from, to) {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

export default function Img2pdfTool({ tool }) {
  const [images, setImages] = useState([]);
  const [pageSize, setPageSize] = useState('A4');
  const [orientation, setOrientation] = useState('auto');
  const [margin, setMargin] = useState(24);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const addMoreRef = useRef(null);
  const urlsRef = useRef(new Set());

  // Revoke all preview object URLs on unmount.
  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const addImages = (incoming) => {
    setError('');
    const next = incoming.map((f) => {
      const blob = new Blob([f.bytes], { type: f.type || 'image/png' });
      const previewUrl = URL.createObjectURL(blob);
      urlsRef.current.add(previewUrl);
      return {
        id: f.id,
        name: f.name,
        label: f.name,
        type: f.type,
        bytes: f.bytes,
        src: previewUrl,
        rotation: 0,
      };
    });
    setImages((prev) => [...prev, ...next]);
  };

  const handleAddMoreInput = async (e) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const raw = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (raw.length === 0) return;

    const prepared = await Promise.all(
      raw.map(async (file) => ({
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      }))
    );
    addImages(prepared);
  };

  const rotateImage = (id, delta) => {
    setImages((prev) =>
      prev.map((img) =>
        img.id === id ? { ...img, rotation: (((img.rotation + delta) % 360) + 360) % 360 } : img
      )
    );
  };

  const removeImage = (id) => {
    setImages((prev) => {
      const target = prev.find((img) => img.id === id);
      if (target?.src) {
        URL.revokeObjectURL(target.src);
        urlsRef.current.delete(target.src);
      }
      return prev.filter((img) => img.id !== id);
    });
  };

  const handleConvert = async () => {
    if (images.length === 0 || processing) return;
    setError('');
    setProcessing(true);
    setProgress(0);
    try {
      const pdfBytes = await imagesToPdf(
        images,
        { pageSize, orientation, margin },
        (r) => setProgress(r * 100)
      );
      setResultBytes(pdfBytes);
    } catch (err) {
      setError(err?.message || 'Failed to convert images to PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = () => {
    for (const url of urlsRef.current) {
      URL.revokeObjectURL(url);
    }
    urlsRef.current.clear();
    setImages([]);
    setResultBytes(null);
    setProgress(0);
    setError('');
  };

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename="images.pdf"
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, 'images.pdf')}
          onReset={handleReset}
          title="Images converted to PDF!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel =
    images.length > 0 ? (
      <div className="space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">PDF Page Options</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {images.length} {images.length === 1 ? 'image' : 'images'} queued. Drag cards to reorder.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Page size
          </label>
          <select
            value={pageSize}
            onChange={(e) => setPageSize(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          >
            <option value="A4">A4</option>
            <option value="Letter">US Letter</option>
            <option value="fit">Fit to image size</option>
          </select>
        </div>

        {pageSize !== 'fit' && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Orientation
            </label>
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="auto">Auto (match image)</option>
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Margin
          </label>
          <select
            value={margin}
            onChange={(e) => setMargin(Number(e.target.value))}
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          >
            <option value={0}>No margin (0 pt)</option>
            <option value={18}>Small (18 pt)</option>
            <option value={36}>Normal (36 pt)</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => addMoreRef.current?.click()}
          disabled={processing}
          className="w-full rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          + Add more images
        </button>

        {error && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={handleConvert}
          disabled={images.length === 0 || processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Converting...' : 'Convert to PDF'}
        </button>
      </div>
    ) : null;

  return (
    <ToolLayout tool={tool} options={optionsPanel}>
      <input
        ref={addMoreRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp"
        multiple
        className="hidden"
        onChange={handleAddMoreInput}
      />

      {images.length === 0 ? (
        <Dropzone
          accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp"
          multiple
          onFiles={addImages}
          label="Drop JPG, PNG, or WEBP images here"
          hint="Select one or more images (up to 100 MB each)"
        />
      ) : (
        <div className="space-y-4">
          {processing && <Progress value={progress} label="Creating PDF..." />}

          <PageGrid
            pages={images}
            onReorder={(from, to) => setImages((prev) => arrayMove(prev, from, to))}
            renderOverlay={(img) => (
              <>
                <button
                  type="button"
                  title="Rotate left"
                  aria-label={`Rotate ${img.name} left`}
                  onClick={() => rotateImage(img.id, -90)}
                  className="rounded-md bg-slate-900/80 px-1.5 py-1 text-[11px] font-bold text-white hover:bg-slate-900"
                >
                  ↺
                </button>
                <button
                  type="button"
                  title="Rotate right"
                  aria-label={`Rotate ${img.name} right`}
                  onClick={() => rotateImage(img.id, 90)}
                  className="rounded-md bg-slate-900/80 px-1.5 py-1 text-[11px] font-bold text-white hover:bg-slate-900"
                >
                  ↻
                </button>
                <button
                  type="button"
                  title="Remove image"
                  aria-label={`Remove ${img.name}`}
                  onClick={() => removeImage(img.id)}
                  className="rounded-md bg-red-600/90 px-1.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                >
                  ✕
                </button>
              </>
            )}
          />
        </div>
      )}
    </ToolLayout>
  );
}
