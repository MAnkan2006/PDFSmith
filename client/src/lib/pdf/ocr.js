import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createWorker } from 'tesseract.js';
import { destroyPdf, loadPdf } from './pdfjs.js';

export const OCR_LANGUAGES = [
  { code: 'eng', label: 'English (eng)' },
  { code: 'hin', label: 'Hindi (hin)' },
  { code: 'ben', label: 'Bengali (ben)' },
  { code: 'tam', label: 'Tamil (tam)' },
  { code: 'tel', label: 'Telugu (tel)' },
];

/**
 * Render each page at 200 DPI, run Tesseract OCR sequentially, and build a searchable PDF.
 * Returns { pdfBytes: Uint8Array, extractedText: string, cancelled: boolean }.
 */
export async function ocrPdf(
  bytes,
  { lang = 'eng', onProgress = () => {}, shouldCancel = () => false, onWorkerReady = () => {} } = {}
) {
  const pdf = await loadPdf(bytes);
  const out = await PDFDocument.create();
  const fallbackFont = await out.embedFont(StandardFonts.Helvetica);
  const dpiScale = 200 / 72;
  const pageTexts = [];
  let worker = null;
  let currentPageIndex = 0;
  let totalPages = pdf.numPages;

  try {
    onProgress({
      page: 0,
      totalPages,
      stage: `Loading OCR language data (${lang})...`,
      percent: 0,
    });

    worker = await createWorker(lang, 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          const base = currentPageIndex / totalPages;
          const step = (m.progress || 0) / totalPages;
          onProgress({
            page: currentPageIndex + 1,
            totalPages,
            stage: `Recognizing page ${currentPageIndex + 1} of ${totalPages}...`,
            percent: Math.round((base + step) * 100),
          });
        }
      },
    });
    onWorkerReady(worker);

    for (let i = 0; i < totalPages; i++) {
      if (shouldCancel()) {
        return { pdfBytes: null, extractedText: pageTexts.join('\n\n'), cancelled: true };
      }
      currentPageIndex = i;

      onProgress({
        page: i + 1,
        totalPages,
        stage: `Rendering page ${i + 1} of ${totalPages} at 200 DPI...`,
        percent: Math.round((i / totalPages) * 100),
      });

      const page = await pdf.getPage(i + 1);
      const baseVp = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: dpiScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      try {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;

        if (shouldCancel()) {
          return { pdfBytes: null, extractedText: pageTexts.join('\n\n'), cancelled: true };
        }

        const result = await worker.recognize(canvas, {}, { pdf: true, text: true });
        pageTexts.push(`--- Page ${i + 1} ---\n${(result?.data?.text || '').trim()}`);

        if (result?.data?.pdf && result.data.pdf.length > 0) {
          // Tesseract's native PDF generator embeds Unicode invisible glyphs accurately for all scripts.
          const ocrPageDoc = await PDFDocument.load(new Uint8Array(result.data.pdf));
          const [copied] = await out.copyPages(ocrPageDoc, [0]);
          out.addPage(copied);
        } else {
          // Fallback: draw page image and invisible Latin words at recognized bounding boxes.
          const blob = await new Promise((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error(`Failed to encode page ${i + 1}.`))),
              'image/png'
            );
          });
          const pngBytes = new Uint8Array(await blob.arrayBuffer());
          const img = await out.embedPng(pngBytes);
          const outPage = out.addPage([baseVp.width, baseVp.height]);
          outPage.drawImage(img, {
            x: 0,
            y: 0,
            width: baseVp.width,
            height: baseVp.height,
          });

          const words = result?.data?.words || [];
          for (const w of words) {
            if (!w.text || !w.bbox) continue;
            const boxH = Math.max(6, (w.bbox.y1 - w.bbox.y0) / dpiScale);
            const x = w.bbox.x0 / dpiScale;
            const y = baseVp.height - w.bbox.y1 / dpiScale;
            try {
              outPage.drawText(w.text, {
                x,
                y,
                size: boxH * 0.85,
                font: fallbackFont,
                opacity: 0,
              });
            } catch {
              // Skip non-WinAnsi glyphs in fallback path
            }
          }
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      onProgress({
        page: i + 1,
        totalPages,
        stage: `Completed page ${i + 1} of ${totalPages}`,
        percent: Math.round(((i + 1) / totalPages) * 100),
      });
    }

    const pdfBytes = await out.save();
    return {
      pdfBytes,
      extractedText: pageTexts.join('\n\n'),
      cancelled: false,
    };
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Ignore already-terminated worker
      }
    }
    await destroyPdf(pdf);
  }
}
