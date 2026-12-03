import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { formatBytes, saveBytes } from '../lib/download.js';
import { OCR_LANGUAGES, ocrPdf } from '../lib/pdf/ocr.js';

export default function OcrTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [lang, setLang] = useState('eng');
  const [processing, setProcessing] = useState(false);
  const [progressInfo, setProgressInfo] = useState({ percent: 0, stage: '' });
  const [actionError, setActionError] = useState('');
  const [result, setResult] = useState(null); // { pdfBytes, extractedText }

  const cancelledRef = useRef(false);
  const workerRef = useRef(null);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      workerRef.current?.terminate?.().catch(() => {});
    };
  }, []);

  const handleFile = async (incoming) => {
    const next = incoming[0];
    if (!next) return;
    setFileError('');
    setActionError('');
    setIsEncrypted(false);
    setResult(null);

    try {
      const checkDoc = await PDFDocument.load(next.bytes, { ignoreEncryption: false });
      setFile(next);
      setPageCount(checkDoc.getPageCount());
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
      setPageCount(0);
    }
  };

  const handleStartOcr = async () => {
    if (!file || processing) return;
    cancelledRef.current = false;
    workerRef.current = null;
    setActionError('');
    setProcessing(true);
    setProgressInfo({ percent: 0, stage: 'Initializing OCR worker...' });

    try {
      const res = await ocrPdf(file.bytes, {
        lang,
        shouldCancel: () => cancelledRef.current,
        onWorkerReady: (w) => {
          workerRef.current = w;
        },
        onProgress: (info) => setProgressInfo(info),
      });

      if (res.cancelled) {
        setActionError('OCR cancelled.');
      } else if (res.pdfBytes) {
        setResult({ pdfBytes: res.pdfBytes, extractedText: res.extractedText });
      }
    } catch (err) {
      if (!cancelledRef.current) {
        setActionError(
          err?.message || 'OCR failed. Check your connection if downloading language data.'
        );
      }
    } finally {
      workerRef.current = null;
      setProcessing(false);
    }
  };

  const handleCancel = async () => {
    cancelledRef.current = true;
    try {
      await workerRef.current?.terminate?.();
    } catch {
      // Ignore terminate errors
    }
    setProcessing(false);
    setActionError('OCR cancelled.');
  };

  const handleReset = () => {
    cancelledRef.current = true;
    setFile(null);
    setPageCount(0);
    setResult(null);
    setActionError('');
    setFileError('');
    setProgressInfo({ percent: 0, stage: '' });
  };

  const outName = useMemo(() => {
    const base = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
    return `${base}-ocr.pdf`;
  }, [file]);

  if (result) {
    return (
      <ToolLayout tool={tool}>
        <div className="space-y-6">
          <DownloadPanel
            filename={outName}
            size={result.pdfBytes.byteLength}
            onDownload={() => saveBytes(result.pdfBytes, outName)}
            onReset={handleReset}
            title="Searchable PDF created!"
          />

          {result.extractedText && (
            <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Recognized text preview
                </h3>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(result.extractedText)}
                  className="text-xs font-semibold text-red-600 hover:underline dark:text-red-400"
                >
                  Copy text
                </button>
              </div>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                {result.extractedText}
              </pre>
            </div>
          )}
        </div>
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div>
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {formatBytes(file.size)} • {pageCount} {pageCount === 1 ? 'page' : 'pages'}
        </p>
      </div>

      <div>
        <label
          htmlFor="ocr-lang"
          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          Document language
        </label>
        <select
          id="ocr-lang"
          value={lang}
          disabled={processing}
          onChange={(e) => setLang(e.target.value)}
          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        >
          {OCR_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          First run downloads the selected language model (~15–30 MB) into browser cache.
        </p>
      </div>

      {actionError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {actionError}
        </p>
      )}

      <div className="flex flex-col gap-2 pt-1">
        {processing ? (
          <button
            type="button"
            onClick={handleCancel}
            className="w-full rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            Cancel OCR
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStartOcr}
            className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700"
          >
            Run OCR &amp; Make Searchable
          </button>
        )}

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
            label="Drop a scanned PDF here or click to browse"
            hint="Runs Tesseract OCR locally in your browser to add a searchable text layer"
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
          {processing && (
            <Progress
              value={progressInfo.percent}
              label={progressInfo.stage || 'Running OCR...'}
            />
          )}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{file.name}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {pageCount} {pageCount === 1 ? 'page' : 'pages'} • Language: {lang} • 200 DPI
            </p>
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
