/**
 * Extract visual lines of text from a single pdfjs page.
 */
export async function extractPageLines(pdf, pageNumber) {
  if (!pdf || pageNumber < 1 || pageNumber > pdf.numPages) return [];
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();

  const items = [];
  for (const item of content.items) {
    if (!item.str) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    items.push({ str: item.str, x, y });
  }

  // Group into lines by baseline Y descending (PDF bottom-left origin).
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of items) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= 4) {
      last.parts.push(it);
    } else {
      lines.push({ y: it.y, parts: [it] });
    }
  }

  return lines
    .map((line) => {
      line.parts.sort((a, b) => a.x - b.x);
      return line.parts.map((p) => p.str).join(' ').replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}

/**
 * Compute an LCS line diff between two arrays of strings.
 * Returns Array<{ type: 'same'|'add'|'remove', text: string }>.
 */
export function diffLines(a, b) {
  const n = a.length;
  const m = b.length;

  // Guard against huge pages exhausting DP memory.
  if (n * m > 400_000) {
    const out = [];
    const maxLen = Math.max(n, m);
    for (let i = 0; i < maxLen; i++) {
      if (i < n && i < m && a[i] === b[i]) {
        out.push({ type: 'same', text: a[i] });
      } else {
        if (i < n) out.push({ type: 'remove', text: a[i] });
        if (i < m) out.push({ type: 'add', text: b[i] });
      }
    }
    return out;
  }

  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const diff = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      diff.push({ type: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'remove', text: a[i] });
      i++;
    } else {
      diff.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < n) diff.push({ type: 'remove', text: a[i++] });
  while (j < m) diff.push({ type: 'add', text: b[j++] });
  return diff;
}

/**
 * Render a pixel-difference overlay between pageNumber of pdfA and pdfB onto outCanvas.
 */
export async function renderDifferenceOverlay(pdfA, pdfB, pageNumber, outCanvas, targetWidth = 640) {
  const pageA = pageNumber <= pdfA.numPages ? await pdfA.getPage(pageNumber) : null;
  const pageB = pageNumber <= pdfB.numPages ? await pdfB.getPage(pageNumber) : null;
  const refPage = pageA || pageB;
  if (!refPage) return;

  const baseVp = refPage.getViewport({ scale: 1 });
  const scale = targetWidth / baseVp.width;

  const vpA = pageA ? pageA.getViewport({ scale }) : refPage.getViewport({ scale });
  const vpB = pageB ? pageB.getViewport({ scale }) : refPage.getViewport({ scale });

  const w = Math.max(1, Math.floor(Math.max(vpA.width, vpB.width)));
  const h = Math.max(1, Math.floor(Math.max(vpA.height, vpB.height)));

  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d');
  outCtx.fillStyle = '#ffffff';
  outCtx.fillRect(0, 0, w, h);

  if (pageA) {
    await pageA.render({ canvasContext: outCtx, viewport: vpA }).promise;
  }

  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  try {
    const tmpCtx = tmp.getContext('2d');
    tmpCtx.fillStyle = '#ffffff';
    tmpCtx.fillRect(0, 0, w, h);
    if (pageB) {
      await pageB.render({ canvasContext: tmpCtx, viewport: vpB }).promise;
    }

    outCtx.save();
    outCtx.globalCompositeOperation = 'difference';
    outCtx.drawImage(tmp, 0, 0);
    outCtx.restore();
  } finally {
    tmp.width = 0;
    tmp.height = 0;
  }
}
