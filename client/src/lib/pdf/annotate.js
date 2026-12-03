import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { getVisualPageInfo, hexToRgbColor, visualToPdfPoint } from './coords.js';

function drawArrowPdf(page, x1, y1, x2, y2, thickness, color) {
  const start = visualToPdfPoint(page, x1, y1);
  const end = visualToPdfPoint(page, x2, y2);
  page.drawLine({
    start: { x: start.x, y: start.y },
    end: { x: end.x, y: end.y },
    thickness,
    color,
  });

  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, thickness * 4);
  for (const delta of [Math.PI / 7, -Math.PI / 7]) {
    const hx = x2 - headLen * Math.cos(angle + delta);
    const hy = y2 - headLen * Math.sin(angle + delta);
    const hp = visualToPdfPoint(page, hx, hy);
    page.drawLine({
      start: { x: end.x, y: end.y },
      end: { x: hp.x, y: hp.y },
      thickness,
      color,
    });
  }
}

/**
 * Burn per-page annotation objects (stored in visual bottom-left PDF coordinates) into a PDF.
 */
export async function applyAnnotations(bytes, annotationsByPage, onProgress = () => {}) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pageCount = doc.getPageCount();

  for (let i = 0; i < pageCount; i++) {
    const items = annotationsByPage[i] || [];
    if (items.length > 0) {
      const page = doc.getPage(i);
      const { angle } = getVisualPageInfo(page);

      for (const ann of items) {
        const color = hexToRgbColor(ann.color || '#dc2626');
        const strokeWidth = Math.max(1, Number(ann.strokeWidth) || 2);

        if (ann.type === 'highlight') {
          const minX = Math.min(ann.x, ann.x + ann.w);
          const minY = Math.min(ann.y, ann.y + ann.h);
          const absW = Math.abs(ann.w);
          const absH = Math.abs(ann.h);
          if (absW < 1 || absH < 1) continue;
          const pt = visualToPdfPoint(page, minX, minY, 0);
          page.drawRectangle({
            x: pt.x,
            y: pt.y,
            width: absW,
            height: absH,
            color,
            opacity: 0.32,
            rotate: degrees(pt.rotate),
          });
        } else if (ann.type === 'rect') {
          const minX = Math.min(ann.x, ann.x + ann.w);
          const minY = Math.min(ann.y, ann.y + ann.h);
          const absW = Math.abs(ann.w);
          const absH = Math.abs(ann.h);
          if (absW < 1 || absH < 1) continue;
          const pt = visualToPdfPoint(page, minX, minY, 0);
          page.drawRectangle({
            x: pt.x,
            y: pt.y,
            width: absW,
            height: absH,
            borderColor: color,
            borderWidth: strokeWidth,
            rotate: degrees(pt.rotate),
          });
        } else if (ann.type === 'ellipse') {
          const cx = ann.x + ann.w / 2;
          const cy = ann.y + ann.h / 2;
          const rx = Math.abs(ann.w) / 2;
          const ry = Math.abs(ann.h) / 2;
          if (rx < 1 || ry < 1) continue;
          const pt = visualToPdfPoint(page, cx, cy, 0);
          const swapped = angle === 90 || angle === 270;
          page.drawEllipse({
            x: pt.x,
            y: pt.y,
            xScale: swapped ? ry : rx,
            yScale: swapped ? rx : ry,
            borderColor: color,
            borderWidth: strokeWidth,
          });
        } else if (ann.type === 'arrow') {
          drawArrowPdf(
            page,
            ann.x,
            ann.y,
            ann.x + ann.w,
            ann.y + ann.h,
            strokeWidth,
            color
          );
        } else if (ann.type === 'pen' && Array.isArray(ann.points) && ann.points.length >= 2) {
          for (let p = 1; p < ann.points.length; p++) {
            const p0 = visualToPdfPoint(page, ann.points[p - 1].x, ann.points[p - 1].y);
            const p1 = visualToPdfPoint(page, ann.points[p].x, ann.points[p].y);
            page.drawLine({
              start: { x: p0.x, y: p0.y },
              end: { x: p1.x, y: p1.y },
              thickness: strokeWidth,
              color,
            });
          }
        } else if (ann.type === 'text' && ann.text) {
          const fontSize = Math.max(8, Number(ann.fontSize) || 14);
          const pt = visualToPdfPoint(page, ann.x, ann.y, 0);
          try {
            page.drawText(ann.text, {
              x: pt.x,
              y: pt.y,
              size: fontSize,
              font,
              color,
              rotate: degrees(pt.rotate),
            });
          } catch {
            throw new Error(
              `Text annotation "${ann.text}" contains unsupported special characters (Latin characters only).`
            );
          }
        }
      }
    }

    onProgress((i + 1) / pageCount);
    if (i % 10 === 9) await new Promise((r) => setTimeout(r, 0));
  }

  return doc.save();
}
