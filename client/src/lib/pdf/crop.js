import { PDFDocument } from 'pdf-lib';
import { resolvePageSet, visualMarginsToCropBox } from './coords.js';

const PT_PER_MM = 72 / 25.4;

export function toPoints(value, unit = 'mm') {
  const n = Number(value) || 0;
  return unit === 'mm' ? n * PT_PER_MM : n;
}

/**
 * Crop margins on selected pages of a PDF using both setCropBox and setMediaBox.
 */
export async function cropPages(
  bytes,
  { top = 0, right = 0, bottom = 0, left = 0, unit = 'mm', pages = 'all' } = {},
  onProgress = () => {}
) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const pageCount = doc.getPageCount();
  const targetSet = resolvePageSet(pages, pageCount);

  const marginsPt = {
    top: Math.max(0, toPoints(top, unit)),
    right: Math.max(0, toPoints(right, unit)),
    bottom: Math.max(0, toPoints(bottom, unit)),
    left: Math.max(0, toPoints(left, unit)),
  };

  for (let i = 0; i < pageCount; i++) {
    if (targetSet.has(i)) {
      const page = doc.getPage(i);
      const box = visualMarginsToCropBox(page, marginsPt);
      page.setCropBox(box.x, box.y, box.width, box.height);
      page.setMediaBox(box.x, box.y, box.width, box.height);
    }

    onProgress((i + 1) / pageCount);
    if (i % 15 === 14) await new Promise((r) => setTimeout(r, 0));
  }

  return doc.save();
}
