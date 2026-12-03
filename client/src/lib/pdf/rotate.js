import { PDFDocument, degrees } from 'pdf-lib';

const A4_SIZE = [595.28, 841.89];

export function normalizeAngle(angle) {
  return (((angle % 360) + 360) % 360);
}

/**
 * Build a new PDF from a visual page model:
 *   model: Array<{ srcIndex: number | null, rotation?: number, blank?: boolean }>
 */
export async function applyPageModel(bytes, model, onProgress = () => {}) {
  if (!Array.isArray(model) || model.length === 0) {
    throw new Error('At least one page is required to build the PDF.');
  }

  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const out = await PDFDocument.create();

  // Determine fallback page size from first non-blank entry in model (or A4).
  let fallbackSize = A4_SIZE;
  const firstSrcEntry = model.find((m) => !m.blank && Number.isInteger(m.srcIndex));
  if (firstSrcEntry) {
    const p = src.getPage(firstSrcEntry.srcIndex);
    fallbackSize = [p.getWidth(), p.getHeight()];
  }

  let prevSize = fallbackSize;

  for (let i = 0; i < model.length; i++) {
    const entry = model[i];
    const delta = entry.rotation || 0;

    if (entry.blank) {
      const blankPage = out.addPage(prevSize);
      if (delta !== 0) {
        blankPage.setRotation(degrees(normalizeAngle(delta)));
      }
    } else {
      const [copied] = await out.copyPages(src, [entry.srcIndex]);
      const baseAngle = copied.getRotation().angle || 0;
      const finalAngle = normalizeAngle(baseAngle + delta);
      copied.setRotation(degrees(finalAngle));
      out.addPage(copied);
      prevSize = [copied.getWidth(), copied.getHeight()];
    }

    onProgress((i + 1) / model.length);
    if (i % 10 === 9) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return out.save();
}
