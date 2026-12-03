import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { TEMP_DIR, safeUnlink } from '../middleware/cleanup.js';
import { resolveBinary } from './resolveBin.js';

const execFileAsync = promisify(execFile);

const PRESETS = {
  low: { quality: 88, dpi: 300, passThroughJpeg: true },
  medium: { quality: 65, dpi: 150, passThroughJpeg: false },
  high: { quality: 32, dpi: 72, passThroughJpeg: false },
};

/**
 * Ordered compression ladder from smallest output / lowest quality (index 0)
 * to highest quality / largest output (last index).
 */
const COMPRESSION_PROFILES = [
  { quality: 5,  dpi: 36,  qFactor: 2.50, cmykToRgb: true,  pdfSettings: 'screen',  chroma444: false },
  { quality: 12, dpi: 45,  qFactor: 2.10, cmykToRgb: true,  pdfSettings: 'screen',  chroma444: false },
  { quality: 20, dpi: 55,  qFactor: 1.75, cmykToRgb: true,  pdfSettings: 'screen',  chroma444: false },
  { quality: 28, dpi: 65,  qFactor: 1.45, cmykToRgb: true,  pdfSettings: 'screen',  chroma444: false },
  { quality: 36, dpi: 72,  qFactor: 1.20, cmykToRgb: true,  pdfSettings: 'screen',  chroma444: false },
  { quality: 44, dpi: 85,  qFactor: 1.00, cmykToRgb: true,  pdfSettings: 'ebook',   chroma444: false },
  { quality: 52, dpi: 100, qFactor: 0.85, cmykToRgb: false, pdfSettings: 'ebook',   chroma444: false },
  { quality: 60, dpi: 120, qFactor: 0.70, cmykToRgb: false, pdfSettings: 'ebook',   chroma444: false },
  { quality: 68, dpi: 140, qFactor: 0.55, cmykToRgb: false, pdfSettings: 'ebook',   chroma444: false },
  { quality: 76, dpi: 165, qFactor: 0.42, cmykToRgb: false, pdfSettings: 'ebook',   chroma444: false },
  { quality: 84, dpi: 200, qFactor: 0.30, cmykToRgb: false, pdfSettings: 'printer', chroma444: true },
  { quality: 92, dpi: 240, qFactor: 0.20, cmykToRgb: false, pdfSettings: 'printer', chroma444: true },
  { quality: 97, dpi: 300, qFactor: 0.12, cmykToRgb: false, pdfSettings: 'printer', chroma444: true },
];

const ALLOWED_SETTINGS = new Set(['screen', 'ebook', 'printer']);
const MAX_TARGET_PASSES = 5;
const TARGET_BUDGET_MS = 90_000;
const SINGLE_PASS_TIMEOUT_MS = 120_000;

