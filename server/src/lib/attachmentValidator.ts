import path from 'node:path';

export const ALLOWED_ATTACHMENT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_ATTACHMENTS_PER_MESSAGE = 3;

const EXT_BY_MIME: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

export interface ValidatedAttachment {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  content: Buffer;
}

export function sanitizeAttachmentFileName(rawName: string, mimeType: string): string {
  const base = path.basename(String(rawName || 'attachment')).slice(0, 120);
  let clean = '';
  for (let i = 0; i < base.length; i += 1) {
    const ch = base[i];
    const ok =
      (ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= '0' && ch <= '9') ||
      ch === '.' ||
      ch === '_' ||
      ch === '-';
    clean += ok ? ch : '_';
  }
  const normalized = clean.replace(/\.{2,}/g, '.').replace(/^[._-]+/, '') || 'evidence';
  const expectedExts = EXT_BY_MIME[mimeType] || [];
  const lower = normalized.toLowerCase();
  if (expectedExts.some((ext) => lower.endsWith(ext))) {
    return normalized;
  }
  return `${normalized}${expectedExts[0] || ''}`;
}

function matchesMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/**
 * Validates a base64-encoded private support attachment against MIME allowlist,
 * extension consistency, size cap, and real file magic bytes.
 * Rejects SVGs, HTML, executables, and arbitrary external URLs.
 */
export function validateBase64Attachment(input: {
  fileName: string;
  mimeType: string;
  dataBase64: string;
}): ValidatedAttachment {
  const mimeType = String(input.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_ATTACHMENT_MIMES.has(mimeType)) {
    throw new Error('Unsupported attachment type. Only PDF, PNG, JPEG, and WebP files are allowed.');
  }
  const rawB64 = String(input.dataBase64 || '').trim();
  const commaIdx = rawB64.indexOf(',');
  const cleaned = rawB64.startsWith('data:') && commaIdx !== -1 ? rawB64.slice(commaIdx + 1) : rawB64;
  if (!cleaned || cleaned.length > Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 16) {
    throw new Error('Attachment exceeds maximum allowed size of 2 MB.');
  }
  const content = Buffer.from(cleaned, 'base64');
  if (content.length === 0 || content.length > MAX_ATTACHMENT_BYTES) {
    throw new Error('Attachment exceeds maximum allowed size of 2 MB.');
  }
  if (!matchesMagicBytes(content, mimeType)) {
    throw new Error('Attachment file content does not match the declared file type.');
  }
  return {
    fileName: sanitizeAttachmentFileName(input.fileName, mimeType),
    mimeType,
    sizeBytes: content.length,
    content,
  };
}
