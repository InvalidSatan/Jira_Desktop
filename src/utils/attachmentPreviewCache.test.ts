import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IssueAttachment } from '../shared/types';
import { dataService } from '../services/dataService';
import {
  clearAttachmentPreviewCache,
  getAttachmentPreviewCacheStats,
  getCachedAttachmentPreview,
  loadAttachmentPreview,
} from './attachmentPreviewCache';

function makeAtt(id: string): IssueAttachment {
  return {
    id,
    filename: `${id}.png`,
    size: 1024,
    mimeType: 'image/png',
    created: '2026-01-01T00:00:00.000Z',
    contentUrl: `https://acme.atlassian.net/rest/api/3/attachment/content/${id}`,
  };
}

describe('attachmentPreviewCache LRU byte budget', () => {
  beforeEach(() => {
    clearAttachmentPreviewCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearAttachmentPreviewCache();
  });

  it('derives lazy base64 from cached dataUrl without duplicating storage', async () => {
    const spy = vi.spyOn(dataService, 'getAttachmentContentLive').mockResolvedValue({
      ok: true,
      mimeType: 'image/png',
      base64: 'SGVsbG8=',
      byteLength: 5,
    });

    const att = makeAtt('att-1');
    const first = await loadAttachmentPreview(att);
    expect(first.ok).toBe(true);
    expect(first.dataUrl).toBe('data:image/png;base64,SGVsbG8=');
    expect(first.base64).toBe('SGVsbG8=');
    expect(spy).toHaveBeenCalledTimes(1);

    const second = await loadAttachmentPreview(att);
    expect(second.base64).toBe('SGVsbG8=');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('evicts oldest entries when adding exceeds the 80 MB cache budget', async () => {
    const thirtyFiveMb = 35 * 1024 * 1024;
    vi.spyOn(dataService, 'getAttachmentContentLive').mockResolvedValue({
      ok: true,
      mimeType: 'image/png',
      base64: 'AAAA',
      byteLength: thirtyFiveMb,
    });

    const a1 = makeAtt('a1');
    const a2 = makeAtt('a2');
    const a3 = makeAtt('a3');

    await loadAttachmentPreview(a1);
    await loadAttachmentPreview(a2);
    expect(getAttachmentPreviewCacheStats().entries).toBe(2);
    expect(getAttachmentPreviewCacheStats().totalBytes).toBe(2 * thirtyFiveMb);

    await loadAttachmentPreview(a3);
    const stats = getAttachmentPreviewCacheStats();
    expect(stats.entries).toBe(2);
    expect(stats.totalBytes).toBe(2 * thirtyFiveMb);
    expect(getCachedAttachmentPreview(a1)).toBeNull();
    expect(getCachedAttachmentPreview(a2)?.ok).toBe(true);
    expect(getCachedAttachmentPreview(a3)?.ok).toBe(true);
  });

  it('refreshes LRU recency on cache hit so recently viewed entries stay cached', async () => {
    const thirtyFiveMb = 35 * 1024 * 1024;
    vi.spyOn(dataService, 'getAttachmentContentLive').mockResolvedValue({
      ok: true,
      mimeType: 'image/png',
      base64: 'AAAA',
      byteLength: thirtyFiveMb,
    });

    const a1 = makeAtt('a1');
    const a2 = makeAtt('a2');
    const a3 = makeAtt('a3');

    await loadAttachmentPreview(a1);
    await loadAttachmentPreview(a2);
    // Touch a1 so a2 becomes the least-recently-used entry
    expect(getCachedAttachmentPreview(a1)?.ok).toBe(true);

    await loadAttachmentPreview(a3);
    expect(getCachedAttachmentPreview(a1)?.ok).toBe(true);
    expect(getCachedAttachmentPreview(a2)).toBeNull();
    expect(getCachedAttachmentPreview(a3)?.ok).toBe(true);

    clearAttachmentPreviewCache();
    expect(getAttachmentPreviewCacheStats().entries).toBe(0);
    expect(getAttachmentPreviewCacheStats().totalBytes).toBe(0);
  });

  it('does not retain entries whose single byteLength exceeds 80 MB', async () => {
    const eightyOneMb = 81 * 1024 * 1024;
    vi.spyOn(dataService, 'getAttachmentContentLive').mockResolvedValue({
      ok: true,
      mimeType: 'application/pdf',
      base64: 'AAAA',
      byteLength: eightyOneMb,
    });

    const huge = makeAtt('huge');
    const res = await loadAttachmentPreview(huge);
    expect(res.ok).toBe(true);
    expect(getAttachmentPreviewCacheStats().entries).toBe(0);
    expect(getAttachmentPreviewCacheStats().totalBytes).toBe(0);
    expect(getCachedAttachmentPreview(huge)).toBeNull();
  });
});
