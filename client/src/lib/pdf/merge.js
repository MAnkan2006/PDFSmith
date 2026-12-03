import { PDFDocument } from 'pdf-lib';

/**
 * Inspect a PDF buffer to verify it can be loaded without encryption errors.
 * Returns { ok: true, pageCount } or { ok: false, encrypted: boolean, error: string }.
 */
export async function validatePdfForMerge(bytes) {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    return { ok: true, pageCount: doc.getPageCount() };
  } catch (err) {
    const msg = err?.message || '';
    const encrypted =
      err?.name === 'EncryptedPDFError' || /encrypt|password/i.test(msg);
    return {
      ok: false,
      encrypted,
      error: encrypted
        ? 'This PDF is password-protected.'
        : 'Could not read PDF (file may be corrupted).',
    };
  }
}

/**
 * Merge an ordered list of PDF byte arrays into a single PDFDocument.
 * Calls onProgress with values from 0 to 1.
 */
export async function mergePdfs(byteArrays, onProgress = () => {}) {
  if (!Array.isArray(byteArrays) || byteArrays.length < 2) {
    throw new Error('Select at least 2 valid PDF files to merge.');
  }

  const out = await PDFDocument.create();

  for (let i = 0; i < byteArrays.length; i++) {
    const src = await PDFDocument.load(byteArrays[i], { ignoreEncryption: false });
    const pages = await out.copyPages(src, src.getPageIndices());
    for (const page of pages) {
      out.addPage(page);
    }
    onProgress((i + 1) / byteArrays.length);
    // Yield to browser so progress UI repaints smoothly between large files.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  return out.save();
}
