import { useRef, useState } from 'react';
import { formatBytes } from '../lib/download.js';

const DEFAULT_MAX_BYTES = 100 * 1024 * 1024; // 100 MB

function matchesAccept(file, accept) {
  if (!accept || accept === '*') return true;
  const rules = accept
    .split(',')
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;

  const fileType = (file.type || '').toLowerCase();
  const fileName = (file.name || '').toLowerCase();

  return rules.some((rule) => {
    if (rule.startsWith('.')) {
      return fileName.endsWith(rule);
    }
    if (rule.endsWith('/*')) {
      return fileType.startsWith(rule.slice(0, -1));
    }
    return fileType === rule;
  });
}

export default function Dropzone({
  accept = 'application/pdf,.pdf',
  multiple = false,
  onFiles,
  maxBytes = DEFAULT_MAX_BYTES,
  label = 'Drop files here or click to browse',
  hint,
  disabled = false,
  compact = false,
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);

  const handleFileList = async (fileList) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    setError('');

    const rawFiles = Array.from(fileList);
    const chosen = multiple ? rawFiles : [rawFiles[0]];
    const accepted = [];
    const errors = [];

    for (const file of chosen) {
      if (!matchesAccept(file, accept)) {
        errors.push(`"${file.name}" has an unsupported file type.`);
        continue;
      }
      if (file.size > maxBytes) {
        errors.push(`"${file.name}" exceeds the ${formatBytes(maxBytes)} limit.`);
        continue;
      }
      accepted.push(file);
    }

    if (errors.length > 0) {
      setError(errors.join(' '));
    }
    if (accepted.length === 0) return;

    setReading(true);
    try {
      const prepared = await Promise.all(
        accepted.map(async (file) => ({
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          type: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
          file,
        }))
      );
      onFiles?.(prepared);
    } catch {
      setError('Could not read one or more selected files.');
    } finally {
      setReading(false);
    }
  };

  const openPicker = () => {
    if (!disabled && !reading) {
      inputRef.current?.click();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPicker();
    }
  };

  return (
    <div>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={label}
        onClick={openPicker}
        onKeyDown={handleKeyDown}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFileList(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed text-center transition focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
          compact ? 'px-4 py-6' : 'px-6 py-12'
        } ${
          disabled
            ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-60 dark:border-slate-800 dark:bg-slate-900'
            : isDragging
              ? 'border-red-500 bg-red-50/70 dark:border-red-400 dark:bg-red-950/30'
              : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/60 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          className="hidden"
          onChange={(e) => {
            handleFileList(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
            />
          </svg>
        </div>

        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
          {reading ? 'Reading files...' : label}
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {hint || `Max file size: ${formatBytes(maxBytes)}`}
        </p>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
