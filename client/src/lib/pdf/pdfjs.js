import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_CONCURRENT_RENDERS = 3;
let activeRenders = 0;
const renderQueue = [];

function enqueueRender(task) {
  return new Promise((resolve, reject) => {
    renderQueue.push({ task, resolve, reject });
    drainQueue();
  });
}

function drainQueue() {
  while (activeRenders < MAX_CONCURRENT_RENDERS && renderQueue.length > 0) {
    const { task, resolve, reject } = renderQueue.shift();
    activeRenders += 1;
    Promise.resolve()
      .then(task)
      .then(resolve, reject)
      .finally(() => {
        activeRenders -= 1;
        drainQueue();
      });
  }
}

/**
 * Load a PDF bytes buffer into pdfjs without detaching the caller's Uint8Array.
 */
export async function loadPdf(bytes) {
  const copy = bytes instanceof Uint8Array ? bytes.slice(0) : new Uint8Array(bytes).slice(0);
  return pdfjsLib.getDocument({ data: copy }).promise;
}

/**
 * Safely release pdfjs document worker resources.
 */
export async function destroyPdf(pdf) {
  if (pdf && typeof pdf.destroy === 'function') {
    try {
      await pdf.destroy();
    } catch {
      // Ignore cleanup errors on already-destroyed documents.
    }
  }
}

/**
 * Read page count from PDF bytes and immediately destroy the pdfjs instance.
 */
export async function getPdfPageCount(bytes) {
  const pdf = await loadPdf(bytes);
  try {
    return pdf.numPages;
  } finally {
    await destroyPdf(pdf);
  }
}

/**
 * Render a single PDF page thumbnail as a JPEG data URL, throttled via a small queue.
 */
export function renderThumb(pdf, pageNumber, width = 180) {
  return enqueueRender(async () => {
    const page = await pdf.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = width / baseViewport.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    try {
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;
      return canvas.toDataURL('image/jpeg', 0.7);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  });
}
