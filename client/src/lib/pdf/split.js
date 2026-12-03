import { PDFDocument } from 'pdf-lib';

/*
 * Example inputs for parseRanges(str, pageCount):
 *   parseRanges("1-3, 5, 8-10", 10)  -> [[0, 1, 2], [4], [7, 8, 9]]
 *   parseRanges("2, 4-20", 6)        -> [[1], [3, 4, 5]]  (clamps upper bound to pageCount)
 *   parseRanges("5-2", 10)           -> throws Error ("Invalid range '5-2': start cannot exceed end.")
 *   parseRanges("12-15", 10)         -> throws Error ("Range '12-15' is outside the 10-page document.")
 *   parseRanges("abc", 10)           -> throws Error ("Invalid range token 'abc'. Use numbers like 1-3, 5.")
 */

/**
 * Parse a 1-based page range string into an array of 0-based page index arrays.
 */
export function parseRanges(str, pageCount) {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error('Document has no pages.');
  }
  const trimmed = (str || '').trim();
  if (!trimmed) {
    throw new Error('Enter at least one page or range (e.g. 1-3, 5).');
  }

  const tokens = trimmed.split(',').map((t) => t.trim());
  if (tokens.some((t) => t === '')) {
    throw new Error('Remove empty commas from the page range.');
  }

  const groups = [];

  for (const token of tokens) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!match) {
      throw new Error(`Invalid range token "${token}". Use numbers like 1-3, 5.`);
    }

    const start = Number(match[1]);
    const end = match[2] !== undefined ? Number(match[2]) : start;

    if (start < 1 || end < 1) {
      throw new Error(`Page numbers must be 1 or greater ("${token}").`);
    }
    if (start > end) {
      throw new Error(`Invalid range "${token}": start page cannot exceed end page.`);
    }
    if (start > pageCount) {
      throw new Error(
        `Range "${token}" is outside the ${pageCount}-page document.`
      );
    }

    const clampedEnd = Math.min(end, pageCount);
    const indices = [];
    for (let p = start; p <= clampedEnd; p++) {
      indices.push(p - 1);
    }
    groups.push(indices);
  }

  return groups;
}

/**
 * Build a new PDF containing the specified 0-based page indices from a loaded PDFDocument.
 */
async function buildSubPdf(srcDoc, indices) {
  const out = await PDFDocument.create();
  const copied = await out.copyPages(srcDoc, indices);
  for (const page of copied) {
    out.addPage(page);
  }
  return out.save();
}

/**
 * Split a PDF into one PDF per range array.
 * Returns [{ name, bytes }].
 */
export async function splitByRanges(
  bytes,
  ranges,
  baseName = 'document',
  onProgress = () => {}
) {
  if (!Array.isArray(ranges) || ranges.length === 0) {
    throw new Error('No valid page ranges provided.');
  }
  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const results = [];

  for (let i = 0; i < ranges.length; i++) {
    const group = ranges[i];
    if (!group || group.length === 0) continue;
    const outBytes = await buildSubPdf(src, group);
    const first = group[0] + 1;
    const last = group[group.length - 1] + 1;
    const suffix = first === last ? `p${first}` : `p${first}-${last}`;
    results.push({
      name: `${baseName}-${suffix}.pdf`,
      bytes: outBytes,
    });
    onProgress((i + 1) / ranges.length);
    await new Promise((r) => setTimeout(r, 0));
  }

  return results;
}

/**
 * Split a PDF into fixed chunks of n pages.
 * Returns [{ name, bytes }].
 */
export async function splitEveryN(
  bytes,
  n,
  baseName = 'document',
  onProgress = () => {}
) {
  const step = Number(n);
  if (!Number.isInteger(step) || step < 1) {
    throw new Error('Pages per file must be at least 1.');
  }

  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const total = src.getPageCount();
  const chunks = [];

  for (let start = 0; start < total; start += step) {
    const indices = [];
    for (let i = start; i < Math.min(start + step, total); i++) {
      indices.push(i);
    }
    chunks.push(indices);
  }

  const results = [];
  for (let i = 0; i < chunks.length; i++) {
    const outBytes = await buildSubPdf(src, chunks[i]);
    results.push({
      name: `${baseName}-part-${i + 1}.pdf`,
      bytes: outBytes,
    });
    onProgress((i + 1) / chunks.length);
    await new Promise((r) => setTimeout(r, 0));
  }

  return results;
}

/**
 * Extract specific 0-based page indices into a single PDF Uint8Array.
 */
export async function extractPages(bytes, indices) {
  if (!Array.isArray(indices) || indices.length === 0) {
    throw new Error('Select at least one page to extract.');
  }
  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  return buildSubPdf(src, indices);
}
