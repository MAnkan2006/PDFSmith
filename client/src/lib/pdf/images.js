import { PDFDocument } from 'pdf-lib';
import { destroyPdf, loadPdf } from './pdfjs.js';

const PAGE_SIZES = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
};

/**
 * Read EXIF orientation tag (1..8) from a JPEG buffer; returns 1 if absent.
 */
function getJpegExifOrientation(bytes) {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;
    if (marker === 0xffe1) {
      // APP1 Exif header
      if (offset + 8 >= view.byteLength) return 1;
      if (view.getUint32(offset + 2, false) !== 0x45786966) return 1; // "Exif"
      const tiffStart = offset + 8;
      if (tiffStart + 8 > view.byteLength) return 1;
      const little = view.getUint16(tiffStart, false) === 0x4949;
      const firstIfd = view.getUint32(tiffStart + 4, little);
      const ifdStart = tiffStart + firstIfd;
      if (ifdStart + 2 > view.byteLength) return 1;
      const entries = view.getUint16(ifdStart, little);
      for (let i = 0; i < entries; i++) {
        const entryOffset = ifdStart + 2 + i * 12;
        if (entryOffset + 12 > view.byteLength) break;
        if (view.getUint16(entryOffset, little) === 0x0112) {
          return view.getUint16(entryOffset + 8, little) || 1;
        }
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00) break;
    if (offset + 2 > view.byteLength) break;
    const len = view.getUint16(offset, false);
    if (len < 2) break;
    offset += len;
  }
  return 1;
}

/**
 * Normalize an image (apply EXIF orientation, user rotation, and convert WEBP/other formats to PNG/JPEG).
 */
async function prepareImageForPdf(file, outDoc) {
  const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
  const rotation = (((file.rotation || 0) % 360) + 360) % 360;
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  const isJpeg = mime === 'image/jpeg' || mime === 'image/jpg' || /\.jpe?g$/.test(name);
  const isPng = mime === 'image/png' || /\.png$/.test(name);

  if (rotation === 0) {
    if (isPng) {
      try {
        return await outDoc.embedPng(bytes);
      } catch {
        // Fallback to canvas normalization for unsupported PNG variants.
      }
    }
    if (isJpeg && getJpegExifOrientation(bytes) === 1) {
      try {
        return await outDoc.embedJpg(bytes);
      } catch {
        // Fallback to canvas normalization for CMYK/unusual JPEGs.
      }
    }
  }

  const blob = new Blob([bytes], { type: mime || 'image/png' });
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });

  try {
    const swap = rotation === 90 || rotation === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? bitmap.height : bitmap.width;
    canvas.height = swap ? bitmap.width : bitmap.height;

    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width / 2, canvas.height / 2);
    if (rotation !== 0) {
      ctx.rotate((rotation * Math.PI) / 180);
    }
    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);

    const targetMime = isJpeg ? 'image/jpeg' : 'image/png';
    const outBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Failed to encode "${file.name}".`))),
        targetMime,
        0.92
      );
    });
    canvas.width = 0;
    canvas.height = 0;

    const encoded = new Uint8Array(await outBlob.arrayBuffer());
    return targetMime === 'image/jpeg'
      ? await outDoc.embedJpg(encoded)
      : await outDoc.embedPng(encoded);
  } finally {
    bitmap.close();
  }
}

/**
 * Convert an ordered array of image items into a PDF Uint8Array.
 */
export async function imagesToPdf(
  files,
  { pageSize = 'A4', orientation = 'auto', margin = 24 } = {},
  onProgress = () => {}
) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('Add at least one image.');
  }

  const out = await PDFDocument.create();

  for (let i = 0; i < files.length; i++) {
    const embedded = await prepareImageForPdf(files[i], out);
    const imgW = embedded.width;
    const imgH = embedded.height;

    let pageW;
    let pageH;

    if (pageSize === 'fit') {
      pageW = imgW + margin * 2;
      pageH = imgH + margin * 2;
    } else {
      const [baseW, baseH] = PAGE_SIZES[pageSize] || PAGE_SIZES.A4;
      const useLandscape =
        orientation === 'landscape' || (orientation === 'auto' && imgW > imgH);
      pageW = useLandscape ? Math.max(baseW, baseH) : Math.min(baseW, baseH);
      pageH = useLandscape ? Math.min(baseW, baseH) : Math.max(baseW, baseH);
    }

    const page = out.addPage([pageW, pageH]);
    const availW = Math.max(1, pageW - margin * 2);
    const availH = Math.max(1, pageH - margin * 2);
    const scale = pageSize === 'fit' ? 1 : Math.min(availW / imgW, availH / imgH);

    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;

    page.drawImage(embedded, { x, y, width: drawW, height: drawH });
    onProgress((i + 1) / files.length);
    await new Promise((r) => setTimeout(r, 0));
  }

  return out.save();
}

/**
 * Render PDF pages to PNG or JPEG Blobs via pdfjs.
 * Returns Array<{ name: string, blob: Blob }>.
 */
export async function pdfToImages(
  bytes,
  { format = 'png', scale = 2, pages = null, baseName = 'page' } = {},
  onProgress = () => {}
) {
  const pdf = await loadPdf(bytes);
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const quality = format === 'jpeg' ? 0.92 : undefined;

  try {
    const targetPages =
      Array.isArray(pages) && pages.length > 0
        ? pages
        : Array.from({ length: pdf.numPages }, (_, i) => i + 1);

    const results = [];

    for (let i = 0; i < targetPages.length; i++) {
      const pageNum = targetPages[i];
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      try {
        const ctx = canvas.getContext('2d');
        if (format === 'jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        await page.render({ canvasContext: ctx, viewport }).promise;

        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error(`Failed to render page ${pageNum}.`))),
            mime,
            quality
          );
        });

        results.push({
          name: `${baseName}-page-${String(pageNum).padStart(3, '0')}.${ext}`,
          blob,
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      onProgress((i + 1) / targetPages.length);
      await new Promise((r) => setTimeout(r, 0));
    }

    return results;
  } finally {
    await destroyPdf(pdf);
  }
}
