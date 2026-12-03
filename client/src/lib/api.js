const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

function parseFilename(disposition) {
  if (!disposition) return null;
  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utfMatch) return decodeURIComponent(utfMatch[1]);
  const quoted = /filename="([^"]+)"/i.exec(disposition);
  if (quoted) return quoted[1];
  const plain = /filename=([^;]+)/i.exec(disposition);
  return plain ? plain[1].trim() : null;
}

/**
 * POST a PDF file + extra form fields via XHR with upload progress and JSON error parsing.
 */
export function postFile(url, fileOrBytes, fields = {}, { onUploadProgress } = {}) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    if (fileOrBytes instanceof File || fileOrBytes instanceof Blob) {
      form.append('file', fileOrBytes, fileOrBytes.name || 'document.pdf');
    } else if (fileOrBytes?.bytes) {
      const blob = new Blob([fileOrBytes.bytes], { type: 'application/pdf' });
      form.append('file', blob, fileOrBytes.name || 'document.pdf');
    } else {
      reject(new Error('No file provided.'));
      return;
    }

    for (const [key, val] of Object.entries(fields)) {
      if (val !== undefined && val !== null) {
        form.append(key, String(val));
      }
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}${url}`);
    xhr.responseType = 'blob';

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onUploadProgress) {
        onUploadProgress((e.loaded / e.total) * 100);
      }
    };

    xhr.onload = async () => {
      const blob = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) {
        const filename = parseFilename(xhr.getResponseHeader('Content-Disposition'));
        resolve({
          blob,
          filename,
          size: blob.size,
          getHeader: (name) => xhr.getResponseHeader(name),
        });
        return;
      }

      let message = `Request failed (${xhr.status})`;
      try {
        const text = await blob.text();
        const parsed = JSON.parse(text);
        if (parsed?.error) message = parsed.error;
      } catch {
        // Non-JSON error body
      }
      reject(new Error(message));
    };

    xhr.onerror = () => {
      reject(new Error('Network error: could not reach the processing server.'));
    };

    xhr.send(form);
  });
}
