import { PDFDocument } from 'pdf-lib';
import { destroyPdf, loadPdf } from './pdfjs.js';

function multiplyMatrices(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/**
 * Search all pages of a pdfjs document for query matches and return visual bottom-left PDF boxes.
 * Returns { [pageIndex]: Array<{ id, x, y, w, h, source: 'search' }> }.
 */
export async function findTextRedactionBoxes(pdf, query, caseSensitive = false) {
  const needle = (caseSensitive ? query : query.toLowerCase()).trim();
  if (!needle) return {};

  const matchesByPage = {};

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const pageBoxes = [];

    // Group items into approximate visual lines to match both single-run and multi-run phrases.
    const runs = [];
    for (const item of content.items) {
      if (!item.str) continue;
      const tm = multiplyMatrices(viewport.transform, item.transform);
      const x = tm[4];
      const baselineY = tm[5]; // top-left Y at scale 1
      const fontH = Math.max(8, Math.hypot(tm[1], tm[3]) || item.height || 10);
      const width = Math.max(1, item.width || item.str.length * fontH * 0.5);
      runs.push({ str: item.str, x, baselineY, fontH, width });
    }

    const lines = [];
    for (const run of runs) {
      const existing = lines.find(
        (line) => Math.abs(line.baselineY - run.baselineY) <= run.fontH * 0.55
      );
      if (existing) {
        existing.runs.push(run);
      } else {
        lines.push({ baselineY: run.baselineY, runs: [run] });
      }
    }

    for (const line of lines) {
      line.runs.sort((a, b) => a.x - b.x);
      let fullText = '';
      const spans = [];

      for (let i = 0; i < line.runs.length; i++) {
        const run = line.runs[i];
        if (i > 0) {
          const prev = line.runs[i - 1];
          const gap = run.x - (prev.x + prev.width);
          if (gap > run.fontH * 0.2 && !fullText.endsWith(' ') && !run.str.startsWith(' ')) {
            fullText += ' ';
          }
        }
        const startIdx = fullText.length;
        fullText += run.str;
        spans.push({ run, startIdx, endIdx: fullText.length });
      }

      const hay = caseSensitive ? fullText : fullText.toLowerCase();
      let from = 0;
      while (from < hay.length) {
        const idx = hay.indexOf(needle, from);
        if (idx === -1) break;
        const matchEnd = idx + needle.length;
        from = idx + Math.max(1, needle.length);

        let minX = Infinity;
        let maxX = -Infinity;
        let maxTop = Infinity;
        let maxBottom = -Infinity;

        for (const sp of spans) {
          if (sp.endIdx <= idx || sp.startIdx >= matchEnd) continue;
          const overlapStart = Math.max(idx, sp.startIdx) - sp.startIdx;
          const overlapEnd = Math.min(matchEnd, sp.endIdx) - sp.startIdx;
          const len = Math.max(1, sp.run.str.length);

          const x0 = sp.run.x + (overlapStart / len) * sp.run.width;
          const x1 = sp.run.x + (overlapEnd / len) * sp.run.width;
          const topY = sp.run.baselineY - sp.run.fontH * 0.95;
          const botY = sp.run.baselineY + sp.run.fontH * 0.25;

          minX = Math.min(minX, x0);
          maxX = Math.max(maxX, x1);
          maxTop = Math.min(maxTop, topY);
          maxBottom = Math.max(maxBottom, botY);
        }

        if (Number.isFinite(minX) && maxX > minX) {
          const pad = 2;
          const vx = Math.max(0, minX - pad);
          const vyBottom = Math.max(0, viewport.height - maxBottom - pad);
          const w = maxX - minX + pad * 2;
          const h = maxBottom - maxTop + pad * 2;
          pageBoxes.push({
            id: crypto.randomUUID(),
            x: vx,
            y: vyBottom,
            w,
            h,
            source: 'search',
          });
        }
      }
    }

    if (pageBoxes.length > 0) {
      matchesByPage[p - 1] = pageBoxes;
    }
  }

  return matchesByPage;
}

/**
 * Permanently redact a PDF:
 * - Pages with redaction boxes are rasterized at 200 DPI with black boxes burned in.
 * - Pages without redactions are copied verbatim as vector pages into a brand new PDFDocument.
 */
export async function applyRedactions(bytes, boxesByPage, onProgress = () => {}) {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const out = await PDFDocument.create();
  const pdf = await loadPdf(bytes);
  const dpiScale = 200 / 72;

  try {
    const pageCount = src.getPageCount();

    for (let i = 0; i < pageCount; i++) {
      const boxes = boxesByPage[i] || [];

      if (boxes.length === 0) {
        const [copied] = await out.copyPages(src, [i]);
        out.addPage(copied);
      } else {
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

          // Burn permanent opaque black boxes over redacted regions.
          ctx.fillStyle = '#000000';
          for (const box of boxes) {
            const minX = Math.min(box.x, box.x + box.w);
            const minY = Math.min(box.y, box.y + box.h);
            const absW = Math.abs(box.w);
            const absH = Math.abs(box.h);
            const cx = minX * dpiScale;
            const cy = (baseVp.height - minY - absH) * dpiScale;
            ctx.fillRect(cx, cy, absW * dpiScale, absH * dpiScale);
          }

          const blob = await new Promise((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error(`Failed to flatten page ${i + 1}.`))),
              'image/png'
            );
          });
          const pngBytes = new Uint8Array(await blob.arrayBuffer());
          const embedded = await out.embedPng(pngBytes);
          const outPage = out.addPage([baseVp.width, baseVp.height]);
          outPage.drawImage(embedded, {
            x: 0,
            y: 0,
            width: baseVp.width,
            height: baseVp.height,
          });
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      }

      onProgress((i + 1) / pageCount);
      await new Promise((r) => setTimeout(r, 0));
    }

    return out.save();
  } finally {
    await destroyPdf(pdf);
  }
}
