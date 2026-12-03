import { useMemo, useState } from 'react';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { postFile } from '../lib/api.js';
import { formatBytes, saveBytes } from '../lib/download.js';

const KB = 1024;
const MB = 1024 * 1024;

const SIZE_CHIPS = [
  { label: '100 KB', value: '100', unit: 'KB', bytes: 100 * KB },
  { label: '200 KB', value: '200', unit: 'KB', bytes: 200 * KB },
  { label: '500 KB', value: '500', unit: 'KB', bytes: 500 * KB },
  { label: '1 MB', value: '1', unit: 'MB', bytes: 1 * MB },
  { label: '2 MB', value: '2', unit: 'MB', bytes: 2 * MB },
  { label: '5 MB', value: '5', unit: 'MB', bytes: 5 * MB },
];

const REDUCTION_CHIPS = [
  { label: '25% smaller', factor: 0.75 },
  { label: '50% smaller', factor: 0.5 },
  { label: '75% smaller', factor: 0.25 },
];

const QUALITY_PRESETS = [
  { id: 'high', label: 'High quality', quality: 88, dpi: '300' },
  { id: 'balanced', label: 'Balanced', quality: 65, dpi: '150' },
  { id: 'extreme', label: 'Extreme', quality: 32, dpi: '72' },
];

const DPI_CHOICES = [
  { value: 'auto', label: 'Auto (matches quality)' },
  { value: '300', label: '300 DPI (Print)' },
  { value: '200', label: '200 DPI (High)' },
  { value: '150', label: '150 DPI (Ebook)' },
  { value: '100', label: '100 DPI (Web)' },
  { value: '72', label: '72 DPI (Screen)' },
  { value: '50', label: '50 DPI (Ultra small)' },
];

function suggestDefaultTarget(fileSize) {
  const half = Math.max(10 * KB, fileSize * 0.5);
  if (half >= MB) {
    return {
      value: String(Number((half / MB).toFixed(1))),
      unit: 'MB',
    };
  }
  const kbVal = half / KB;
  const rounded = kbVal >= 100 ? Math.round(kbVal / 10) * 10 : Math.max(10, Math.round(kbVal));
  return {
    value: String(rounded),
    unit: 'KB',
  };
}

function qualityDescriptor(q) {
  if (q >= 85) return 'Near-original quality';
  if (q >= 65) return 'Balanced quality & size';
  if (q >= 40) return 'Strong compression';
  return 'Extreme size reduction';
}

function toTargetInputs(bytes) {
  if (bytes >= MB) {
    const mb = bytes / MB;
    return { value: String(Number(mb.toFixed(2))), unit: 'MB' };
  }
  return { value: String(Math.max(1, Math.round(bytes / KB))), unit: 'KB' };
}

