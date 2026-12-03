import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import PageGrid from '../components/PageGrid.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { pdfToImages } from '../lib/pdf/images.js';
import { saveBytes, zipAndSave } from '../lib/download.js';

const DPI_OPTIONS = [
  { dpi: 72, label: '72 DPI (Screen / Fast)', scale: 1 },
  { dpi: 150, label: '150 DPI (Balanced)', scale: 150 / 72 },
  { dpi: 300, label: '300 DPI (High / Print)', scale: 300 / 72 },
];

export default function Pdf2imgTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [format, setFormat] = useState('png');
  const [dpi, setDpi] = useState(150);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [output, setOutput] = useState(null);

  useEffect(() => {
    return () => {
      destroyPdf(pdfDoc);
    };
  }, [pdfDoc]);

  const baseName = useMemo(() => {
    if (!file?.name) return 'document';
    return file.name.replace(/\.pdf$/i, '') || 'document';
  }, [file]);

  const pages = useMemo(
    () =>
      Array.from({ length: pageCount }, (_, i) => ({
        id: `page-${i + 1}`,
        pageNumber: i + 1,
        label: `Page ${i + 1}`,
      })),
    [pageCount]
  );

  const handleFile = async (incoming) => {
    const next = incoming[0];
    if (!next) return;

    setFileError('');
    setActionError('');
    setIsEncrypted(false);
    setOutput(null);

    if (pdfDoc) {
      await destroyPdf(pdfDoc);
      setPdfDoc(null);
    }

    try {
      const checkDoc = await PDFDocument.load(next.bytes, { ignoreEncryption: false });
      const count = checkDoc.getPageCount();
      const loadedPdf = await loadPdf(next.bytes);
      setFile(next);
      setPdfDoc(loadedPdf);
      setPageCount(count);
      setSelectedIds(new Set());
    } catch (err) {
      const encrypted =
        err?.name === 'EncryptedPDFError' ||
        err?.name === 'PasswordException' ||
        /encrypt|password/i.test(err?.message || '');
      setIsEncrypted(encrypted);
      setFileError(
        encrypted
          ? 'This PDF is password-protected.'
          : 'Could not read this PDF (it may be corrupted).'
      );
      setFile(null);
      setPageCount(0);
    }
  };

  const toggleSelect = (page) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(page.id)) next.delete(page.id);
      else next.add(page.id);
      return next;
    });
  };

  const targetPageNumbers = useMemo(() => {
    if (selectedIds.size === 0) return null; // Export all pages when none specifically selected.
    return pages.filter((p) => selectedIds.has(p.id)).map((p) => p.pageNumber);
  }, [pages, selectedIds]);

  const handleExport = async () => {
    if (!file || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);

    try {
      const dpiEntry = DPI_OPTIONS.find((d) => d.dpi === dpi) || DPI_OPTIONS[1];
      const rendered = await pdfToImages(
        file.bytes,
        {
          format,
          scale: dpiEntry.scale,
          pages: targetPageNumbers,
          baseName,
        },
        (r) => setProgress(r * 100)
      );

      if (rendered.length === 1) {
        const single = rendered[0];
        setOutput({
          kind: 'single',
          name: single.name,
          size: single.blob.size,
          blob: single.blob,
          mime: single.blob.type,
        });
      } else {
        const totalSize = rendered.reduce((sum, item) => sum + item.blob.size, 0);
        setOutput({
          kind: 'zip',
          name: `${baseName}-images.zip`,
          size: totalSize,
          files: rendered,
        });
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to render PDF pages.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = async () => {
    if (!output) return;
    if (output.kind === 'single') {
      saveBytes(output.blob, output.name, output.mime);
    } else {
      await zipAndSave(output.files, output.name);
    }
  };

  const handleReset = async () => {
    if (pdfDoc) await destroyPdf(pdfDoc);
    setFile(null);
    setPdfDoc(null);
    setPageCount(0);
    setSelectedIds(new Set());
    setOutput(null);
    setActionError('');
    setFileError('');
  };

  if (output) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={output.name}
          size={output.size}
          onDownload={handleDownload}
          onReset={handleReset}
          title={
            output.kind === 'zip'
              ? `Exported ${output.files.length} images!`
              : 'Image exported!'
          }
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div>
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {selectedIds.size > 0
            ? `Exporting ${selectedIds.size} selected of ${pageCount} pages`
            : `Exporting all ${pageCount} pages`}
        </p>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Image format
        </label>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {['png', 'jpeg'].map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormat(fmt)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold uppercase transition ${
                format === fmt
                  ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {fmt === 'jpeg' ? 'JPG' : 'PNG'}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Quality (DPI)
        </label>
        <select
          value={dpi}
          onChange={(e) => setDpi(Number(e.target.value))}
          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        >
          {DPI_OPTIONS.map((opt) => (
            <option key={opt.dpi} value={opt.dpi}>
              {opt.label}
            </option>
          ))}
        </select>
        {dpi === 300 && pageCount > 30 && (
          <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
            300 DPI on {pageCount} pages may take a while in the browser.
          </p>
        )}
      </div>

      {selectedIds.size > 0 && (
        <button
          type="button"
          onClick={() => setSelectedIds(new Set())}
          className="text-xs font-semibold text-slate-500 hover:underline dark:text-slate-400"
        >
          Clear page selection (export all)
        </button>
      )}

      {actionError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {actionError}
        </p>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          onClick={handleExport}
          disabled={processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Rendering...' : 'Convert to Images'}
        </button>
        <button
          type="button"
          onClick={handleReset}
          disabled={processing}
          className="w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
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
            hint="Export every page or selected pages as PNG or JPG"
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
          {processing && <Progress value={progress} label="Rendering pages..." />}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Optional: click specific pages to export only those, or leave unselected to export all.
          </p>
          <PageGrid
            pages={pages}
            pdf={pdfDoc}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
          />
        </div>
      )}
    </ToolLayout>
  );
}
