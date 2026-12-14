import { bytesToBase64 } from '../shared/attachmentUtils';
import type { AttachmentUploadInput } from '../shared/types';

function extensionForMime(mimeType: string): string {
  const mime = mimeType.split(';')[0].trim().toLowerCase();
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/gif':
      return 'gif';
    case 'image/webp':
      return 'webp';
    case 'image/svg+xml':
      return 'svg';
    case 'image/bmp':
      return 'bmp';
    case 'application/pdf':
      return 'pdf';
    case 'text/plain':
      return 'txt';
    default:
      return 'bin';
  }
}

export function makeTimestampedScreenshotFilename(mimeType: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate()
  )}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `screenshot-${stamp}.${extensionForMime(mimeType)}`;
}

export async function readBrowserFileForUpload(
  file: File,
  isClipboardScreenshot = false
): Promise<AttachmentUploadInput> {
  const buffer = await file.arrayBuffer();
  const mimeType = file.type || 'application/octet-stream';
  const rawName = file.name?.trim();
  const shouldRenameClipboard =
    isClipboardScreenshot && (!rawName || /^image\.(png|jpe?g|webp|gif|bmp)$/i.test(rawName));
  const name = shouldRenameClipboard
    ? makeTimestampedScreenshotFilename(mimeType)
    : rawName || makeTimestampedScreenshotFilename(mimeType);

  return {
    name,
    mimeType,
    base64: bytesToBase64(new Uint8Array(buffer)),
    size: file.size,
  };
}

export function extractClipboardFiles(
  clipboardData: DataTransfer | null | undefined,
  ignoreWhenPlainTextPresent = false
): File[] {
  if (!clipboardData) return [];
  if (ignoreWhenPlainTextPresent && clipboardData.getData('text/plain').length > 0) {
    return [];
  }

  const collected: File[] = [];
  if (clipboardData.items) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) collected.push(f);
      }
    }
  }
  if (collected.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    collected.push(...Array.from(clipboardData.files));
  }
  return collected;
}
