import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { formatBytes, saveBytes } from '../lib/download.js';
import {
  readPdfMetadata,
  stripPdfMetadata,
  updatePdfMetadata,
} from '../lib/pdf/metadata.js';

export default function MetadataTool({ tool }) {
  const [file, setFile] = useState(null);
  const [meta, setMeta] = useState({
    title: '',
    author: '',
    subject: '',
    keywords: '',
    creator: '',
    producer: '',
    pageCount: 0,
    hasXmp: false,
  });
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null); // { bytes, stripped }

  const handleFile = async (incoming) => {
    const next = incoming[0];
    if (!next) return;
    setFileError('');
    setIsEncrypted(false);
    setResult(null);

    try {
      const info = await readPdfMetadata(next.bytes);
      setFile(next);
      setMeta(info);
    } catch (err) {
      const encrypted =
        err?.name === 'EncryptedPDFError' ||
        /encrypt|password/i.test(err?.message || '');
      setIsEncrypted(encrypted);
      setFileError(
        encrypted ? 'This PDF is password-protected.' : 'Could not read this PDF.'
      );
      setFile(null);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!file || saving) return;
    setSaving(true);
    setFileError('');
    try {
      const bytes = await updatePdfMetadata(file.bytes, meta);
      setResult({ bytes, stripped: false });
    } catch (err) {
      setFileError(err?.message || 'Failed to save metadata.');
    } finally {
      setSaving(false);
    }
  };

  const handleStripAll = async () => {
    if (!file || saving) return;
    setSaving(true);
    setFileError('');
    try {
      const bytes = await stripPdfMetadata(file.bytes);
      setResult({ bytes, stripped: true });
    } catch (err) {
      setFileError(err?.message || 'Failed to strip metadata.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setResult(null);
    setFileError('');
  };

  const outName = useMemo(() => {
    const base = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
    return `${base}-metadata.pdf`;
  }, [file]);

  if (result) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={result.bytes.byteLength}
          onDownload={() => saveBytes(result.bytes, outName)}
          onReset={handleReset}
          title={result.stripped ? 'All metadata stripped!' : 'Metadata updated!'}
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
            hint="Inspect, edit, or strip hidden document metadata and XMP streams"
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
        <form
          onSubmit={handleSave}
          className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formatBytes(file.size)} • {meta.pageCount} pages
                {meta.hasXmp ? ' • Contains XMP stream' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-semibold text-slate-500 hover:underline dark:text-slate-400"
            >
              Choose another file
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Title
              </label>
              <input
                type="text"
                value={meta.title}
                onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Author
              </label>
              <input
                type="text"
                value={meta.author}
                onChange={(e) => setMeta((m) => ({ ...m, author: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Subject
            </label>
            <input
              type="text"
              value={meta.subject}
              onChange={(e) => setMeta((m) => ({ ...m, subject: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Keywords (comma-separated)
            </label>
            <input
              type="text"
              value={meta.keywords}
              onChange={(e) => setMeta((m) => ({ ...m, keywords: e.target.value }))}
              placeholder="invoice, 2026, finance"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          {(meta.creator || meta.producer) && (
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
              {meta.creator && <span>Creator: {meta.creator}</span>}
              {meta.creator && meta.producer && <span> • </span>}
              {meta.producer && <span>Producer: {meta.producer}</span>}
            </div>
          )}

          {fileError && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {fileError}
            </p>
          )}

          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Metadata'}
            </button>
            <button
              type="button"
              onClick={handleStripAll}
              disabled={saving}
              className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            >
              Strip all metadata
            </button>
          </div>
        </form>
      )}
    </ToolLayout>
  );
}