export default function CompressTool({ tool }) {
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState('target'); // 'target' | 'quality'

  // Target size state
  const [targetInput, setTargetInput] = useState('500');
  const [targetUnit, setTargetUnit] = useState('KB');

  // Quality & DPI state
  const [quality, setQuality] = useState(65);
  const [dpi, setDpi] = useState('auto');

  const [processing, setProcessing] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const handleFile = (incoming) => {
    const next = incoming[0];
    if (!next) return;
    setFile(next);
    const suggested = suggestDefaultTarget(next.size);
    setTargetInput(suggested.value);
    setTargetUnit(suggested.unit);
    setError('');
    setResult(null);
  };

  const targetBytes = useMemo(() => {
    const parsed = Number(targetInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * (targetUnit === 'MB' ? MB : KB));
  }, [targetInput, targetUnit]);

  const targetValid = mode !== 'target' || targetBytes >= KB;

  const targetReductionPct = useMemo(() => {
    if (!file?.size || !targetBytes) return 0;
    return Math.round(((file.size - targetBytes) / file.size) * 100);
  }, [file, targetBytes]);

  const switchUnit = (nextUnit) => {
    if (nextUnit === targetUnit) return;
    const parsed = Number(targetInput);
    if (Number.isFinite(parsed) && parsed > 0) {
      const converted = nextUnit === 'MB' ? parsed / 1024 : parsed * 1024;
      setTargetInput(
        nextUnit === 'MB'
          ? String(Number(converted.toFixed(2)))
          : String(Math.max(1, Math.round(converted)))
      );
    }
    setTargetUnit(nextUnit);
  };

  const handleCompress = async (e) => {
    e?.preventDefault?.();
    if (!file || processing || !targetValid) return;

    setError('');
    setProcessing(true);
    setUploadPct(0);

    try {
      const fields =
        mode === 'target'
          ? { mode: 'target', targetBytes }
          : {
              mode: 'quality',
              quality,
              ...(dpi !== 'auto' ? { dpi } : {}),
            };

      const res = await postFile('/api/compress', file, fields, {
        onUploadProgress: setUploadPct,
      });

      const fallbackName = `${file.name.replace(/\.pdf$/i, '')}-compressed.pdf`;
      const targetMetHeader = res.getHeader?.('X-Target-Met');
      const alreadyUnder = res.getHeader?.('X-Already-Under-Target') === 'true';
      const appliedDpi = Number(res.getHeader?.('X-Applied-Dpi')) || null;
      const appliedQuality = Number(res.getHeader?.('X-Applied-Quality')) || null;
      const passes = Number(res.getHeader?.('X-Compression-Passes')) || 1;

      setResult({
        blob: res.blob,
        filename: res.filename || fallbackName,
        size: res.size,
        origSize: file.size,
        mode,
        targetBytes: mode === 'target' ? targetBytes : null,
        targetMet: targetMetHeader === null ? null : targetMetHeader === 'true',
        alreadyUnderTarget: alreadyUnder,
        appliedDpi,
        appliedQuality,
        passes,
      });
    } catch (err) {
      setError(err?.message || 'Compression failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setResult(null);
    setError('');
    setUploadPct(0);
  };

  const savedPercent = useMemo(() => {
    if (!result || !result.origSize) return 0;
    const diff = result.origSize - result.size;
    return Math.max(0, Math.round((diff / result.origSize) * 100));
  }, [result]);

  if (result) {
    let title = 'File is already well-optimized!';
    if (result.alreadyUnderTarget) {
      title = `Already under ${formatBytes(result.targetBytes)}!`;
    } else if (result.mode === 'target' && result.targetMet) {
      title =
        savedPercent > 0
          ? `Target met — saved ${savedPercent}%!`
          : 'Compressed within your target!';
    } else if (result.mode === 'target' && result.targetMet === false) {
      title =
        savedPercent > 0
          ? `Compressed to smallest possible (${savedPercent}% saved)`
          : 'File could not be compressed further';
    } else if (savedPercent > 0) {
      title = `Compressed — saved ${savedPercent}%!`;
    }

    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={result.filename}
          size={result.size}
          onDownload={() => saveBytes(result.blob, result.filename)}
          onReset={handleReset}
          title={title}
        >
          <div className="mx-auto max-w-sm space-y-2.5">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <span>Before: {formatBytes(result.origSize)}</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                After: {formatBytes(result.size)}
              </span>
            </div>

            {result.mode === 'target' && result.targetBytes && (
              <div
                className={`rounded-xl px-3.5 py-2 text-xs font-medium ${
                  result.targetMet
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {result.alreadyUnderTarget
                  ? `Original file was already ≤ ${formatBytes(result.targetBytes)}; kept full quality.`
                  : result.targetMet
                    ? `Met your ≤ ${formatBytes(result.targetBytes)} target.`
                    : `Target was ${formatBytes(result.targetBytes)}, but ${formatBytes(result.size)} was the smallest achievable size without breaking document content.`}
              </div>
            )}

            {(result.appliedDpi || result.appliedQuality) && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Applied {result.appliedDpi ? `${result.appliedDpi} DPI` : ''}
                {result.appliedDpi && result.appliedQuality ? ' • ' : ''}
                {result.appliedQuality ? `Quality ${result.appliedQuality}%` : ''}
                {result.passes > 1 ? ` • ${result.passes} passes` : ''}
              </p>
            )}

            <button
              type="button"
              onClick={() => setResult(null)}
              className="text-xs font-semibold text-red-600 hover:underline dark:text-red-400"
            >
              Adjust target & compress again
            </button>
          </div>
        </DownloadPanel>
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <form onSubmit={handleCompress} className="space-y-4">
      <div>
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Original size: {formatBytes(file.size)}
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {[
          {
            id: 'target',
            label: 'Target Size',
            icon: (
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="4" />
                <path strokeLinecap="round" d="M12 2v2M12 20v2M2 12h2M20 12h2" />
              </svg>
            ),
          },
          {
            id: 'quality',
            label: 'Quality & DPI',
            icon: (
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
              </svg>
            ),
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMode(tab.id)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              mode === tab.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {mode === 'target' ? (
        <div className="space-y-3">
          <div>
            <label
              htmlFor="target-size-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Target maximum file size
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="target-size-input"
                type="number"
                min={targetUnit === 'MB' ? '0.05' : '1'}
                step={targetUnit === 'MB' ? '0.1' : '1'}
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder={targetUnit === 'MB' ? '1.5' : '500'}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <div className="flex shrink-0 overflow-hidden rounded-xl border border-slate-300 dark:border-slate-700">
                {['KB', 'MB'].map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => switchUnit(u)}
                    className={`px-3 py-2 text-xs font-bold transition ${
                      targetUnit === u
                        ? 'bg-red-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            {!targetValid && (
              <p className="mt-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                Enter a target size of at least 1 KB.
              </p>
            )}
            {targetValid && targetBytes >= file.size && (
              <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                Target is already at or above original size ({formatBytes(file.size)}).
              </p>
            )}
            {targetValid && targetBytes < file.size && (
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Targeting ≤ {formatBytes(targetBytes)} (~{targetReductionPct}% reduction)
              </p>
            )}
          </div>

          {/* Quick percentage reduction chips */}
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Quick reduction
            </span>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {REDUCTION_CHIPS.map((chip) => {
                const bytes = Math.max(KB, Math.round(file.size * chip.factor));
                const active = Math.abs(targetBytes - bytes) <= Math.max(2 * KB, bytes * 0.03);
                return (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      const next = toTargetInputs(bytes);
                      setTargetInput(next.value);
                      setTargetUnit(next.unit);
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                      active
                        ? 'border-red-500 bg-red-50 text-red-700 dark:border-red-400 dark:bg-red-950/40 dark:text-red-300'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Common file size limit chips */}
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Common limits
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {SIZE_CHIPS.map((chip) => {
                const tooBig = chip.bytes >= file.size;
                const active = targetBytes === chip.bytes;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    disabled={tooBig}
                    onClick={() => {
                      setTargetInput(chip.value);
                      setTargetUnit(chip.unit);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      tooBig
                        ? 'cursor-not-allowed border-slate-100 text-slate-300 dark:border-slate-800/60 dark:text-slate-600'
                        : active
                          ? 'border-red-500 bg-red-50 text-red-700 dark:border-red-400 dark:bg-red-950/40 dark:text-red-300'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Quick Presets */}
          <div className="grid grid-cols-3 gap-1.5">
            {QUALITY_PRESETS.map((p) => {
              const active = quality === p.quality && (dpi === p.dpi || dpi === 'auto');
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setQuality(p.quality);
                    setDpi(p.dpi);
                  }}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                    active
                      ? 'border-red-500 bg-red-50 text-red-700 dark:border-red-400 dark:bg-red-950/40 dark:text-red-300'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Quality Slider */}
          <div>
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="quality-slider"
                className="font-semibold text-slate-700 dark:text-slate-300"
              >
                Target quality
              </label>
              <span className="font-bold text-red-600 dark:text-red-400">{quality}%</span>
            </div>
            <input
              id="quality-slider"
              type="range"
              min="10"
              max="95"
              step="1"
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="mt-1.5 w-full accent-red-600"
            />
            <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Smallest size</span>
              <span>{qualityDescriptor(quality)}</span>
              <span>Best quality</span>
            </div>
          </div>

          {/* DPI Override */}
          <div>
            <label
              htmlFor="dpi-select"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Image resolution (DPI)
            </label>
            <select
              id="dpi-select"
              value={dpi}
              onChange={(e) => setDpi(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {DPI_CHOICES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="submit"
          disabled={processing || !targetValid}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
        >
          {processing ? 'Compressing...' : 'Compress PDF'}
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
          onFiles={handleFile}
          label="Drop a PDF here or click to browse"
          hint="Compress to an exact target size (KB/MB) or custom quality; files are deleted immediately after processing"
        />
      ) : (
        <div className="space-y-4">
          {processing && (
            <Progress
              value={uploadPct}
              indeterminate={uploadPct >= 100}
              label={
                uploadPct < 100
                  ? 'Uploading PDF...'
                  : mode === 'target'
                    ? 'Optimizing PDF toward target size...'
                    : 'Compressing with Ghostscript...'
              }
            />
          )}
          <div className="flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 2v6h6M9 15h6M9 11h3" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{file.name}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {formatBytes(file.size)}
                {mode === 'target' && targetValid
                  ? ` → Target ≤ ${formatBytes(targetBytes)}`
                  : ` • Quality ${quality}%${dpi !== 'auto' ? ` (${dpi} DPI)` : ''}`}
              </p>
            </div>
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
