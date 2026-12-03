import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import PageGrid from '../components/PageGrid.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import {
  extractPages,
  parseRanges,
  splitByRanges,
  splitEveryN,
} from '../lib/pdf/split.js';
import { saveBytes, zipAndSave } from '../lib/download.js';

const MODES = [
  { id: 'range', label: 'By range' },
  { id: 'every', label: 'Every N pages' },
  { id: 'pick', label: 'Pick pages' },
];

export default function SplitTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [mode, setMode] = useState('range');
  const [rangeText, setRangeText] = useState('1-1');
  const [mergeRanges, setMergeRanges] = useState(false);
  const [everyN, setEveryN] = useState(1);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [output, setOutput] = useState(null); // { kind: 'single'|'zip', name, size, bytes?, files? }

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
      setRangeText(count > 1 ? `1-${Math.min(2, count)}` : '1');
      setEveryN(1);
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

  const rangeValidation = useMemo(() => {
    if (mode !== 'range' || pageCount < 1) return { valid: false, ranges: [], error: '' };
    try {
      const ranges = parseRanges(rangeText, pageCount);
      return { valid: true, ranges, error: '' };
    } catch (err) {
      return { valid: false, ranges: [], error: err.message };
    }
  }, [mode, rangeText, pageCount]);

  const selectedIndices = useMemo(() => {
    return pages
      .map((p, idx) => (selectedIds.has(p.id) ? idx : -1))
      .filter((idx) => idx !== -1);
  }, [pages, selectedIds]);

  const toggleSelect = (page) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(page.id)) {
        next.delete(page.id);
      } else {
        next.add(page.id);
      }
      return next;
    });
  };

  const canSplit = useMemo(() => {
    if (!file || pageCount < 1 || processing) return false;
    if (mode === 'range') return rangeValidation.valid;
    if (mode === 'every') return Number.isInteger(Number(everyN)) && Number(everyN) >= 1;
    if (mode === 'pick') return selectedIndices.length > 0;
    return false;
  }, [file, pageCount, processing, mode, rangeValidation.valid, everyN, selectedIndices.length]);

  const handleSplit = async () => {
    if (!canSplit) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);

    try {
      if (mode === 'range') {
        const ranges = rangeValidation.ranges;
        if (mergeRanges) {
          const flat = ranges.flat();
          const bytes = await extractPages(file.bytes, flat);
          setOutput({
            kind: 'single',
            name: `${baseName}-split.pdf`,
            size: bytes.byteLength,
            bytes,
          });
        } else {
          const files = await splitByRanges(file.bytes, ranges, baseName, (r) =>
            setProgress(r * 100)
          );
          if (files.length === 1) {
            setOutput({
              kind: 'single',
              name: files[0].name,
              size: files[0].bytes.byteLength,
              bytes: files[0].bytes,
            });
          } else {
            const totalSize = files.reduce((acc, f) => acc + f.bytes.byteLength, 0);
            setOutput({
              kind: 'zip',
              name: 'split.zip',
              size: totalSize,
              files,
            });
          }
        }
      } else if (mode === 'every') {
        const files = await splitEveryN(file.bytes, Number(everyN), baseName, (r) =>
          setProgress(r * 100)
        );
        if (files.length === 1) {
          setOutput({
            kind: 'single',
            name: files[0].name,
            size: files[0].bytes.byteLength,
            bytes: files[0].bytes,
          });
        } else {
          const totalSize = files.reduce((acc, f) => acc + f.bytes.byteLength, 0);
          setOutput({
            kind: 'zip',
            name: 'split.zip',
            size: totalSize,
            files,
          });
        }
      } else if (mode === 'pick') {
        const bytes = await extractPages(file.bytes, selectedIndices);
        setOutput({
          kind: 'single',
          name: `${baseName}-extracted.pdf`,
          size: bytes.byteLength,
          bytes,
        });
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to split PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = async () => {
    if (!output) return;
    if (output.kind === 'single') {
      saveBytes(output.bytes, output.name);
    } else {
      await zipAndSave(output.files, output.name);
    }
  };

  const handleReset = async () => {
    if (pdfDoc) {
      await destroyPdf(pdfDoc);
    }
    setFile(null);
    setPdfDoc(null);
    setPageCount(0);
    setOutput(null);
    setActionError('');
    setFileError('');
    setSelectedIds(new Set());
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
              ? `Ready to download ${output.files.length} PDF files!`
              : 'Your split PDF is ready!'
          }
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-5">
      <div>
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {pageCount} {pageCount === 1 ? 'page' : 'pages'}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
              mode === m.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {mode === 'range' && (
        <div className="space-y-3">
          <div>
            <label
              htmlFor="split-range-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Page ranges
            </label>
            <input
              id="split-range-input"
              type="text"
              value={rangeText}
              onChange={(e) => setRangeText(e.target.value)}
              placeholder="e.g. 1-3, 5, 8-10"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            {rangeValidation.error ? (
              <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                {rangeValidation.error}
              </p>
            ) : (
              <p className="mt-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                {rangeValidation.ranges.length}{' '}
                {rangeValidation.ranges.length === 1 ? 'range' : 'ranges'} valid
                {mergeRanges
                  ? ' (will merge into 1 PDF)'
                  : rangeValidation.ranges.length > 1
                    ? ' (will download as split.zip)'
                    : ''}
              </p>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={mergeRanges}
              onChange={(e) => setMergeRanges(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
            />
            Merge all ranges into one PDF
          </label>
        </div>
      )}

      {mode === 'every' && (
        <div className="space-y-2">
          <label
            htmlFor="split-every-n"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Pages per file
          </label>
          <input
            id="split-every-n"
            type="number"
            min={1}
            max={pageCount}
            value={everyN}
            onChange={(e) => setEveryN(Math.max(1, parseInt(e.target.value || '1', 10)))}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Creates {Math.ceil(pageCount / Math.max(1, everyN))} PDF{' '}
            {Math.ceil(pageCount / Math.max(1, everyN)) === 1 ? 'file' : 'files'}.
          </p>
        </div>
      )}

      {mode === 'pick' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Selected: {selectedIndices.length} / {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(pages.map((p) => p.id)))}
                className="font-semibold text-red-600 hover:underline dark:text-red-400"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="font-semibold text-slate-500 hover:underline dark:text-slate-400"
              >
                Clear
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click pages in the grid to include them in the extracted PDF.
          </p>
        </div>
      )}

      {actionError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {actionError}
        </p>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          onClick={handleSplit}
          disabled={!canSplit}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {processing ? 'Splitting...' : 'Split PDF'}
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
            hint="Select 1 PDF file (up to 100 MB)"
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
          {processing && <Progress value={progress} label="Splitting PDF..." />}
          <PageGrid
            pages={pages}
            pdf={pdfDoc}
            selectedIds={mode === 'pick' ? selectedIds : undefined}
            onToggleSelect={mode === 'pick' ? toggleSelect : undefined}
          />
        </div>
      )}
    </ToolLayout>
  );
}