function getGsBinary() {
  return resolveBinary({
    envVar: 'GS_BIN',
    names: process.platform === 'win32' ? ['gswin64c', 'gswin32c', 'gs'] : ['gs'],
    winSearchDirs: [{ baseDir: 'gs', prefix: 'gs', binSubDir: 'bin' }],
  });
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * Map a 1..100 quality score to Ghostscript pdfwrite parameters.
 */
function qualityToParams(quality, explicitDpi) {
  const q = clamp(Math.round(Number(quality)), 1, 100);
  // Piecewise-smooth mapping: quality 5 -> qFactor 2.5, quality 50 -> ~0.88, quality 95 -> ~0.15
  const norm = (100 - q) / 100; // 0 (best) .. 0.99 (smallest)
  const qFactor = Number((0.10 + Math.pow(norm, 1.35) * 2.55).toFixed(2));
  const derivedDpi = Math.round(36 + Math.pow(q / 100, 1.25) * 264);
  const dpi = explicitDpi != null ? clamp(Math.round(Number(explicitDpi)), 24, 300) : derivedDpi;
  const pdfSettings = q >= 78 ? 'printer' : q >= 38 ? 'ebook' : 'screen';

  return {
    quality: q,
    dpi,
    qFactor,
    cmykToRgb: q <= 45,
    pdfSettings,
    chroma444: q >= 82,
  };
}

/**
 * Execute Ghostscript pdfwrite with explicit resolution, JPEG QFactor, and -dSAFER.
 */
async function runGsPass(inPath, outPath, params, timeoutMs = SINGLE_PASS_TIMEOUT_MS) {
  const dpi = clamp(Math.round(Number(params.dpi)), 24, 600);
  const monoDpi = clamp(dpi * 2, 72, 600);
  const qFactor = clamp(Number(params.qFactor), 0.05, 3.0).toFixed(2);
  const pdfSettings = ALLOWED_SETTINGS.has(params.pdfSettings) ? params.pdfSettings : 'ebook';
  const samples = params.chroma444 ? '[1 1 1 1]' : '[2 1 1 2]';
  const passThrough = params.passThroughJpeg ? 'true' : 'false';
  const compat = params.quality >= 85 ? '1.4' : '1.5';

  const distillerDict = [
    '<<',
    `/ColorImageDict << /QFactor ${qFactor} /Blend 1 /HSamples ${samples} /VSamples ${samples} >>`,
    `/ColorACSImageDict << /QFactor ${qFactor} /Blend 1 /HSamples ${samples} /VSamples ${samples} >>`,
    `/GrayImageDict << /QFactor ${qFactor} /Blend 1 /HSamples ${samples} /VSamples ${samples} >>`,
    `/GrayACSImageDict << /QFactor ${qFactor} /Blend 1 /HSamples ${samples} /VSamples ${samples} >>`,
    '>> setdistillerparams',
  ].join(' ');

  const args = [
    '-sDEVICE=pdfwrite',
    '-dSAFER',
    `-dCompatibilityLevel=${compat}`,
    `-dPDFSETTINGS=/${pdfSettings}`,
    '-dDetectDuplicateImages=true',
    `-dPassThroughJPEGImages=${passThrough}`,
    '-dCompressFonts=true',
    '-dSubsetFonts=true',
    '-dDownsampleColorImages=true',
    '-dColorImageDownsampleType=/Bicubic',
    '-dColorImageDownsampleThreshold=1.0',
    `-dColorImageResolution=${dpi}`,
    '-dDownsampleGrayImages=true',
    '-dGrayImageDownsampleType=/Bicubic',
    '-dGrayImageDownsampleThreshold=1.0',
    `-dGrayImageResolution=${dpi}`,
    '-dDownsampleMonoImages=true',
    '-dMonoImageDownsampleThreshold=1.0',
    `-dMonoImageResolution=${monoDpi}`,
    '-dAutoFilterColorImages=false',
    '-dColorImageFilter=/DCTEncode',
    '-dAutoFilterGrayImages=false',
    '-dGrayImageFilter=/DCTEncode',
    ...(params.cmykToRgb ? ['-dConvertCMYKImagesToRGB=true'] : []),
    '-dNOPAUSE',
    '-dQUIET',
    '-dBATCH',
    `-sOutputFile=${outPath}`,
    '-c',
    distillerDict,
    '-f',
    inPath,
  ];

  await execFileAsync(getGsBinary(), args, {
    timeout: timeoutMs,
    maxBuffer: 2 * 1024 * 1024,
  });

  const stat = await fs.promises.stat(outPath);
  return stat.size;
}

/**
 * Compress a PDF toward a target byte size using bounded binary search over quality profiles.
 * Picks the highest-quality output that fits within targetBytes, or the smallest achievable output.
 */
export async function compressToTargetSize(inPath, outPath, targetBytes) {
  const target = Number(targetBytes);
  if (!Number.isFinite(target) || target < 1024) {
    const err = new Error('Target size must be at least 1 KB.');
    err.status = 400;
    throw err;
  }

  const origStat = await fs.promises.stat(inPath);
  const origSize = origStat.size;

  if (origSize <= target) {
    return {
      size: origSize,
      origSize,
      targetBytes: Math.round(target),
      targetMet: true,
      alreadyUnderTarget: true,
      appliedDpi: null,
      appliedQuality: null,
      passes: 0,
    };
  }

  const N = COMPRESSION_PROFILES.length;
  const ratio = target / origSize;
  const initialGuess = clamp(Math.round(Math.pow(ratio, 0.75) * (N - 1)), 0, N - 1);

  let low = 0;
  let high = N - 1;
  let passes = 0;
  const startTime = Date.now();
  const tested = new Set();

  let bestUnder = null; // { path, size, profile }
  let smallestOverall = null; // { path, size, profile }
  const tempPaths = new Set();

  const makeTempPath = () => {
    const p = path.join(TEMP_DIR, `gs-cand-${crypto.randomUUID()}.pdf`);
    tempPaths.add(p);
    return p;
  };

  try {
    while (low <= high && passes < MAX_TARGET_PASSES) {
      const elapsed = Date.now() - startTime;
      if (passes > 0 && elapsed >= TARGET_BUDGET_MS) break;

      const idx = passes === 0 ? initialGuess : Math.floor((low + high) / 2);
      if (tested.has(idx)) break;
      tested.add(idx);

      const profile = COMPRESSION_PROFILES[idx];
      const candPath = makeTempPath();
      const remainingMs = Math.max(15_000, TARGET_BUDGET_MS - elapsed);

      passes += 1;
      const candSize = await runGsPass(inPath, candPath, profile, remainingMs);
      const cand = { path: candPath, size: candSize, profile };

      if (!smallestOverall || candSize < smallestOverall.size) {
        const oldSmallest = smallestOverall;
        smallestOverall = cand;
        if (oldSmallest && oldSmallest.path !== bestUnder?.path) {
          await safeUnlink(oldSmallest.path);
          tempPaths.delete(oldSmallest.path);
        }
      }

      if (candSize <= target) {
        if (!bestUnder || idx > COMPRESSION_PROFILES.indexOf(bestUnder.profile)) {
          const oldBest = bestUnder;
          bestUnder = cand;
          if (oldBest && oldBest.path !== smallestOverall?.path) {
            await safeUnlink(oldBest.path);
            tempPaths.delete(oldBest.path);
          }
        }
        // Sweet spot: within 10% below target — stop early to avoid extra passes.
        if (candSize >= target * 0.9) {
          break;
        }
        low = idx + 1;
      } else {
        if (cand.path !== smallestOverall?.path && cand.path !== bestUnder?.path) {
          await safeUnlink(cand.path);
          tempPaths.delete(cand.path);
        }
        high = idx - 1;
      }
    }

    const chosen = bestUnder || smallestOverall;
    if (!chosen) {
      throw new Error('Compression produced no output.');
    }

    if (chosen.size >= origSize) {
      return {
        size: origSize,
        origSize,
        targetBytes: Math.round(target),
        targetMet: origSize <= target,
        alreadyUnderTarget: false,
        keptOriginal: true,
        appliedDpi: null,
        appliedQuality: null,
        passes,
      };
    }

    await fs.promises.rename(chosen.path, outPath);
    tempPaths.delete(chosen.path);

    return {
      size: chosen.size,
      origSize,
      targetBytes: Math.round(target),
      targetMet: chosen.size <= target,
      alreadyUnderTarget: false,
      keptOriginal: false,
      appliedDpi: chosen.profile.dpi,
      appliedQuality: chosen.profile.quality,
      passes,
    };
  } finally {
    await safeUnlink(...tempPaths);
  }
}

/**
 * Compress a PDF using an explicit quality percentage (1-100) and optional DPI override.
 */
export async function compressByQuality(inPath, outPath, { quality = 65, dpi } = {}) {
  const q = Number(quality);
  if (!Number.isFinite(q) || q < 1 || q > 100) {
    const err = new Error('Quality must be between 1 and 100.');
    err.status = 400;
    throw err;
  }

  if (dpi !== undefined && dpi !== null && dpi !== '') {
    const d = Number(dpi);
    if (!Number.isFinite(d) || d < 24 || d > 300) {
      const err = new Error('DPI must be between 24 and 300.');
      err.status = 400;
      throw err;
    }
  }

  const origStat = await fs.promises.stat(inPath);
  const params = qualityToParams(q, dpi);
  const outSize = await runGsPass(inPath, outPath, params);

  return {
    size: Math.min(outSize, origStat.size),
    origSize: origStat.size,
    targetBytes: null,
    targetMet: null,
    alreadyUnderTarget: false,
    appliedDpi: outSize < origStat.size ? params.dpi : null,
    appliedQuality: outSize < origStat.size ? params.quality : null,
    passes: 1,
  };
}

/**
 * Legacy preset compression ('low' | 'medium' | 'high').
 */
export async function compressPdf(inPath, outPath, level = 'medium') {
  const preset = PRESETS[level];
  if (!preset) {
    const err = new Error('Invalid compression level. Use low, medium, or high.');
    err.status = 400;
    throw err;
  }

  const origStat = await fs.promises.stat(inPath);
  const params = {
    ...qualityToParams(preset.quality, preset.dpi),
    passThroughJpeg: preset.passThroughJpeg,
  };
  const outSize = await runGsPass(inPath, outPath, params);

  return {
    size: Math.min(outSize, origStat.size),
    origSize: origStat.size,
    targetBytes: null,
    targetMet: null,
    alreadyUnderTarget: false,
    appliedDpi: outSize < origStat.size ? params.dpi : null,
    appliedQuality: outSize < origStat.size ? params.quality : null,
    passes: 1,
  };
}
