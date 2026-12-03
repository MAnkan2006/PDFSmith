import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Router } from 'express';
import { upload, assertPdfMagicBytes } from '../middleware/upload.js';
import { TEMP_DIR, safeUnlink, sendFileAndCleanup } from '../middleware/cleanup.js';
import {
  compressPdf,
  compressByQuality,
  compressToTargetSize,
} from '../services/ghostscript.js';

const router = Router();

function setCompressionHeaders(res, info, finalSize) {
  res.setHeader('X-Original-Bytes', String(info.origSize));
  res.setHeader('X-Compressed-Bytes', String(finalSize));
  res.setHeader('X-Compression-Passes', String(info.passes ?? 1));
  if (info.targetBytes != null) {
    res.setHeader('X-Target-Bytes', String(info.targetBytes));
    res.setHeader('X-Target-Met', String(Boolean(info.targetMet)));
  }
  if (info.alreadyUnderTarget) {
    res.setHeader('X-Already-Under-Target', 'true');
  }
  if (info.appliedDpi != null) {
    res.setHeader('X-Applied-Dpi', String(info.appliedDpi));
  }
  if (info.appliedQuality != null) {
    res.setHeader('X-Applied-Quality', String(info.appliedQuality));
  }
}

router.post('/', upload.single('file'), async (req, res) => {
  const inPath = req.file?.path;
  if (!inPath) {
    return res.status(400).json({ error: 'PDF file is required.' });
  }

  const outPath = path.join(TEMP_DIR, `compressed-${crypto.randomUUID()}.pdf`);

  try {
    await assertPdfMagicBytes(inPath);

    const { mode, targetBytes, quality, dpi, level } = req.body || {};
    let info;

    if (mode === 'target' || (targetBytes !== undefined && targetBytes !== '')) {
      info = await compressToTargetSize(inPath, outPath, targetBytes);
    } else if (mode === 'quality' || (quality !== undefined && quality !== '')) {
      info = await compressByQuality(inPath, outPath, { quality, dpi });
    } else {
      const preset = (level || 'medium').toLowerCase();
      info = await compressPdf(inPath, outPath, preset);
    }

    let sendPath = inPath;
    let finalSize = info.origSize;

    if (!info.alreadyUnderTarget && !info.keptOriginal) {
      const outStat = await fs.promises.stat(outPath);
      if (outStat.size < info.origSize) {
        sendPath = outPath;
        finalSize = outStat.size;
      }
    }

    setCompressionHeaders(res, info, finalSize);

    const base = (req.file.originalname || 'document').replace(/\.pdf$/i, '');
    sendFileAndCleanup(res, sendPath, `${base}-compressed.pdf`, [inPath, outPath]);
  } catch (err) {
    await safeUnlink(inPath, outPath);
    const status = err?.status || 500;
    const message =
      err?.code === 'ENOENT'
        ? 'Ghostscript is not installed on this server.'
        : err?.message || 'Compression failed.';
    res.status(status).json({ error: message });
  }
});

export default router;
