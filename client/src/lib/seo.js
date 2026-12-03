const DEFAULT_TITLE = "PageSmith by ManTools' — Free Online PDF Tools";
const DEFAULT_DESC =
  'Merge, split, organize, convert, watermark, sign, redact, OCR, compress, and protect PDFs with privacy-first browser processing.';

export function updateDocumentSeo(title = DEFAULT_TITLE, description = DEFAULT_DESC) {
  document.title = title;
  let meta = document.querySelector('meta[name="description"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'description');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', description);
}
