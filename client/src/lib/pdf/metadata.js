import { PDFDocument, PDFName } from 'pdf-lib';

/**
 * Read Info dictionary metadata from a PDF.
 */
export async function readPdfMetadata(bytes) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const hasXmp = doc.catalog.has(PDFName.of('Metadata'));
  return {
    pageCount: doc.getPageCount(),
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    keywords: doc.getKeywords() || '',
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
    hasXmp,
  };
}

/**
 * Update Info dictionary metadata fields on a PDF.
 */
export async function updatePdfMetadata(bytes, { title = '', author = '', subject = '', keywords = '' }) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  doc.setTitle(title);
  doc.setAuthor(author);
  doc.setSubject(subject);
  const kwList = String(keywords)
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  doc.setKeywords(kwList);
  return doc.save();
}

/**
 * Strip Info dictionary fields, timestamps, and XMP Metadata stream from a PDF.
 */
export async function stripPdfMetadata(bytes) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('');
  doc.setProducer('');

  const infoDict = doc.getInfoDict();
  for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']) {
    infoDict.delete(PDFName.of(key));
  }
  doc.catalog.delete(PDFName.of('Metadata'));

  return doc.save();
}
