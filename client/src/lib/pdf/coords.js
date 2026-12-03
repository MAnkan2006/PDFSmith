import { rgb } from 'pdf-lib';

export function normalizeAngle(angle) {
  return (((angle % 360) + 360) % 360);
}

/**
 * Convert a #RRGGBB hex string into a pdf-lib rgb() color.
 */
export function hexToRgbColor(hex = '#000000') {
  const clean = (hex || '#000000').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0
  );
}

/**
 * Return visual dimensions (accounting for /CropBox and /Rotate) for a pdf-lib PDFPage.
 */
export function getVisualPageInfo(page) {
  const crop = page.getCropBox();
  const angle = normalizeAngle(page.getRotation().angle || 0);
  const swapped = angle === 90 || angle === 270;
  return {
    crop,
    angle,
    viewWidth: swapped ? crop.height : crop.width,
    viewHeight: swapped ? crop.width : crop.height,
  };
}

/**
 * Transform visual bottom-left coordinates (vx, vy) and visual CCW rotation (vRotate)
 * into unrotated pdf-lib page coordinates { x, y, rotate }.
 */
export function visualToPdfPoint(page, vx, vy, vRotate = 0) {
  const { crop, angle } = getVisualPageInfo(page);

  if (angle === 90) {
    return {
      x: crop.x + crop.width - vy,
      y: crop.y + vx,
      rotate: normalizeAngle(vRotate + 90),
    };
  }
  if (angle === 180) {
    return {
      x: crop.x + crop.width - vx,
      y: crop.y + crop.height - vy,
      rotate: normalizeAngle(vRotate + 180),
    };
  }
  if (angle === 270) {
    return {
      x: crop.x + vy,
      y: crop.y + crop.height - vx,
      rotate: normalizeAngle(vRotate + 270),
    };
  }

  return {
    x: crop.x + vx,
    y: crop.y + vy,
    rotate: normalizeAngle(vRotate),
  };
}

/**
 * Map visual crop margins { top, right, bottom, left } (in pt) onto unrotated PDF box { x, y, width, height }.
 */
export function visualMarginsToCropBox(page, { top = 0, right = 0, bottom = 0, left = 0 }) {
  const { crop, angle } = getVisualPageInfo(page);

  let trimLeft = left;
  let trimRight = right;
  let trimBottom = bottom;
  let trimTop = top;

  if (angle === 90) {
    trimLeft = top;
    trimRight = bottom;
    trimBottom = left;
    trimTop = right;
  } else if (angle === 180) {
    trimLeft = right;
    trimRight = left;
    trimBottom = top;
    trimTop = bottom;
  } else if (angle === 270) {
    trimLeft = bottom;
    trimRight = top;
    trimBottom = right;
    trimTop = left;
  }

  const nextX = crop.x + trimLeft;
  const nextY = crop.y + trimBottom;
  const nextW = crop.width - trimLeft - trimRight;
  const nextH = crop.height - trimBottom - trimTop;

  if (nextW < 10 || nextH < 10) {
    throw new Error('Crop margins are too large for this page size.');
  }

  return { x: nextX, y: nextY, width: nextW, height: nextH };
}

/**
 * Parse a 1-based page selection ("all" or "1-3, 5") into a Set of 0-based page indices.
 */
export function resolvePageSet(pagesSpec, pageCount) {
  if (!pagesSpec || pagesSpec === 'all') {
    return new Set(Array.from({ length: pageCount }, (_, i) => i));
  }
  if (Array.isArray(pagesSpec)) {
    return new Set(pagesSpec.filter((i) => i >= 0 && i < pageCount));
  }
  const set = new Set();
  const tokens = String(pagesSpec)
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  for (const token of tokens) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!m) throw new Error(`Invalid page range "${token}".`);
    const start = Math.max(1, Number(m[1]));
    const end = Math.min(pageCount, m[2] ? Number(m[2]) : start);
    if (start > end) throw new Error(`Invalid page range "${token}".`);
    for (let p = start; p <= end; p++) set.add(p - 1);
  }
  return set;
}
