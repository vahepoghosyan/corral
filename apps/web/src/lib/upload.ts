import { LIMITS, type ApiError, type AttachmentDto } from '@corral/shared';

const MB = 1024 * 1024;
/** Types the server shows inline; it decides by content, this only gives early feedback. */
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** Early client-side check of the 3.4 limits (the server enforces them again). */
export function uploadProblem(file: File): string | null {
  if (file.size === 0) return 'The file is empty';
  if (IMAGE_TYPES.has(file.type) && file.size > LIMITS.IMAGE_MAX_BYTES) return `Images are limited to ${LIMITS.IMAGE_MAX_BYTES / MB} MB`;
  if (file.size > LIMITS.FILE_MAX_BYTES) return `Files are limited to ${LIMITS.FILE_MAX_BYTES / MB} MB`;
  return null;
}

/** Uploads one file to a chat with progress (fetch cannot report upload progress). */
export function uploadAttachment(chatId: string, file: File, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<AttachmentDto> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/chats/${chatId}/attachments`);
    xhr.withCredentials = true;
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.response as AttachmentDto);
      const body = xhr.response as ApiError | null;
      reject(new Error(Array.isArray(body?.message) ? body.message.join(', ') : (body?.message ?? `Upload failed (${xhr.status})`)));
    };
    xhr.onerror = () => reject(new Error('Upload failed (network)'));
    xhr.onabort = () => reject(new Error('Upload cancelled'));
    signal.addEventListener('abort', () => xhr.abort());
    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}
