import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { getVisualPageInfo, hexToRgbColor, visualToPdfPoint } from './coords.js';

export function formatPageNumberLabel(format, n, total) {
  switch (format) {
    case 'n':
      return String(n);
    case 'n / N':
      return `${n} / ${total}`;
    case 'Page n of N':
    default:
      return `Page ${n} of ${total}`;
  }
}

/**
 * Add page numbers to a PDF, respecting existing /Rotate and /CropBox.
 */
export async function addPageNumbers(
  bytes,
  {
    position = 'bottom-center',
    format = 'Page n of N',
    start = 1,
    fontSize = 12,
    skipFirst = false,
    margin = 24,
    color = '#334155',
  } = {},
  onProgress = () => {}
) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pdfColor = hexToRgbColor(color);
  const totalPages = doc.getPageCount();
  const effectiveTotal = start - 1 + (skipFirst ? Math.max(0, totalPages - 1) : totalPages);

  for (let i = 0; i < totalPages; i++) {
    if (!(skipFirst && i === 0)) {
      const page = doc.getPage(i);
      const { viewWidth, viewHeight } = getVisualPageInfo(page);
      const displayNum = start + (skipFirst ? i - 1 : i);
      const label = formatPageNumberLabel(format, displayNum, effectiveTotal);
      const textWidth = font.widthOfTextAtSize(label, fontSize);
      const textHeight = font.heightAtSize(fontSize, { descender: false });

      const isTop = position.startsWith('top-');
      const vy = isTop ? viewHeight - margin - textHeight : margin;

      let vx;
      if (position.endsWith('-left')) {
        vx = margin;
      } else if (position.endsWith('-right')) {
        vx = viewWidth - margin - textWidth;
      } else {
        vx = (viewWidth - textWidth) / 2;
      }

      const pt = visualToPdfPoint(page, vx, vy, 0);
      page.drawText(label, {
        x: pt.x,
        y: pt.y,
        size: fontSize,
        font,
        color: pdfColor,
        rotate: degrees(pt.rotate),
      });
    }

    onProgress((i + 1) / totalPages);
    if (i % 15 === 14) await new Promise((r) => setTimeout(r, 0));
  }

  return doc.save();
}
