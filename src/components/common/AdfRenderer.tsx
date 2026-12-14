import React, { useEffect, useState } from 'react';
import { Check, Copy, Image as ImageIcon, Loader2, Paperclip } from 'lucide-react';
import { textToAdf } from '../../shared/adf';
import {
  formatFileSize,
  getAdfMediaDisplayName,
  isImageAttachment,
  resolveAdfMediaAttachment,
} from '../../shared/attachmentUtils';
import type { AdfDocument, AdfNode, IssueAttachment } from '../../shared/types';
import {
  getCachedAttachmentPreview,
  loadAttachmentPreview,
} from '../../utils/attachmentPreviewCache';

interface MediaContext {
  attachments?: IssueAttachment[];
  onPreviewAttachment?: (attachment: IssueAttachment) => void;
}

const AdfMediaItem: React.FC<{
  attrs?: Record<string, unknown>;
  inline?: boolean;
  attachments?: IssueAttachment[];
  onPreviewAttachment?: (attachment: IssueAttachment) => void;
}> = ({ attrs, inline = false, attachments, onPreviewAttachment }) => {
  const matched = resolveAdfMediaAttachment(attrs, attachments);
  const externalUrl =
    attrs?.type === 'external' && typeof attrs?.url === 'string' && /^https?:\/\//i.test(attrs.url)
      ? attrs.url
      : undefined;
  const displayName = matched?.filename ?? getAdfMediaDisplayName(attrs);
  const isImage = Boolean(externalUrl || (matched && isImageAttachment(matched)));

  const [imgSrc, setImgSrc] = useState<string | null>(() => {
    if (externalUrl) return externalUrl;
    if (matched && isImage) {
      return getCachedAttachmentPreview(matched, false)?.dataUrl ?? null;
    }
    return null;
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (externalUrl) {
      setImgSrc(externalUrl);
      return;
    }
    if (!matched || !isImage) {
      setImgSrc(null);
      return;
    }

    const immediate = getCachedAttachmentPreview(matched, false)?.dataUrl;
    if (immediate) {
      setImgSrc(immediate);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void loadAttachmentPreview(matched, false).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.ok && res.dataUrl) {
        setImgSrc(res.dataUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [externalUrl, matched?.id, matched?.contentUrl, matched?.previewDataUrl, isImage]);

  if (inline) {
    if (matched) {
      return (
        <button
          type="button"
          onClick={() => onPreviewAttachment?.(matched)}
          className="mx-0.5 inline-flex items-center gap-1 rounded border border-subtle bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-accent hover:border-accent/50 hover:bg-hover align-baseline"
        >
          {isImage ? <ImageIcon className="h-3 w-3" /> : <Paperclip className="h-3 w-3" />}
          <span className="max-w-[200px] truncate">{displayName}</span>
        </button>
      );
    }
    return (
      <span className="mx-0.5 inline-flex items-center gap-1 rounded border border-subtle bg-elevated px-1.5 py-0.5 text-[11px] text-txt-muted align-baseline">
        <Paperclip className="h-3 w-3" />
        <span>{displayName}</span>
      </span>
    );
  }

  if (matched && isImage) {
    return (
      <div className="my-2">
        <button
          type="button"
          onClick={() => onPreviewAttachment?.(matched)}
          title={`View ${matched.filename}`}
          className="group relative inline-flex flex-col overflow-hidden rounded-xl border border-subtle bg-canvas text-left hover:border-accent/50 transition-colors max-w-full"
        >
          {imgSrc ? (
            <img
              src={imgSrc}
              alt={matched.filename}
              className="max-h-72 max-w-full object-contain bg-black/20"
            />
          ) : (
            <div className="flex h-32 w-64 items-center justify-center gap-2 text-xs text-txt-muted">
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span>Loading screenshot...</span>
                </>
              ) : (
                <>
                  <ImageIcon className="h-4 w-4 text-accent" />
                  <span>{matched.filename}</span>
                </>
              )}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 border-t border-subtle bg-elevated/80 px-2.5 py-1 text-[11px] text-txt-secondary group-hover:text-accent">
            <span className="truncate font-medium">{matched.filename}</span>
            <span className="font-mono text-[10px] text-txt-muted shrink-0">
              {formatFileSize(matched.size)}
            </span>
          </div>
        </button>
      </div>
    );
  }

  if (externalUrl) {
    return (
      <div className="my-2">
        <a
          href={externalUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-block overflow-hidden rounded-xl border border-subtle bg-canvas hover:border-accent/50"
        >
          <img src={externalUrl} alt={displayName} className="max-h-72 max-w-full object-contain" />
        </a>
      </div>
    );
  }

  if (matched) {
    return (
      <button
        type="button"
        onClick={() => onPreviewAttachment?.(matched)}
        className="my-1.5 inline-flex items-center gap-2 rounded-lg border border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-accent hover:border-accent/50 hover:bg-hover"
      >
        <Paperclip className="h-3.5 w-3.5" />
        <span className="truncate max-w-[260px]">{matched.filename}</span>
        <span className="font-mono text-[10px] text-txt-muted">
          {formatFileSize(matched.size)}
        </span>
      </button>
    );
  }

  return (
    <div className="my-1.5 inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-elevated px-2.5 py-1 text-xs text-txt-muted">
      <Paperclip className="h-3.5 w-3.5" />
      <span>{displayName}</span>
    </div>
  );
};

function renderInlineNodes(nodes?: AdfNode[], mediaCtx?: MediaContext): React.ReactNode {
  if (!nodes) return null;
  return nodes.map((node, idx) => {
    if (node.type === 'hardBreak') {
      return <br key={idx} />;
    }
    if (node.type === 'mention') {
      return (
        <span
          key={idx}
          className="rounded bg-accent-subtle px-1.5 py-0.5 text-xs font-medium text-accent"
        >
          {String(node.attrs?.text ?? '@user')}
        </span>
      );
    }
    if (node.type === 'inlineCard' && typeof node.attrs?.url === 'string') {
      const url = node.attrs.url;
      return (
        <a
          key={idx}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="text-accent underline decoration-accent/40 hover:decoration-accent"
        >
          {url}
        </a>
      );
    }
    if (node.type === 'media' || node.type === 'mediaInline') {
      return (
        <AdfMediaItem
          key={idx}
          attrs={node.attrs}
          inline={node.type === 'mediaInline'}
          attachments={mediaCtx?.attachments}
          onPreviewAttachment={mediaCtx?.onPreviewAttachment}
        />
      );
    }
    if (node.type === 'text') {
      const hasCode = node.marks?.some((m) => m.type === 'code');
      const hasBold = node.marks?.some((m) => m.type === 'strong');
      const hasItalic = node.marks?.some((m) => m.type === 'em');
      const linkMark = node.marks?.find((m) => m.type === 'link');

      let el: React.ReactNode = node.text ?? '';
      if (hasCode) {
        el = (
          <code className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[12px] text-sky-300 border border-subtle">
            {el}
          </code>
        );
      }
      if (hasBold) {
        el = <strong className="font-semibold text-txt-primary">{el}</strong>;
      }
      if (hasItalic) {
        el = <em className="italic">{el}</em>;
      }
      if (linkMark && linkMark.attrs?.href) {
        el = (
          <a
            href={String(linkMark.attrs.href)}
            target="_blank"
            rel="noreferrer"
            className="text-accent underline decoration-accent/40 hover:decoration-accent"
          >
            {el}
          </a>
        );
      }
      return <React.Fragment key={idx}>{el}</React.Fragment>;
    }
    if (node.content) {
      return <React.Fragment key={idx}>{renderInlineNodes(node.content, mediaCtx)}</React.Fragment>;
    }
    return null;
  });
}

const CodeBlockView: React.FC<{ code: string; language?: string }> = ({ code, language }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-subtle bg-canvas">
      <div className="flex items-center justify-between border-b border-subtle bg-elevated px-3 py-1.5 text-[11px] text-txt-muted">
        <span className="font-mono uppercase tracking-wider">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-hover hover:text-txt-primary transition-colors"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-txt-primary">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const AdfRenderer: React.FC<{
  adf?: AdfDocument;
  fallbackText?: string;
  attachments?: IssueAttachment[];
  onPreviewAttachment?: (attachment: IssueAttachment) => void;
}> = ({ adf, fallbackText, attachments, onPreviewAttachment }) => {
  const doc = adf ?? (fallbackText ? textToAdf(fallbackText) : undefined);
  const mediaCtx: MediaContext = { attachments, onPreviewAttachment };

  if (!doc || !doc.content || doc.content.length === 0) {
    return <p className="text-xs italic text-txt-muted">No description provided.</p>;
  }

  return (
    <div className="space-y-2.5 text-[13px] leading-relaxed text-txt-secondary">
      {doc.content.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const level = Number(block.attrs?.level ?? 2);
            const cls =
              level === 1
                ? 'text-base font-semibold text-txt-primary pt-1'
                : 'text-sm font-semibold text-txt-primary pt-0.5';
            return (
              <div key={idx} className={cls}>
                {renderInlineNodes(block.content, mediaCtx)}
              </div>
            );
          }
          case 'paragraph':
            return (
              <p key={idx} className="leading-relaxed">
                {renderInlineNodes(block.content, mediaCtx)}
              </p>
            );
          case 'bulletList':
            return (
              <ul key={idx} className="list-disc space-y-1 pl-5">
                {(block.content ?? []).map((item, itemIdx) => (
                  <li key={itemIdx}>
                    {renderInlineNodes(item.content?.[0]?.content ?? item.content, mediaCtx)}
                  </li>
                ))}
              </ul>
            );
          case 'orderedList':
            return (
              <ol key={idx} className="list-decimal space-y-1 pl-5">
                {(block.content ?? []).map((item, itemIdx) => (
                  <li key={itemIdx}>
                    {renderInlineNodes(item.content?.[0]?.content ?? item.content, mediaCtx)}
                  </li>
                ))}
              </ol>
            );
          case 'codeBlock': {
            const code = (block.content ?? []).map((n) => n.text ?? '').join('');
            return (
              <CodeBlockView
                key={idx}
                code={code}
                language={block.attrs?.language ? String(block.attrs.language) : undefined}
              />
            );
          }
          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-accent pl-3 italic text-txt-secondary"
              >
                {(block.content ?? []).map((n, nIdx) => (
                  <p key={nIdx}>{renderInlineNodes(n.content, mediaCtx)}</p>
                ))}
              </blockquote>
            );
          case 'mediaSingle':
          case 'mediaGroup': {
            const mediaNodes = (block.content ?? []).filter(
              (n) => n.type === 'media' || n.type === 'mediaInline'
            );
            const captionNodes = (block.content ?? []).filter((n) => n.type === 'caption');
            return (
              <div
                key={idx}
                className={
                  block.type === 'mediaGroup' ? 'flex flex-wrap items-start gap-2' : 'space-y-1'
                }
              >
                {mediaNodes.map((mNode, mIdx) => (
                  <AdfMediaItem
                    key={mIdx}
                    attrs={mNode.attrs}
                    inline={false}
                    attachments={attachments}
                    onPreviewAttachment={onPreviewAttachment}
                  />
                ))}
                {captionNodes.map((cNode, cIdx) => (
                  <div key={`cap-${cIdx}`} className="text-[11px] italic text-txt-muted">
                    {renderInlineNodes(cNode.content, mediaCtx)}
                  </div>
                ))}
              </div>
            );
          }
          case 'rule':
            return <hr key={idx} className="border-subtle my-2" />;
          default:
            return <p key={idx}>{renderInlineNodes(block.content, mediaCtx)}</p>;
        }
      })}
    </div>
  );
};
