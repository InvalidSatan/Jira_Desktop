import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  Paperclip,
  Square,
} from 'lucide-react';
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

export function getSafeHref(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function getSafeCssColor(color: unknown): string | null {
  if (typeof color !== 'string') return null;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^[a-z]{3,20}$/i.test(trimmed)) return trimmed;
  return null;
}

function formatAdfDate(timestamp: unknown): string {
  const ms = Number(timestamp);
  if (!Number.isFinite(ms) || ms <= 0) return String(timestamp ?? '');
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

const AdfMediaItem: React.FC<{
  attrs?: Record<string, unknown>;
  inline?: boolean;
  attachments?: IssueAttachment[];
  onPreviewAttachment?: (attachment: IssueAttachment) => void;
}> = ({ attrs, inline = false, attachments, onPreviewAttachment }) => {
  const matched = resolveAdfMediaAttachment(attrs, attachments);
  const rawExternal =
    attrs?.type === 'external' ? getSafeHref(attrs?.url) : null;
  const externalUrl =
    rawExternal && /^https?:\/\//i.test(rawExternal) ? rawExternal : undefined;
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

function statusLozengeClasses(color: unknown): string {
  switch (String(color ?? 'neutral').toLowerCase()) {
    case 'purple':
      return 'border-violet-500/40 bg-violet-500/15 text-violet-300';
    case 'blue':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
    case 'red':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
    case 'yellow':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    case 'green':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'neutral':
    default:
      return 'border-strong bg-elevated text-txt-secondary';
  }
}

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
    if (node.type === 'status') {
      const label = String(node.attrs?.text ?? 'STATUS').trim();
      return (
        <span
          key={idx}
          className={`mx-0.5 inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide align-middle ${statusLozengeClasses(
            node.attrs?.color
          )}`}
        >
          {label}
        </span>
      );
    }
    if (node.type === 'date') {
      return (
        <span
          key={idx}
          className="mx-0.5 inline-flex items-center rounded border border-subtle bg-elevated px-1.5 py-0.5 font-mono text-[11px] text-txt-secondary align-baseline"
        >
          {formatAdfDate(node.attrs?.timestamp)}
        </span>
      );
    }
    if (node.type === 'emoji') {
      return (
        <span key={idx} className="inline-block">
          {String(node.attrs?.text ?? node.attrs?.shortName ?? '')}
        </span>
      );
    }
    if (node.type === 'inlineCard') {
      const safeUrl = getSafeHref(node.attrs?.url);
      if (!safeUrl) {
        return <span key={idx}>{String(node.attrs?.url ?? '')}</span>;
      }
      return (
        <a
          key={idx}
          href={safeUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded border border-subtle bg-elevated px-1.5 py-0.5 text-xs text-accent underline decoration-accent/40 hover:border-accent/50 hover:decoration-accent align-baseline"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="truncate max-w-[340px]">{safeUrl}</span>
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
      const hasStrike = node.marks?.some((m) => m.type === 'strike');
      const hasUnderline = node.marks?.some((m) => m.type === 'underline');
      const subsupMark = node.marks?.find((m) => m.type === 'subsup');
      const textColorMark = node.marks?.find((m) => m.type === 'textColor');
      const bgColorMark = node.marks?.find((m) => m.type === 'backgroundColor');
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
      if (hasStrike) {
        el = <del className="line-through opacity-75">{el}</del>;
      }
      if (hasUnderline) {
        el = <u className="underline">{el}</u>;
      }
      if (subsupMark) {
        el =
          subsupMark.attrs?.type === 'sub' ? (
            <sub className="text-[10px]">{el}</sub>
          ) : (
            <sup className="text-[10px]">{el}</sup>
          );
      }

      const safeTextColor = getSafeCssColor(textColorMark?.attrs?.color);
      const safeBgColor = getSafeCssColor(bgColorMark?.attrs?.color);
      if (safeTextColor || safeBgColor) {
        el = (
          <span
            style={{
              color: safeTextColor ?? undefined,
              backgroundColor: safeBgColor ?? undefined,
            }}
            className={safeBgColor ? 'rounded px-0.5' : undefined}
          >
            {el}
          </span>
        );
      }

      const safeHref = getSafeHref(linkMark?.attrs?.href);
      if (safeHref) {
        el = (
          <a
            href={safeHref}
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

const AdfExpandBlock: React.FC<{
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}> = ({ title, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-subtle bg-canvas/50">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 bg-elevated/60 px-3 py-2 text-left text-xs font-medium text-txt-primary hover:bg-hover transition-colors"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-txt-muted shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-txt-muted shrink-0" />
        )}
        <span className="truncate">{title || 'Details'}</span>
      </button>
      {open && <div className="border-t border-subtle px-3 py-2.5 space-y-2">{children}</div>}
    </div>
  );
};

function panelConfig(panelType: unknown) {
  switch (String(panelType ?? 'info').toLowerCase()) {
    case 'note':
      return {
        boxClass: 'border-violet-500/35 bg-violet-500/10',
        icon: <FileText className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />,
      };
    case 'warning':
      return {
        boxClass: 'border-amber-500/35 bg-amber-500/10',
        icon: <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />,
      };
    case 'error':
      return {
        boxClass: 'border-rose-500/35 bg-rose-500/10',
        icon: <AlertOctagon className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />,
      };
    case 'success':
      return {
        boxClass: 'border-emerald-500/35 bg-emerald-500/10',
        icon: <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />,
      };
    case 'info':
    default:
      return {
        boxClass: 'border-sky-500/35 bg-sky-500/10',
        icon: <Info className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />,
      };
  }
}

function renderTaskListNodes(
  node: AdfNode,
  mediaCtx: MediaContext | undefined,
  keyPrefix: string
): React.ReactNode {
  return (
    <ul key={keyPrefix} className="space-y-1.5 pl-1">
      {(node.content ?? []).map((item, idx) => {
        if (item.type === 'taskList') {
          return (
            <li key={`${keyPrefix}-nested-${idx}`} className="pl-5">
              {renderTaskListNodes(item, mediaCtx, `${keyPrefix}-nested-${idx}`)}
            </li>
          );
        }
        const done = String(item.attrs?.state ?? '').toUpperCase() === 'DONE';
        const hasBlockChildren = (item.content ?? []).some((c) =>
          ['paragraph', 'bulletList', 'orderedList', 'codeBlock', 'taskList'].includes(c.type)
        );
        return (
          <li key={`${keyPrefix}-${idx}`} className="flex items-start gap-2">
            {done ? (
              <CheckSquare className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-1" />
            ) : (
              <Square className="h-3.5 w-3.5 text-txt-muted shrink-0 mt-1" />
            )}
            <div
              className={`min-w-0 flex-1 ${
                done ? 'line-through text-txt-muted' : 'text-txt-secondary'
              }`}
            >
              {hasBlockChildren
                ? renderBlockNodes(item.content, mediaCtx, `${keyPrefix}-${idx}-b`)
                : renderInlineNodes(item.content, mediaCtx)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function renderBlockNodes(
  nodes?: AdfNode[],
  mediaCtx?: MediaContext,
  keyPrefix = 'blk'
): React.ReactNode {
  if (!nodes || nodes.length === 0) return null;

  return nodes.map((block, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (block.type) {
      case 'heading': {
        const level = Math.min(Math.max(Number(block.attrs?.level ?? 2), 1), 6);
        const cls =
          level === 1
            ? 'text-base font-bold text-txt-primary pt-1'
            : level === 2
            ? 'text-[15px] font-semibold text-txt-primary pt-0.5'
            : level === 3
            ? 'text-sm font-semibold text-txt-primary pt-0.5'
            : 'text-xs font-semibold uppercase tracking-wide text-txt-primary/90 pt-0.5';
        return (
          <div key={key} className={cls}>
            {renderInlineNodes(block.content, mediaCtx)}
          </div>
        );
      }
      case 'paragraph':
        return (
          <p key={key} className="leading-relaxed">
            {renderInlineNodes(block.content, mediaCtx)}
          </p>
        );
      case 'bulletList':
        return (
          <ul key={key} className="list-disc space-y-1 pl-5">
            {(block.content ?? []).map((item, itemIdx) => (
              <li key={`${key}-li-${itemIdx}`} className="space-y-1">
                {renderBlockNodes(item.content, mediaCtx, `${key}-li-${itemIdx}`)}
              </li>
            ))}
          </ul>
        );
      case 'orderedList':
        return (
          <ol key={key} className="list-decimal space-y-1 pl-5">
            {(block.content ?? []).map((item, itemIdx) => (
              <li key={`${key}-ol-${itemIdx}`} className="space-y-1">
                {renderBlockNodes(item.content, mediaCtx, `${key}-ol-${itemIdx}`)}
              </li>
            ))}
          </ol>
        );
      case 'taskList':
        return renderTaskListNodes(block, mediaCtx, key);
      case 'decisionList':
        return (
          <ul key={key} className="space-y-1.5">
            {(block.content ?? []).map((item, itemIdx) => (
              <li
                key={`${key}-dec-${itemIdx}`}
                className="flex items-start gap-2 rounded-lg border border-subtle bg-canvas/50 px-2.5 py-1.5"
              >
                <span className="mt-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-300 shrink-0">
                  Decision
                </span>
                <span className="min-w-0 flex-1">{renderInlineNodes(item.content, mediaCtx)}</span>
              </li>
            ))}
          </ul>
        );
      case 'codeBlock': {
        const code = (block.content ?? []).map((n) => n.text ?? '').join('');
        return (
          <CodeBlockView
            key={key}
            code={code}
            language={block.attrs?.language ? String(block.attrs.language) : undefined}
          />
        );
      }
      case 'blockquote':
        return (
          <blockquote
            key={key}
            className="border-l-2 border-accent pl-3 italic text-txt-secondary space-y-1.5"
          >
            {renderBlockNodes(block.content, mediaCtx, `${key}-bq`)}
          </blockquote>
        );
      case 'panel': {
        const cfg = panelConfig(block.attrs?.panelType);
        return (
          <div
            key={key}
            className={`my-2 flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${cfg.boxClass}`}
          >
            {cfg.icon}
            <div className="min-w-0 flex-1 space-y-1.5">
              {renderBlockNodes(block.content, mediaCtx, `${key}-pnl`)}
            </div>
          </div>
        );
      }
      case 'expand':
      case 'nestedExpand':
        return (
          <AdfExpandBlock key={key} title={String(block.attrs?.title ?? 'Details')}>
            {renderBlockNodes(block.content, mediaCtx, `${key}-exp`)}
          </AdfExpandBlock>
        );
      case 'layoutSection': {
        const cols = (block.content ?? []).filter((c) => c.type === 'layoutColumn');
        return (
          <div key={key} className="my-2 flex flex-col md:flex-row gap-3">
            {cols.map((col, colIdx) => {
              const width = Number(col.attrs?.width);
              const style =
                Number.isFinite(width) && width > 0 && width <= 100
                  ? { flex: `0 0 ${width}%` }
                  : { flex: '1 1 0%' };
              return (
                <div
                  key={`${key}-col-${colIdx}`}
                  style={style}
                  className="min-w-0 space-y-2 rounded-lg border border-subtle/60 bg-canvas/30 p-2.5"
                >
                  {renderBlockNodes(col.content, mediaCtx, `${key}-col-${colIdx}`)}
                </div>
              );
            })}
          </div>
        );
      }
      case 'table':
        return (
          <div key={key} className="my-2 overflow-x-auto rounded-lg border border-subtle">
            <table className="w-full border-collapse text-left text-xs">
              <tbody>
                {(block.content ?? []).map((row, rowIdx) => (
                  <tr key={`${key}-r-${rowIdx}`} className="border-b border-subtle last:border-b-0">
                    {(row.content ?? []).map((cell, cellIdx) => {
                      const isHeader = cell.type === 'tableHeader';
                      const colspan = Number(cell.attrs?.colspan ?? 1);
                      const rowspan = Number(cell.attrs?.rowspan ?? 1);
                      const bg = getSafeCssColor(cell.attrs?.background);
                      const Tag = isHeader ? 'th' : 'td';
                      return (
                        <Tag
                          key={`${key}-r-${rowIdx}-c-${cellIdx}`}
                          colSpan={colspan > 1 ? colspan : undefined}
                          rowSpan={rowspan > 1 ? rowspan : undefined}
                          style={bg ? { backgroundColor: bg } : undefined}
                          className={`border-r border-subtle last:border-r-0 px-2.5 py-1.5 align-top space-y-1 ${
                            isHeader
                              ? 'bg-elevated font-semibold text-txt-primary'
                              : 'text-txt-secondary'
                          }`}
                        >
                          {renderBlockNodes(cell.content, mediaCtx, `${key}-r-${rowIdx}-c-${cellIdx}`)}
                        </Tag>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'blockCard':
      case 'embedCard': {
        const safeUrl = getSafeHref(block.attrs?.url);
        if (!safeUrl) {
          return (
            <div
              key={key}
              className="my-1.5 rounded-lg border border-subtle bg-elevated px-3 py-2 text-xs text-txt-muted"
            >
              {String(block.attrs?.url ?? 'Linked card')}
            </div>
          );
        }
        return (
          <a
            key={key}
            href={safeUrl}
            target="_blank"
            rel="noreferrer"
            className="my-1.5 flex items-center justify-between gap-2 rounded-lg border border-subtle bg-elevated px-3 py-2 text-xs text-accent hover:border-accent/50 hover:bg-hover transition-colors"
          >
            <span className="truncate">{safeUrl}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        );
      }
      case 'mediaSingle':
      case 'mediaGroup': {
        const mediaNodes = (block.content ?? []).filter(
          (n) => n.type === 'media' || n.type === 'mediaInline'
        );
        const captionNodes = (block.content ?? []).filter((n) => n.type === 'caption');
        return (
          <div
            key={key}
            className={
              block.type === 'mediaGroup' ? 'flex flex-wrap items-start gap-2' : 'space-y-1'
            }
          >
            {mediaNodes.map((mNode, mIdx) => (
              <AdfMediaItem
                key={mIdx}
                attrs={mNode.attrs}
                inline={false}
                attachments={mediaCtx?.attachments}
                onPreviewAttachment={mediaCtx?.onPreviewAttachment}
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
        return <hr key={key} className="border-subtle my-2" />;
      default:
        return block.content ? (
          <p key={key}>{renderInlineNodes(block.content, mediaCtx)}</p>
        ) : null;
    }
  });
}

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
      {renderBlockNodes(doc.content, mediaCtx, 'doc')}
    </div>
  );
};
