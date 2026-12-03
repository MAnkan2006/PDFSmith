import fs from 'fs';
import multer from 'multer';
import { ensureTempDir } from './cleanup.js';

const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100 MB

export const upload = multer({
  dest: ensureTempDir(),
  limits: { fileSize: MAX_FILE_BYTES },
  fileFilter: (req, file, cb) => {
    const isPdfMime = file.mimetype === 'application/pdf';
    const isPdfExt = (file.originalname || '').toLowerCase().endsWith('.pdf');
    if (isPdfMime || isPdfExt) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed.'));
    }
  },
});

/**
 * Verify that an uploaded file starts with the %PDF- magic header.
 */
export async function assertPdfMagicBytes(filePath) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(5);
    const { bytesRead } = await handle.read(buf, 0, 5, 0);
    if (bytesRead < 5 || buf.toString('ascii') !== '%PDF-') {
      const err = new Error('Uploaded file is not a valid PDF document.');
      err.status = 400;
      throw err;
    }
  } finally {
    await handle.close();
  }
}
