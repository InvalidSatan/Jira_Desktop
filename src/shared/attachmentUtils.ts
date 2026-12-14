import type { IssueAttachment } from './types';

export type AttachmentPreviewKind = 'image' | 'text' | 'pdf' | 'binary';

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'avif',
]);

const TEXT_EXTENSIONS = new Set([
  'txt',
  'log',
  'md',
  'markdown',
  'json',
  'csv',
  'tsv',
  'xml',
  'yml',
  'yaml',
  'ini',
  'cfg',
  'conf',
  'env',
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'cs',
  'c',
  'cpp',
  'h',
  'hpp',
  'sql',
  'sh',
  'bash',
  'ps1',
  'bat',
  'cmd',
  'html',
  'htm',
  'css',
  'scss',
  'har',
  'diff',
  'patch',
]);

const TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/x-yaml',
  'application/yaml',
  'application/x-sh',
  'application/sql',
]);

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getFileExtension(filename?: string): string {
  if (!filename) return '';
  const trimmed = filename.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) return '';
  return trimmed.slice(dotIdx + 1).toLowerCase();
}

export function classifyAttachmentPreviewKind(
  mimeType?: string,
  filename?: string
): AttachmentPreviewKind {
  const mime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  const ext = getFileExtension(filename);

  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    mime.startsWith('text/') ||
    TEXT_MIME_TYPES.has(mime) ||
    mime.endsWith('+json') ||
    mime.endsWith('+xml') ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return 'text';
  }
  return 'binary';
}

export function isImageAttachment(
  att: Pick<IssueAttachment, 'mimeType' | 'filename'>
): boolean {
  return classifyAttachmentPreviewKind(att.mimeType, att.filename) === 'image';
}

export function getAdfMediaDisplayName(attrs?: Record<string, unknown>): string {
  if (!attrs) return 'Attachment';
  for (const key of ['alt', 'fileName', '__fileName']) {
    const val = attrs[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  if (typeof attrs.url === 'string' && attrs.url.trim().length > 0) {
    return attrs.url.trim();
  }
  return 'Embedded media';
}

/**
 * Matches a Jira ADF `media` / `mediaInline` node against an issue's `fields.attachment` list.
 * Jira stores a Media Services UUID in `attrs.id` while `fields.attachment` uses numeric IDs,
 * so matching checks exact ID first and then filename (`alt` / `fileName` / `__fileName`).
 */
export function resolveAdfMediaAttachment(
  attrs: Record<string, unknown> | undefined,
  attachments?: IssueAttachment[]
): IssueAttachment | undefined {
  if (!attrs || !attachments || attachments.length === 0) return undefined;

  const attrId = typeof attrs.id === 'string' ? attrs.id.trim() : '';
  if (attrId) {
    const byId = attachments.find((att) => att.id === attrId);
    if (byId) return byId;
  }

  const candidateNames = ['alt', 'fileName', '__fileName']
    .map((key) => attrs[key])
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());

  for (const name of candidateNames) {
    const exact = attachments.find((att) => att.filename === name);
    if (exact) return exact;
  }

  for (const name of candidateNames) {
    const lower = name.toLowerCase();
    const caseInsensitive = attachments.find((att) => att.filename.toLowerCase() === lower);
    if (caseInsensitive) return caseInsensitive;
  }

  if (
    candidateNames.length === 0 &&
    attachments.length === 1 &&
    (attrs.width !== undefined || attrs.height !== undefined || attrs.type === 'file')
  ) {
    return attachments[0];
  }

  return undefined;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      chunks.push(String.fromCharCode(...slice));
    }
    return btoa(chunks.join(''));
  }
  return Buffer.from(bytes).toString('base64');
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

export function decodeBase64Utf8(base64: string): string {
  return new TextDecoder().decode(base64ToBytes(base64));
}

export function dataUrlToBase64AndMime(
  dataUrl: string
): { mimeType: string; base64: string } | null {
  if (!dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const parts = header.split(';').filter(Boolean);
  const isBase64 = parts.some((p) => p.toLowerCase() === 'base64');
  const mimeType =
    parts.find((p) => p.includes('/')) ?? 'application/octet-stream';

  if (isBase64) {
    return { mimeType, base64: body };
  }
  const decoded = decodeURIComponent(body);
  const encodedBytes = new TextEncoder().encode(decoded);
  return { mimeType, base64: bytesToBase64(encodedBytes) };
}
