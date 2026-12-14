import { describe, expect, it } from 'vitest';
import { adfToPlainText } from './adf';
import {
  bytesToBase64,
  classifyAttachmentPreviewKind,
  dataUrlToBase64AndMime,
  decodeBase64Utf8,
  resolveAdfMediaAttachment,
} from './attachmentUtils';
import type { AdfDocument, IssueAttachment } from './types';

describe('classifyAttachmentPreviewKind', () => {
  it('classifies images, PDFs, text/code/logs, and binary files accurately', () => {
    expect(classifyAttachmentPreviewKind('image/png', 'shot.png')).toBe('image');
    expect(classifyAttachmentPreviewKind(undefined, 'diagram.WEBP')).toBe('image');
    expect(classifyAttachmentPreviewKind('image/svg+xml', 'chart.svg')).toBe('image');

    expect(classifyAttachmentPreviewKind('application/pdf', 'spec.pdf')).toBe('pdf');
    expect(classifyAttachmentPreviewKind('application/octet-stream', 'manual.PDF')).toBe('pdf');

    expect(classifyAttachmentPreviewKind('application/json', 'trace.json')).toBe('text');
    expect(classifyAttachmentPreviewKind('application/vnd.api+json', 'payload.dat')).toBe('text');
    expect(classifyAttachmentPreviewKind('text/plain', 'notes.txt')).toBe('text');
    expect(classifyAttachmentPreviewKind(undefined, 'app.log')).toBe('text');
    expect(classifyAttachmentPreviewKind(undefined, 'deploy.ps1')).toBe('text');

    expect(classifyAttachmentPreviewKind('application/zip', 'bundle.zip')).toBe('binary');
    expect(classifyAttachmentPreviewKind(undefined, 'archive.tar.gz')).toBe('binary');
  });
});

describe('resolveAdfMediaAttachment', () => {
  const sampleAttachments: IssueAttachment[] = [
    {
      id: '10001',
      filename: 'Error-Screen.png',
      size: 12400,
      mimeType: 'image/png',
      created: '2026-12-10T10:00:00Z',
    },
    {
      id: '10002',
      filename: 'pgbouncer-trace.json',
      size: 8400,
      mimeType: 'application/json',
      created: '2026-12-10T10:01:00Z',
    },
  ];

  it('matches by exact attachment ID first, then alt/fileName/__fileName case-insensitively', () => {
    expect(resolveAdfMediaAttachment({ id: '10002', alt: 'other.txt' }, sampleAttachments)?.id).toBe(
      '10002'
    );
    expect(
      resolveAdfMediaAttachment(
        { id: '4478e39c-uuid', alt: 'error-screen.png' },
        sampleAttachments
      )?.id
    ).toBe('10001');
    expect(
      resolveAdfMediaAttachment(
        { id: '4478e39c-uuid', __fileName: 'pgbouncer-trace.json' },
        sampleAttachments
      )?.id
    ).toBe('10002');
  });

  it('falls back to sole attachment only when filename attrs are missing and unambiguous', () => {
    expect(
      resolveAdfMediaAttachment({ id: 'uuid-1', type: 'file', width: 800 }, [
        sampleAttachments[0],
      ])?.id
    ).toBe('10001');
    expect(
      resolveAdfMediaAttachment({ id: 'uuid-1', type: 'file', width: 800 }, sampleAttachments)
    ).toBeUndefined();
    expect(
      resolveAdfMediaAttachment({ id: 'uuid-1', alt: 'missing.png' }, sampleAttachments)
    ).toBeUndefined();
  });
});

describe('dataUrlToBase64AndMime & base64 UTF-8 helpers', () => {
  it('parses both base64 and UTF-8 URL-encoded data URLs cleanly', () => {
    const raw = JSON.stringify({ ok: true, msg: 'hello' });
    const utf8DataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(raw)}`;
    const parsedUtf8 = dataUrlToBase64AndMime(utf8DataUrl);
    expect(parsedUtf8?.mimeType).toBe('application/json');
    expect(decodeBase64Utf8(parsedUtf8!.base64)).toBe(raw);

    const bytes = new TextEncoder().encode('PNG-DATA');
    const b64 = bytesToBase64(bytes);
    const parsedB64 = dataUrlToBase64AndMime(`data:image/png;base64,${b64}`);
    expect(parsedB64).toEqual({ mimeType: 'image/png', base64: b64 });
  });
});

describe('adfToPlainText media support', () => {
  it('includes readable attachment labels for mediaSingle, mediaGroup, and mediaInline nodes', () => {
    const doc: AdfDocument = {
      version: 1,
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'See log ' },
            { type: 'mediaInline', attrs: { id: 'u1', alt: 'app.log' } },
          ],
        },
        {
          type: 'mediaSingle',
          content: [
            { type: 'media', attrs: { id: 'u2', type: 'file', alt: 'screenshot.png' } },
            { type: 'caption', content: [{ type: 'text', text: 'Failure modal' }] },
          ],
        },
      ],
    };
    const plain = adfToPlainText(doc);
    expect(plain).toContain('See log [Attachment: app.log]');
    expect(plain).toContain('[Attachment: screenshot.png] Failure modal');
  });
});
