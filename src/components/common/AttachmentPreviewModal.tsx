import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  FileText,
  Loader2,
  Paperclip,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import {
  base64ToBytes,
  classifyAttachmentPreviewKind,
  decodeBase64Utf8,
  formatFileSize,
} from '../../shared/attachmentUtils';
import type { IssueAttachment } from '../../shared/types';
import {
  loadAttachmentPreview,
  type LoadedAttachmentPreview,
} from '../../utils/attachmentPreviewCache';

interface AttachmentPreviewModalProps {
  attachments: IssueAttachment[];
  activeAttachmentId: string | null;
  onSelectAttachment: (id: string) => void;
  onClose: () => void;
}

export const AttachmentPreviewModal: React.FC<AttachmentPreviewModalProps> = ({
  attachments,
  activeAttachmentId,
  onSelectAttachment,
  onClose,
}) => {
  const activeIdx = activeAttachmentId
    ? attachments.findIndex((a) => a.id === activeAttachmentId)
    : -1;
  const attachment = activeIdx >= 0 ? attachments[activeIdx] : null;

  const [loaded, setLoaded] = useState<LoadedAttachmentPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copiedText, setCopiedText] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!attachment) {
      setLoaded(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setZoom(1);
    setCopiedText(false);
    setLoading(true);

    void loadAttachmentPreview(attachment, false).then((res) => {
      if (cancelled) return;
      setLoaded(res);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [attachment?.id, attachment?.contentUrl, attachment?.previewDataUrl]);

  const previewKind = useMemo(
    () =>
      attachment
        ? classifyAttachmentPreviewKind(loaded?.mimeType ?? attachment.mimeType, attachment.filename)
        : 'binary',
    [attachment, loaded?.mimeType]
  );

  useEffect(() => {
    if (previewKind !== 'pdf' || !loaded?.ok || !loaded.base64) {
      setPdfBlobUrl(null);
      return;
    }

    const bytes = base64ToBytes(loaded.base64);
    const copyBuffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copyBuffer).set(bytes);
    const blob = new Blob([copyBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    setPdfBlobUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [previewKind, loaded?.ok, loaded?.base64]);

  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowLeft' && attachments.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        const prevIdx = (activeIdx - 1 + attachments.length) % attachments.length;
        onSelectAttachment(attachments[prevIdx].id);
        return;
      }
      if (e.key === 'ArrowRight' && attachments.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        const nextIdx = (activeIdx + 1) % attachments.length;
        onSelectAttachment(attachments[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [attachment, activeIdx, attachments, onSelectAttachment, onClose]);

  const decodedText = useMemo(() => {
    if (previewKind !== 'text' || !loaded?.ok || !loaded.base64) return null;
    try {
      const raw = decodeBase64Utf8(loaded.base64);
      if (
        attachment?.filename.toLowerCase().endsWith('.json') ||
        (loaded.mimeType ?? '').includes('json')
      ) {
        try {
          return JSON.stringify(JSON.parse(raw), null, 2);
        } catch {
          return raw;
        }
      }
      return raw;
    } catch {
      return null;
    }
  }, [previewKind, loaded, attachment?.filename]);

  if (!attachment) return null;

  const handleSaveAs = async () => {
    setSaving(true);
    try {
      await dataService.saveAttachmentFile({
        filename: attachment.filename,
        contentUrl: attachment.contentUrl,
        base64: loaded?.ok ? loaded.base64 : undefined,
        mimeType: loaded?.mimeType ?? attachment.mimeType,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyText = () => {
    if (!decodedText) return;
    void navigator.clipboard?.writeText(decodedText);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 1500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/80 backdrop-blur-sm animate-fade-scale"
      onClick={onClose}
    >
      {/* Top Toolbar */}
      <div
        className="flex items-center justify-between gap-3 border-b border-subtle bg-elevated/95 px-5 py-3 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 min-w-0">
          {previewKind === 'text' ? (
            <FileCode className="h-4 w-4 text-sky-400 shrink-0" />
          ) : previewKind === 'pdf' ? (
            <FileText className="h-4 w-4 text-rose-400 shrink-0" />
          ) : (
            <Paperclip className="h-4 w-4 text-accent shrink-0" />
          )}
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-txt-primary">
              {attachment.filename}
            </div>
            <div className="text-[11px] text-txt-muted">
              {formatFileSize(attachment.size)}
              {attachment.mimeType ? ` · ${attachment.mimeType}` : ''}
              {attachment.authorName ? ` · ${attachment.authorName}` : ''}
              {attachments.length > 1 ? ` · ${activeIdx + 1} of ${attachments.length}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {previewKind === 'image' && loaded?.ok && (
            <div className="mr-1 inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-1.5 py-1 text-xs">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))}
                title="Zoom out"
                className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[42px] text-center font-mono text-[11px] text-txt-primary tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                title="Zoom in"
                className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              {zoom !== 1 && (
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  title="Reset zoom"
                  className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {decodedText !== null && (
            <button
              type="button"
              onClick={handleCopyText}
              className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs font-medium text-txt-secondary hover:text-txt-primary"
            >
              {copiedText ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedText ? 'Copied' : 'Copy Text'}
            </button>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveAs()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Save As
          </button>

          {attachment.contentUrl && (
            <button
              type="button"
              onClick={() => void dataService.openExternal(attachment.contentUrl!)}
              title="Open in Jira Browser"
              className="rounded-lg border border-subtle bg-surface p-1.5 text-txt-secondary hover:text-txt-primary"
            >
              <ExternalLink className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            title="Close preview (Esc)"
            className="rounded-lg border border-subtle bg-surface p-1.5 text-txt-secondary hover:text-txt-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Viewer Canvas */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-auto p-6"
        onClick={onClose}
      >
        {attachments.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const prevIdx = (activeIdx - 1 + attachments.length) % attachments.length;
              onSelectAttachment(attachments[prevIdx].id);
            }}
            title="Previous attachment (Left Arrow)"
            className="fixed left-4 top-1/2 z-10 -translate-y-1/2 rounded-full border border-strong bg-elevated/90 p-2.5 text-txt-primary shadow-xl hover:bg-hover"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div
          className="flex max-h-full max-w-full items-center justify-center"
          onClick={(e) => e.stopPropagation()}
        >
          {loading ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-subtle bg-elevated px-8 py-6 text-xs text-txt-secondary shadow-2xl">
              <Loader2 className="h-6 w-6 animate-spin text-accent" />
              <span>Loading {attachment.filename}...</span>
            </div>
          ) : !loaded?.ok ? (
            <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-subtle bg-elevated p-6 text-center shadow-2xl">
              <AlertCircle className="h-7 w-7 text-amber-400" />
              <div className="text-sm font-semibold text-txt-primary">
                {attachment.filename}
              </div>
              <p className="text-xs text-txt-muted">
                {loaded?.error || 'Inline preview is unavailable for this attachment.'}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleSaveAs()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  <Download className="h-3.5 w-3.5" />
                  Save File
                </button>
                {attachment.contentUrl && (
                  <button
                    type="button"
                    onClick={() => void dataService.openExternal(attachment.contentUrl!)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-primary hover:bg-hover"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in Jira
                  </button>
                )}
              </div>
            </div>
          ) : previewKind === 'image' && loaded.dataUrl ? (
            <div className="overflow-auto max-h-[82vh] max-w-[88vw] rounded-xl border border-subtle bg-canvas/90 p-2 shadow-2xl">
              <img
                src={loaded.dataUrl}
                alt={attachment.filename}
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'center center',
                }}
                className="max-h-[78vh] max-w-[84vw] object-contain transition-transform duration-150 select-none"
              />
            </div>
          ) : previewKind === 'text' && decodedText !== null ? (
            <div className="w-[min(920px,88vw)] max-h-[80vh] overflow-auto rounded-xl border border-subtle bg-canvas shadow-2xl">
              <pre className="p-4 font-mono text-xs leading-relaxed text-txt-primary whitespace-pre-wrap break-words">
                {decodedText}
              </pre>
            </div>
          ) : previewKind === 'pdf' && pdfBlobUrl ? (
            <iframe
              src={pdfBlobUrl}
              title={attachment.filename}
              className="h-[82vh] w-[min(960px,88vw)] rounded-xl border border-subtle bg-white shadow-2xl"
            />
          ) : (
            <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-subtle bg-elevated p-6 text-center shadow-2xl">
              <Paperclip className="h-8 w-8 text-accent" />
              <div className="text-sm font-semibold text-txt-primary">
                {attachment.filename}
              </div>
              <p className="text-xs text-txt-muted">
                Binary file ({formatFileSize(attachment.size)}
                {loaded.mimeType ? ` · ${loaded.mimeType}` : ''}). Use Save As to download and open
                it with a local application.
              </p>
              <button
                type="button"
                onClick={() => void handleSaveAs()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <Download className="h-3.5 w-3.5" />
                Save As
              </button>
            </div>
          )}
        </div>

        {attachments.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const nextIdx = (activeIdx + 1) % attachments.length;
              onSelectAttachment(attachments[nextIdx].id);
            }}
            title="Next attachment (Right Arrow)"
            className="fixed right-4 top-1/2 z-10 -translate-y-1/2 rounded-full border border-strong bg-elevated/90 p-2.5 text-txt-primary shadow-xl hover:bg-hover"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
};
