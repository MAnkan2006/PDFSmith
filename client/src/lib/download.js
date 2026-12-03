import JSZip from 'jszip';
import { saveAs } from 'file-saver';

/**
 * Trigger a browser download from a Uint8Array, ArrayBuffer, or Blob.
 */
export function saveBytes(bytes, filename, mime = 'application/pdf') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  saveAs(blob, filename);
  return blob.size;
}

/**
 * Bundle multiple { name, bytes } entries into a ZIP archive and download it.
 */
export async function zipAndSave(files, zipName = 'pdfforge-output.zip', onProgress) {
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.name, file.bytes ?? file.blob);
  }

  const blob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (metadata) => {
      if (onProgress) onProgress(metadata.percent);
    }
  );

  saveAs(blob, zipName);
  return blob.size;
}

/**
 * Format byte count into human-readable units.
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** i;
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}
