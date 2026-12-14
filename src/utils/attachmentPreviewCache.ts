import { dataService } from '../services/dataService';
import { dataUrlToBase64AndMime } from '../shared/attachmentUtils';
import type { IssueAttachment } from '../shared/types';

export interface LoadedAttachmentPreview {
  ok: boolean;
  dataUrl?: string;
  base64?: string;
  mimeType?: string;
  byteLength?: number;
  error?: string;
}

interface CachedPreviewRecord {
  ok: boolean;
  dataUrl?: string;
  mimeType?: string;
  byteLength: number;
  error?: string;
}

const MAX_CACHE_ENTRIES = 80;
const MAX_CACHE_BYTES = 80 * 1024 * 1024;
const resolvedCache = new Map<string, CachedPreviewRecord>();
const pendingCache = new Map<string, Promise<LoadedAttachmentPreview>>();
let totalCachedBytes = 0;

function cacheKeyFor(att: IssueAttachment, preferThumbnail: boolean): string {
  const url = preferThumbnail
    ? att.thumbnailUrl || att.contentUrl || att.id
    : att.contentUrl || att.thumbnailUrl || att.id;
  return `${att.id}:${preferThumbnail ? 'thumb' : 'full'}:${url}`;
}

export function extractBase64FromDataUrl(dataUrl?: string): string | undefined {
  if (!dataUrl) return undefined;
  return dataUrlToBase64AndMime(dataUrl)?.base64;
}

function toLoadedPreview(record: CachedPreviewRecord): LoadedAttachmentPreview {
  const preview: LoadedAttachmentPreview = {
    ok: record.ok,
    dataUrl: record.dataUrl,
    mimeType: record.mimeType,
    byteLength: record.byteLength,
    error: record.error,
  };
  if (record.dataUrl) {
    Object.defineProperty(preview, 'base64', {
      enumerable: true,
      configurable: true,
      get() {
        return extractBase64FromDataUrl(record.dataUrl);
      },
    });
  }
  return preview;
}

function deleteCacheEntry(key: string): void {
  const existing = resolvedCache.get(key);
  if (!existing) return;
  resolvedCache.delete(key);
  totalCachedBytes = Math.max(0, totalCachedBytes - existing.byteLength);
}

function insertCacheEntry(key: string, record: CachedPreviewRecord): void {
  if (resolvedCache.has(key)) {
    deleteCacheEntry(key);
  }
  if (record.byteLength > MAX_CACHE_BYTES) {
    return;
  }
  while (
    resolvedCache.size >= MAX_CACHE_ENTRIES ||
    (resolvedCache.size > 0 && totalCachedBytes + record.byteLength > MAX_CACHE_BYTES)
  ) {
    const oldestKey = resolvedCache.keys().next().value;
    if (!oldestKey) break;
    deleteCacheEntry(oldestKey);
  }
  resolvedCache.set(key, record);
  totalCachedBytes += record.byteLength;
}

export function clearAttachmentPreviewCache(): void {
  resolvedCache.clear();
  pendingCache.clear();
  totalCachedBytes = 0;
}

export function getAttachmentPreviewCacheStats(): {
  entries: number;
  totalBytes: number;
  maxBytes: number;
  maxEntries: number;
} {
  return {
    entries: resolvedCache.size,
    totalBytes: totalCachedBytes,
    maxBytes: MAX_CACHE_BYTES,
    maxEntries: MAX_CACHE_ENTRIES,
  };
}

export function evictAttachmentPreview(attachmentId: string): void {
  for (const key of Array.from(resolvedCache.keys())) {
    if (key.startsWith(`${attachmentId}:`)) {
      deleteCacheEntry(key);
    }
  }
  for (const key of Array.from(pendingCache.keys())) {
    if (key.startsWith(`${attachmentId}:`)) {
      pendingCache.delete(key);
    }
  }
}

export function getCachedAttachmentPreview(
  att: IssueAttachment,
  preferThumbnail = false
): LoadedAttachmentPreview | null {
  if (att.previewDataUrl) {
    const parsed = dataUrlToBase64AndMime(att.previewDataUrl);
    return {
      ok: true,
      dataUrl: att.previewDataUrl,
      base64: parsed?.base64,
      mimeType: parsed?.mimeType ?? att.mimeType,
      byteLength: att.size,
    };
  }
  const key = cacheKeyFor(att, preferThumbnail);
  const existing = resolvedCache.get(key);
  if (!existing) return null;
  // Refresh LRU recency
  resolvedCache.delete(key);
  resolvedCache.set(key, existing);
  return toLoadedPreview(existing);
}

export async function loadAttachmentPreview(
  att: IssueAttachment,
  preferThumbnail = false
): Promise<LoadedAttachmentPreview> {
  const immediate = getCachedAttachmentPreview(att, preferThumbnail);
  if (immediate) return immediate;

  const targetUrl = preferThumbnail
    ? att.thumbnailUrl || att.contentUrl
    : att.contentUrl || att.thumbnailUrl;

  if (!targetUrl) {
    return { ok: false, error: 'Preview unavailable for this attachment.' };
  }

  const key = cacheKeyFor(att, preferThumbnail);
  const existingPending = pendingCache.get(key);
  if (existingPending) return existingPending;

  const reqPromise = (async (): Promise<LoadedAttachmentPreview> => {
    const res = await dataService.getAttachmentContentLive(targetUrl, att.mimeType);
    if (!res.ok || !res.base64) {
      return {
        ok: false,
        error: res.error ?? 'Failed to load attachment preview.',
      };
    }

    const mime = res.mimeType || att.mimeType || 'application/octet-stream';
    const dataUrl = `data:${mime};base64,${res.base64}`;
    const byteLength =
      typeof res.byteLength === 'number' && res.byteLength > 0
        ? res.byteLength
        : Math.max(1, Math.floor((res.base64.length * 3) / 4));

    const record: CachedPreviewRecord = {
      ok: true,
      mimeType: mime,
      dataUrl,
      byteLength,
    };

    insertCacheEntry(key, record);
    return toLoadedPreview(record);
  })();

  pendingCache.set(key, reqPromise);
  try {
    return await reqPromise;
  } finally {
    pendingCache.delete(key);
  }
}
