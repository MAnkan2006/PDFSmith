import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import {
  getVisualPageInfo,
  hexToRgbColor,
  resolvePageSet,
  visualToPdfPoint,
} from './coords.js';

function getAnchorCenter(position, viewW, viewH, boxW, boxH, margin = 36) {
  switch (position) {
    case 'top-left':
      return { cx: margin + boxW / 2, cy: viewH - margin - boxH / 2 };
    case 'top-right':
      return { cx: viewW - margin - boxW / 2, cy: viewH - margin - boxH / 2 };
    case 'bottom-left':
      return { cx: margin + boxW / 2, cy: margin + boxH / 2 };
    case 'bottom-right':
      return { cx: viewW - margin - boxW / 2, cy: margin + boxH / 2 };
    case 'center':
    default:
      return { cx: viewW / 2, cy: viewH / 2 };
  }
}

/**
 * Compute bottom-left origin (vx, vy) so a box of (w, h) rotated by rotDeg CCW
 * has its geometric center at (cx, cy).
 */
function centeredBoxOrigin(cx, cy, w, h, rotDeg) {
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    vx: cx - (w / 2) * cos + (h / 2) * sin,
    vy: cy - (w / 2) * sin - (h / 2) * cos,
  };
}

/**
 * Add a text watermark to selected pages of a PDF.
 */
export async function addTextWatermark(
  bytes,
  {
    text = 'CONFIDENTIAL',
    size = 48,
    opacity = 0.25,
    rotation = 45,
    color = '#dc2626',
    pages = 'all',
    position = 'center',
  } = {},
  onProgress = () => {}
) {
  if (!text || !text.trim()) {
    throw new Error('Watermark text cannot be empty.');
  }

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const pdfColor = hexToRgbColor(color);
  const pageCount = doc.getPageCount();
  const targetSet = resolvePageSet(pages, pageCount);

  let textWidth;
  try {
    textWidth = font.widthOfTextAtSize(text, size);
  } catch {
    throw new Error('Watermark text contains unsupported special characters (Latin characters only).');
  }
  const textHeight = font.heightAtSize(size, { descender: false });

  for (let i = 0; i < pageCount; i++) {
    if (targetSet.has(i)) {
      const page = doc.getPage(i);
      const { viewWidth, viewHeight } = getVisualPageInfo(page);

      const drawAtCenter = (cx, cy) => {
        const { vx, vy } = centeredBoxOrigin(cx, cy, textWidth, textHeight, rotation);
        const pt = visualToPdfPoint(page, vx, vy, rotation);
        page.drawText(text, {
          x: pt.x,
          y: pt.y,
          size,
          font,
          color: pdfColor,
          opacity,
          rotate: degrees(pt.rotate),
        });
      };

      if (position === 'tile') {
        const stepX = Math.max(textWidth + 60, viewWidth / 3);
        const stepY = Math.max(textHeight + 90, viewHeight / 4);
        for (let cy = stepY / 2; cy < viewHeight; cy += stepY) {
          for (let cx = stepX / 2; cx < viewWidth; cx += stepX) {
            drawAtCenter(cx, cy);
          }
        }
      } else {
        const { cx, cy } = getAnchorCenter(position, viewWidth, viewHeight, textWidth, textHeight);
        drawAtCenter(cx, cy);
      }
    }

    onProgress((i + 1) / pageCount);
    if (i % 10 === 9) await new Promise((r) => setTimeout(r, 0));
  }

  return doc.save();
}

/**
 * Add an image watermark (PNG or JPEG) to selected pages of a PDF.
 */
export async function addImageWatermark(
  bytes,
  {
    imageBytes,
    imageType = 'image/png',
    scale = 0.4,
    opacity = 0.35,
    rotation = 0,
    pages = 'all',
    position = 'center',
  } = {},
  onProgress = () => {}
) {
  if (!imageBytes) {
    throw new Error('Select a watermark image first.');
  }

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const isJpeg = imageType === 'image/jpeg' || imageType === 'image/jpg';
  const embedded = isJpeg
    ? await doc.embedJpg(imageBytes)
    : await doc.embedPng(imageBytes);

  const pageCount = doc.getPageCount();
  const targetSet = resolvePageSet(pages, pageCount);

  for (let i = 0; i < pageCount; i++) {
    if (targetSet.has(i)) {
      const page = doc.getPage(i);
      const { viewWidth, viewHeight } = getVisualPageInfo(page);

      const targetW = viewWidth * scale;
      const aspect = embedded.height / embedded.width;
      const drawW = targetW;
      const drawH = targetW * aspect;

      const { cx, cy } = getAnchorCenter(position, viewWidth, viewHeight, drawW, drawH);
      const { vx, vy } = centeredBoxOrigin(cx, cy, drawW, drawH, rotation);
      const pt = visualToPdfPoint(page, vx, vy, rotation);

      page.drawImage(embedded, {
        x: pt.x,
        y: pt.y,
        width: drawW,
        height: drawH,
        opacity,
        rotate: degrees(pt.rotate),
      });
    }

    onProgress((i + 1) / pageCount);
    if (i % 10 === 9) await new Promise((r) => setTimeout(r, 0));
  }

  return doc.save();
}
