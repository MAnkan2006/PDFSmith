import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { useFilesStore } from '../store/useFilesStore.js';
import { formatBytes, saveBytes } from '../lib/download.js';
import { destroyPdf, loadPdf, renderThumb } from '../lib/pdf/pdfjs.js';
import { mergePdfs, validatePdfForMerge } from '../lib/pdf/merge.js';

function SortableFileRow({ file, index, onRemove }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: file.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
    opacity: isDragging ? 0.75 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-3 rounded-xl border bg-white p-3 shadow-sm dark:bg-slate-900 ${
        file.error
          ? 'border-red-300 bg-red-50/40 dark:border-red-900/70 dark:bg-red-950/20'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <button
        type="button"
        aria-label={`Reorder ${file.name}`}
        {...attributes}
        {...listeners}
        className="flex h-9 w-7 shrink-0 cursor-grab items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing dark:hover:bg-slate-800"
      >
        <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
          <path d="M7 4a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zm6 0a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zM7 10a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zm6 0a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zM7 16a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zm6 0a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z" />
        </svg>
      </button>

      <div className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
        {file.thumb ? (
          <img
            src={file.thumb}
            alt={`First page of ${file.name}`}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-[10px] font-bold uppercase text-slate-400">
            {file.encrypted ? 'LOCK' : 'PDF'}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded bg-slate-100 px-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {index + 1}
          </span>
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {file.name}
          </p>
        </div>

        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {formatBytes(file.size)}
          {file.pageCount ? ` • ${file.pageCount} ${file.pageCount === 1 ? 'page' : 'pages'}` : ''}
        </p>

        {file.error && (
          <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
            {file.error}{' '}
            {file.encrypted && (
              <Link to="/unlock" className="underline hover:text-red-700 dark:hover:text-red-300">
                Unlock it first &rarr;
              </Link>
            )}
          </p>
        )}
      </div>

      <button
        type="button"
        aria-label={`Remove ${file.name}`}
        onClick={() => onRemove(file.id)}
        className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:hover:bg-red-950/40 dark:hover:text-red-400"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

export default function MergeTool({ tool }) {
  const { files, addFiles, updateFile, removeFile, reorderFiles, setFiles, clear } =
    useFilesStore();
  const addMoreInputRef = useRef(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [resultBytes, setResultBytes] = useState(null);
  const [mergeError, setMergeError] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  // Reset shared file store when leaving MergeTool so files do not bleed across tools.
  useEffect(() => {
    clear();
    return () => clear();
  }, [clear]);

  const inspectAndAdd = async (incoming) => {
    setMergeError('');
    const baseItems = incoming.map((f) => ({
      id: f.id,
      name: f.name,
      size: f.size,
      bytes: f.bytes,
      pageCount: null,
      thumb: null,
      error: null,
      encrypted: false,
    }));
    addFiles(baseItems);

    for (const item of baseItems) {
      const check = await validatePdfForMerge(item.bytes);
      if (!check.ok) {
        updateFile(item.id, {
          error: check.error,
          encrypted: check.encrypted,
          pageCount: null,
        });
        continue;
      }

      let pdf = null;
      try {
        pdf = await loadPdf(item.bytes);
        const thumb = await renderThumb(pdf, 1, 120);
        updateFile(item.id, {
          pageCount: check.pageCount ?? pdf.numPages,
          thumb,
        });
      } catch (err) {
        const encrypted = err?.name === 'PasswordException';
        updateFile(item.id, {
          pageCount: check.pageCount,
          encrypted,
          error: encrypted ? 'This PDF is password-protected.' : null,
        });
      } finally {
        await destroyPdf(pdf);
      }
    }
  };

  const handleAddMoreInput = async (e) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const maxBytes = 100 * 1024 * 1024;
    const validRaw = [];
    const skipped = [];

    for (const file of Array.from(fileList)) {
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        skipped.push(`"${file.name}" is not a PDF.`);
      } else if (file.size > maxBytes) {
        skipped.push(`"${file.name}" exceeds 100 MB.`);
      } else {
        validRaw.push(file);
      }
    }
    e.target.value = '';

    if (skipped.length > 0) {
      setMergeError(skipped.join(' '));
    }
    if (validRaw.length === 0) return;

    const prepared = await Promise.all(
      validRaw.map(async (file) => ({
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        bytes: new Uint8Array(await file.arrayBuffer()),
      }))
    );
    await inspectAndAdd(prepared);
  };

  const validFiles = useMemo(() => files.filter((f) => !f.error), [files]);
  const hasErrors = useMemo(() => files.some((f) => Boolean(f.error)), [files]);
  const canMerge = validFiles.length >= 2 && !hasErrors && !processing;

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = files.findIndex((f) => f.id === active.id);
    const to = files.findIndex((f) => f.id === over.id);
    if (from !== -1 && to !== -1) {
      reorderFiles(from, to);
    }
  };

  const handleSortAZ = () => {
    const sorted = [...files].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
    setFiles(sorted);
  };

  const handleReverse = () => {
    setFiles([...files].reverse());
  };

  const handleMerge = async () => {
    if (!canMerge) return;
    setMergeError('');
    setProcessing(true);
    setProgress(0);
    try {
      const merged = await mergePdfs(
        validFiles.map((f) => f.bytes),
        (ratio) => setProgress(ratio * 100)
      );
      setResultBytes(merged);
    } catch (err) {
      const encrypted =
        err?.name === 'EncryptedPDFError' || /encrypt|password/i.test(err?.message || '');
      setMergeError(
        encrypted
          ? 'One of the PDFs is password-protected. Please unlock it first.'
          : err?.message || 'Failed to merge PDFs.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = () => {
    setResultBytes(null);
    setProgress(0);
    setMergeError('');
    clear();
  };

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename="merged.pdf"
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, 'merged.pdf')}
          onReset={handleReset}
          title="PDFs merged successfully!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel =
    files.length > 0 ? (
      <div className="space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Merge Summary</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Drag rows to set the final page order. Files are merged top to bottom.
          </p>
        </div>

        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
          <div className="flex justify-between">
            <span>Files selected</span>
            <span className="font-semibold">{files.length}</span>
          </div>
          <div className="mt-1 flex justify-between">
            <span>Total pages</span>
            <span className="font-semibold">
              {validFiles.reduce((sum, f) => sum + (f.pageCount || 0), 0)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSortAZ}
            disabled={files.length < 2 || processing}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Sort A-Z
          </button>
          <button
            type="button"
            onClick={handleReverse}
            disabled={files.length < 2 || processing}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Reverse order
          </button>
        </div>

        <button
          type="button"
          onClick={() => addMoreInputRef.current?.click()}
          disabled={processing}
          className="w-full rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          + Add more files
        </button>

        {hasErrors && (
          <p className="text-xs font-medium text-red-600 dark:text-red-400">
            Remove or unlock password-protected files before merging.
          </p>
        )}

        {!hasErrors && validFiles.length < 2 && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Add at least 2 valid PDFs to enable merging.
          </p>
        )}

        <button
          type="button"
          onClick={handleMerge}
          disabled={!canMerge}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          {processing ? 'Merging...' : 'Merge PDF'}
        </button>
      </div>
    ) : null;

  return (
    <ToolLayout tool={tool} options={optionsPanel}>
      <input
        ref={addMoreInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={handleAddMoreInput}
      />

      {files.length === 0 ? (
        <Dropzone
          accept="application/pdf,.pdf"
          multiple
          onFiles={inspectAndAdd}
          label="Drop PDF files here or click to browse"
          hint="Select 2 or more PDF files (up to 100 MB each)"
        />
      ) : (
        <div className="space-y-4">
          {processing && <Progress value={progress} label="Merging PDFs..." />}

          {mergeError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {mergeError}
            </div>
          )}

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={files.map((f) => f.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-2.5">
                {files.map((file, index) => (
                  <SortableFileRow
                    key={file.id}
                    file={file}
                    index={index}
                    onRemove={removeFile}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          <Dropzone
            accept="application/pdf,.pdf"
            multiple
            compact
            onFiles={inspectAndAdd}
            label="Drop more PDFs here to append"
            hint="Up to 100 MB per file"
          />
        </div>
      )}
    </ToolLayout>
  );
}
