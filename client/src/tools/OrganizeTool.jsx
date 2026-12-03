import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PDFDocument } from 'pdf-lib';
import ToolLayout from '../components/ToolLayout.jsx';
import Dropzone from '../components/Dropzone.jsx';
import PageGrid from '../components/PageGrid.jsx';
import Progress from '../components/Progress.jsx';
import DownloadPanel from '../components/DownloadPanel.jsx';
import { destroyPdf, loadPdf } from '../lib/pdf/pdfjs.js';
import { applyPageModel, normalizeAngle } from '../lib/pdf/rotate.js';
import { saveBytes } from '../lib/download.js';

const MAX_HISTORY = 50;

function arrayMove(list, from, to) {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

export default function OrganizeTool({ tool }) {
  const [file, setFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [fileError, setFileError] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  // History stack of page-model arrays (max 50)
  const [history, setHistory] = useState([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState('');
  const [resultBytes, setResultBytes] = useState(null);

  const pages = useMemo(
    () => (historyIndex >= 0 && history[historyIndex] ? history[historyIndex] : []),
    [history, historyIndex]
  );

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex >= 0 && historyIndex < history.length - 1;

  useEffect(() => {
    return () => {
      destroyPdf(pdfDoc);
    };
  }, [pdfDoc]);

  const commitModel = useCallback(
    (updater) => {
      setHistory((prev) => {
        const current = prev[historyIndex] || [];
        const nextModel = typeof updater === 'function' ? updater(current) : updater;
        const sliced = prev.slice(0, historyIndex + 1);
        const appended = [...sliced, nextModel];
        const trimmed =
          appended.length > MAX_HISTORY
            ? appended.slice(appended.length - MAX_HISTORY)
            : appended;
        setHistoryIndex(trimmed.length - 1);
        return trimmed;
      });
    },
    [historyIndex]
  );

  const undo = useCallback(() => {
    setHistoryIndex((idx) => (idx > 0 ? idx - 1 : idx));
  }, []);

  const redo = useCallback(() => {
    setHistoryIndex((idx) => (idx < history.length - 1 ? idx + 1 : idx));
  }, [history.length]);

  const handleFile = async (incoming) => {
    const next = incoming[0];
    if (!next) return;

    setFileError('');
    setActionError('');
    setIsEncrypted(false);
    setResultBytes(null);

    if (pdfDoc) {
      await destroyPdf(pdfDoc);
      setPdfDoc(null);
    }

    try {
      const checkDoc = await PDFDocument.load(next.bytes, { ignoreEncryption: false });
      const count = checkDoc.getPageCount();
      const loadedPdf = await loadPdf(next.bytes);

      const initialModel = Array.from({ length: count }, (_, i) => ({
        id: crypto.randomUUID(),
        srcIndex: i,
        pageNumber: i + 1,
        label: `Page ${i + 1}`,
        rotation: 0,
        blank: false,
      }));

      setFile(next);
      setPdfDoc(loadedPdf);
      setHistory([initialModel]);
      setHistoryIndex(0);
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
      setHistory([]);
      setHistoryIndex(-1);
    }
  };

  const toggleSelect = useCallback((page) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(page.id)) next.delete(page.id);
      else next.add(page.id);
      return next;
    });
  }, []);

  const rotatePage = useCallback(
    (id, delta) => {
      commitModel((curr) =>
        curr.map((p) =>
          p.id === id ? { ...p, rotation: normalizeAngle((p.rotation || 0) + delta) } : p
        )
      );
    },
    [commitModel]
  );

  const duplicatePage = useCallback(
    (index) => {
      commitModel((curr) => {
        const target = curr[index];
        if (!target) return curr;
        const clone = {
          ...target,
          id: crypto.randomUUID(),
          label: target.blank ? 'Blank page' : `${target.label} (copy)`,
        };
        const next = curr.slice();
        next.splice(index + 1, 0, clone);
        return next;
      });
    },
    [commitModel]
  );

  const deletePage = useCallback(
    (id) => {
      commitModel((curr) => curr.filter((p) => p.id !== id));
      setSelectedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
    [commitModel]
  );

  const rotateSelected = useCallback(
    (delta) => {
      if (selectedIds.size === 0) return;
      commitModel((curr) =>
        curr.map((p) =>
          selectedIds.has(p.id)
            ? { ...p, rotation: normalizeAngle((p.rotation || 0) + delta) }
            : p
        )
      );
    },
    [commitModel, selectedIds]
  );

  const deleteSelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    commitModel((curr) => curr.filter((p) => !selectedIds.has(p.id)));
    setSelectedIds(new Set());
  }, [commitModel, selectedIds]);

  const insertBlankAfterSelected = useCallback(() => {
    commitModel((curr) => {
      let insertAt = curr.length;
      if (selectedIds.size > 0) {
        for (let i = curr.length - 1; i >= 0; i--) {
          if (selectedIds.has(curr[i].id)) {
            insertAt = i + 1;
            break;
          }
        }
      }
      const blankPage = {
        id: crypto.randomUUID(),
        srcIndex: null,
        pageNumber: null,
        label: 'Blank page',
        rotation: 0,
        blank: true,
      };
      const next = curr.slice();
      next.splice(insertAt, 0, blankPage);
      return next;
    });
  }, [commitModel, selectedIds]);

  // Keyboard shortcuts: Delete removes selected, R rotates selected, Ctrl+Z / Ctrl+Y undo/redo.
  useEffect(() => {
    if (!file || resultBytes) return;

    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0) {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (!mod && e.key.toLowerCase() === 'r' && selectedIds.size > 0) {
        e.preventDefault();
        rotateSelected(e.shiftKey ? -90 : 90);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, resultBytes, selectedIds.size, undo, redo, deleteSelected, rotateSelected]);

  const handleApply = async () => {
    if (!file || pages.length === 0 || processing) return;
    setActionError('');
    setProcessing(true);
    setProgress(0);
    try {
      const out = await applyPageModel(file.bytes, pages, (r) => setProgress(r * 100));
      setResultBytes(out);
    } catch (err) {
      setActionError(err?.message || 'Failed to apply page changes.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReset = async () => {
    if (pdfDoc) await destroyPdf(pdfDoc);
    setFile(null);
    setPdfDoc(null);
    setHistory([]);
    setHistoryIndex(-1);
    setSelectedIds(new Set());
    setResultBytes(null);
    setActionError('');
    setFileError('');
  };

  const outName = useMemo(() => {
    const base = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
    return `${base}-organized.pdf`;
  }, [file]);

  if (resultBytes) {
    return (
      <ToolLayout tool={tool}>
        <DownloadPanel
          filename={outName}
          size={resultBytes.byteLength}
          onDownload={() => saveBytes(resultBytes, outName)}
          onReset={handleReset}
          title="PDF organized successfully!"
        />
      </ToolLayout>
    );
  }

  const optionsPanel = file ? (
    <div className="space-y-4">
      <div>
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {pages.length} {pages.length === 1 ? 'page' : 'pages'} in output
          {selectedIds.size > 0 ? ` • ${selectedIds.size} selected` : ''}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo || processing}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Undo
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!canRedo || processing}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Redo
        </button>
      </div>

      <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Selection</span>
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

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => rotateSelected(-90)}
            disabled={selectedIds.size === 0 || processing}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Rotate Left
          </button>
          <button
            type="button"
            onClick={() => rotateSelected(90)}
            disabled={selectedIds.size === 0 || processing}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Rotate Right
          </button>
        </div>

        <button
          type="button"
          onClick={insertBlankAfterSelected}
          disabled={processing}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          + Insert blank page
        </button>

        <button
          type="button"
          onClick={deleteSelected}
          disabled={selectedIds.size === 0 || processing}
          className="w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          Delete selected
        </button>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        Shortcuts: Click to select, drag to reorder, <kbd className="rounded border px-1">R</kbd>{' '}
        rotate, <kbd className="rounded border px-1">Del</kbd> delete,{' '}
        <kbd className="rounded border px-1">Ctrl+Z</kbd> undo.
      </p>

      {pages.length === 0 && (
        <p className="text-xs font-medium text-red-600 dark:text-red-400">
          All pages were deleted. Undo or insert a blank page to continue.
        </p>
      )}

      {actionError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {actionError}
        </p>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          onClick={handleApply}
          disabled={pages.length === 0 || processing}
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {processing ? 'Applying...' : 'Apply changes'}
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
            hint="Drag, rotate, duplicate, or delete pages (up to 100 MB)"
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
          {processing && <Progress value={progress} label="Building organized PDF..." />}

          <PageGrid
            pages={pages}
            pdf={pdfDoc}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onReorder={(from, to) => commitModel((curr) => arrayMove(curr, from, to))}
            renderOverlay={(page, index) => (
              <>
                <button
                  type="button"
                  title="Rotate left"
                  aria-label={`Rotate ${page.label} left`}
                  onClick={() => rotatePage(page.id, -90)}
                  className="rounded-md bg-slate-900/80 px-1.5 py-1 text-[11px] font-bold text-white hover:bg-slate-900"
                >
                  ↺
                </button>
                <button
                  type="button"
                  title="Rotate right"
                  aria-label={`Rotate ${page.label} right`}
                  onClick={() => rotatePage(page.id, 90)}
                  className="rounded-md bg-slate-900/80 px-1.5 py-1 text-[11px] font-bold text-white hover:bg-slate-900"
                >
                  ↻
                </button>
                <button
                  type="button"
                  title="Duplicate page"
                  aria-label={`Duplicate ${page.label}`}
                  onClick={() => duplicatePage(index)}
                  className="rounded-md bg-slate-900/80 px-1.5 py-1 text-[11px] font-bold text-white hover:bg-slate-900"
                >
                  +
                </button>
                <button
                  type="button"
                  title="Delete page"
                  aria-label={`Delete ${page.label}`}
                  onClick={() => deletePage(page.id)}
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
