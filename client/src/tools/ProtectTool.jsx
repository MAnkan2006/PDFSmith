import { useState } from 'react';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { postFile } from '../lib/api.js';
import { formatBytes, saveBytes } from '../lib/download.js';

export default function ProtectTool({ tool }) {
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const handleProtect = async (e) => {
    e.preventDefault();
    if (!file || !passwordsMatch || processing) return;
    setError('');
    setProcessing(true);
    setUploadPct(0);

    try {
      const res = await postFile(
        '/api/protect',
        file,
        { password },
        { onUploadProgress: setUploadPct }
      );
      const fallbackName = `${file.name.replace(/\.pdf$/i, '')}-protected.pdf`;
      setResult({
        blob: res.blob,
        filename: res.filename || fallbackName,
        size: res.size,
      });
    } catch (err) {
      setError(err?.message || 'Failed to protect PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setPassword('');
    setConfirmPassword('');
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
          title="PDF encrypted with AES-256!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <form onSubmit={handleProtect} className="space-y-4">
      <div>
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{formatBytes(file.size)}</p>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Password
        </label>
        <input
          type={showPw ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter password"
          required
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Confirm password
        </label>
        <input
          type={showPw ? 'text' : 'password'}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Re-enter password"
          required
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        {confirmPassword.length > 0 && !passwordsMatch && (
          <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
            Passwords do not match.
          </p>
        )}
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
          disabled={!passwordsMatch || processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Encrypting...' : 'Protect PDF'}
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
          label="Drop a PDF here or click to browse"
          hint="Encrypt with 256-bit AES using server qpdf; passwords are never logged"
        />
      ) : (
        <div className="space-y-4">
          {processing && (
            <Progress
              value={uploadPct}
              indeterminate={uploadPct >= 100}
              label={uploadPct < 100 ? 'Uploading PDF...' : 'Encrypting PDF...'}
            />
          )}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{file.name}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {formatBytes(file.size)} • Ready to password-protect
            </p>
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
