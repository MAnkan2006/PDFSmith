import { useState } from 'react';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { postFile } from '../lib/api.js';
import { formatBytes, saveBytes } from '../lib/download.js';

export default function UnlockTool({ tool }) {
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const handleUnlock = async (e) => {
    e.preventDefault();
    if (!file || !password || processing) return;
    setError('');
    setProcessing(true);
    setUploadPct(0);

    try {
      const res = await postFile(
        '/api/unlock',
        file,
        { password },
        { onUploadProgress: setUploadPct }
      );
      const fallbackName = `${file.name.replace(/\.pdf$/i, '')}-unlocked.pdf`;
      setResult({
        blob: res.blob,
        filename: res.filename || fallbackName,
        size: res.size,
      });
    } catch (err) {
      setError(err?.message || 'Failed to unlock PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setPassword('');
    setResult(null);
    setError('');
    setUploadPct(0);
  };

  if (result) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={result.filename}
          size={result.size}
          onDownload={() => saveBytes(result.blob, result.filename)}
          onReset={handleReset}
          title="PDF unlocked!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <form onSubmit={handleUnlock} className="space-y-4">
      <div>
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{formatBytes(file.size)}</p>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          PDF password
        </label>
        <input
          type={showPw ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter current password"
          required
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
        <input
          type="checkbox"
          checked={showPw}
          onChange={(e) => setShowPw(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
        />
        Show password
      </label>

      {error && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="submit"
          disabled={!password || processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Unlocking...' : 'Unlock PDF'}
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
    </form>
  ) : null;

  return (
    <ToolLayout tool={tool} options={optionsPanel}>
      {!file ? (
        <Dropzone
          accept="application/pdf,.pdf"
          multiple={false}
          onFiles={(inc) => {
            setFile(inc[0]);
            setError('');
          }}
          label="Drop a password-protected PDF here"
          hint="Remove password protection using server qpdf; files and passwords are never stored"
        />
      ) : (
        <div className="space-y-4">
          {processing && (
            <Progress
              value={uploadPct}
              indeterminate={uploadPct >= 100}
              label={uploadPct < 100 ? 'Uploading PDF...' : 'Unlocking PDF...'}
            />
          )}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{file.name}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {formatBytes(file.size)} • Enter password to decrypt
            </p>
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
