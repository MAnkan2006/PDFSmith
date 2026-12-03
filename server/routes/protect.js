import path from 'path';
import crypto from 'crypto';
import { Router } from 'express';
import { upload, assertPdfMagicBytes } from '../middleware/upload.js';
import { TEMP_DIR, safeUnlink, sendFileAndCleanup } from '../middleware/cleanup.js';
import { encrypt } from '../services/qpdf.js';

const router = Router();

router.post('/', upload.single('file'), async (req, res) => {
  const inPath = req.file?.path;
  if (!inPath) {
    return res.status(400).json({ error: 'PDF file is required.' });
  }

  const outPath = path.join(TEMP_DIR, `protected-${crypto.randomUUID()}.pdf`);

  try {
    await assertPdfMagicBytes(inPath);
    const password = req.body?.password;
    await encrypt(inPath, outPath, password);

    const base = (req.file.originalname || 'document').replace(/\.pdf$/i, '');
    sendFileAndCleanup(res, outPath, `${base}-protected.pdf`, [inPath, outPath]);
  } catch (err) {
    await safeUnlink(inPath, outPath);
    const status = err?.status || 500;
    const message =
      err?.code === 'ENOENT'
        ? 'qpdf is not installed on this server.'
        : err?.message || 'Failed to protect PDF.';
    res.status(status).json({ error: message });
  }
});

export default router;
