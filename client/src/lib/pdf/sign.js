import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { visualToPdfPoint } from './coords.js';

function canvasToPngData(canvas) {
  return new Promise((resolve, reject) => {
    const dataUrl = canvas.toDataURL('image/png');
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('Failed to export signature image.'));
        return;
      }
      const pngBytes = new Uint8Array(await blob.arrayBuffer());
      resolve({ pngBytes, dataUrl, width: canvas.width, height: canvas.height });
    }, 'image/png');
  });
}

/**
 * Crop transparent padding around a drawn/typed signature canvas.
 */
export async function trimTransparentCanvas(srcCanvas, padding = 8) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d');
  const data = ctx.getImageData(0, 0, w, h).data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new Error('Draw or enter a signature first.');
  }

  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(w - cropX, maxX - minX + 1 + padding * 2);
  const cropH = Math.min(h - cropY, maxY - minY + 1 + padding * 2);

  const out = document.createElement('canvas');
  out.width = cropW;
  out.height = cropH;
  out.getContext('2d').drawImage(srcCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  try {
    return await canvasToPngData(out);
  } finally {
    out.width = 0;
    out.height = 0;
  }
}

export async function renderTypedSignaturePng(text, fontCss, color = '#0f172a') {
  const clean = (text || '').trim();
  if (!clean) throw new Error('Enter your name to generate a signature.');

  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  ctx.font = fontCss;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, canvas.width / 2, canvas.height / 2);

  try {
    return await trimTransparentCanvas(canvas, 12);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function convertImageToSignaturePng(bytes, mime = 'image/png', removeWhiteBg = true) {
  const blob = new Blob([bytes], { type: mime || 'image/png' });
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  try {
    if (removeWhiteBg) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 232 && d[i + 1] > 232 && d[i + 2] > 232) {
          d[i + 3] = 0;
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }
    return await trimTransparentCanvas(canvas, 6);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Embed placed signatures (and optional date stamps) onto a PDF.
 * placements: Array<{ pageIndex, x, y, width, height, pngBytes, dateStamp? }>
 */
export async function applySignatures(bytes, placements, onProgress = () => {}) {
  if (!Array.isArray(placements) || placements.length === 0) {
    throw new Error('Place at least one signature on the PDF.');
  }

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const page = doc.getPage(p.pageIndex);
    const pngImage = await doc.embedPng(p.pngBytes);
    const pt = visualToPdfPoint(page, p.x, p.y, 0);

    page.drawImage(pngImage, {
      x: pt.x,
      y: pt.y,
      width: p.width,
      height: p.height,
      rotate: degrees(pt.rotate),
    });

    if (p.dateStamp) {
      const datePt = visualToPdfPoint(page, p.x, Math.max(4, p.y - 12), 0);
      page.drawText(p.dateStamp, {
        x: datePt.x,
        y: datePt.y,
        size: 9,
        font,
        color: rgb(0.25, 0.29, 0.36),
        rotate: degrees(datePt.rotate),
      });
    }

    onProgress((i + 1) / placements.length);
  }

  return doc.save();
}
