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

const MAX_CACHE_ENTRIES = 80;
const resolvedCache = new Map<string, LoadedAttachmentPreview>();
const pendingCache = new Map<string, Promise<LoadedAttachmentPreview>>();

function cacheKeyFor(att: IssueAttachment, preferThumbnail: boolean): string {
  const url = preferThumbnail
    ? att.thumbnailUrl || att.contentUrl || att.id
    : att.contentUrl || att.thumbnailUrl || att.id;
  return `${att.id}:${preferThumbnail ? 'thumb' : 'full'}:${url}`;
}

export function evictAttachmentPreview(attachmentId: string): void {
  for (const key of Array.from(resolvedCache.keys())) {
    if (key.startsWith(`${attachmentId}:`)) {
      resolvedCache.delete(key);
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
  return resolvedCache.get(cacheKeyFor(att, preferThumbnail)) ?? null;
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
    const loaded: LoadedAttachmentPreview = {
      ok: true,
      base64: res.base64,
      mimeType: mime,
      dataUrl: `data:${mime};base64,${res.base64}`,
      byteLength: res.byteLength,
    };

    if (resolvedCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = resolvedCache.keys().next().value;
      if (oldestKey) resolvedCache.delete(oldestKey);
    }
    resolvedCache.set(key, loaded);
    return loaded;
  })();

  pendingCache.set(key, reqPromise);
  try {
    return await reqPromise;
  } finally {
    pendingCache.delete(key);
  }
}
