import fs from 'fs';
import path from 'path';
import os from 'os';

export const TEMP_DIR = path.join(os.tmpdir(), 'pdfforge');
const MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

export function ensureTempDir() {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
  return TEMP_DIR;
}

export async function safeUnlink(...paths) {
  await Promise.all(
    paths
      .filter(Boolean)
      .map((p) =>
        fs.promises.unlink(p).catch((err) => {
          if (err?.code !== 'ENOENT') {
            console.error(`Failed to remove temp file ${p}:`, err.message);
          }
        })
      )
  );
}

/**
 * Stream a processed PDF to the client and delete temp files only after streaming finishes or closes.
 */
export function sendFileAndCleanup(res, outPath, downloadName, cleanupPaths = []) {
  let cleaned = false;
  const doCleanup = () => {
    if (cleaned) return;
    cleaned = true;
    safeUnlink(...cleanupPaths);
  };

  res.once('close', doCleanup);
  res.download(outPath, downloadName, (err) => {
    doCleanup();
    if (err && !res.headersSent) {
      res.status(500).json({ error: 'Failed to send processed file.' });
    }
  });
}

/**
 * Periodically remove orphaned temp files inside TEMP_DIR older than 10 minutes.
 */
export function startTempSweep() {
  ensureTempDir();
  const timer = setInterval(async () => {
    try {
      const entries = await fs.promises.readdir(TEMP_DIR);
      const now = Date.now();
      await Promise.all(
        entries.map(async (name) => {
          const full = path.join(TEMP_DIR, name);
          try {
            const stat = await fs.promises.stat(full);
            if (stat.isFile() && now - stat.mtimeMs > MAX_AGE_MS) {
              await safeUnlink(full);
            }
          } catch {
            // Ignore files already deleted by active handlers.
          }
        })
      );
    } catch (err) {
      console.error('Temp sweep error:', err.message);
    }
  }, MAX_AGE_MS);

  timer.unref();
  return timer;
}
