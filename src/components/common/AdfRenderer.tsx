import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { AdfDocument, AdfNode } from '../../shared/types';
import { textToAdf } from '../../shared/adf';

function renderInlineNodes(nodes?: AdfNode[]): React.ReactNode {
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
      return <React.Fragment key={idx}>{renderInlineNodes(node.content)}</React.Fragment>;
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
}> = ({ adf, fallbackText }) => {
  const doc = adf ?? (fallbackText ? textToAdf(fallbackText) : undefined);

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
                {renderInlineNodes(block.content)}
              </div>
            );
          }
          case 'paragraph':
            return (
              <p key={idx} className="leading-relaxed">
                {renderInlineNodes(block.content)}
              </p>
            );
          case 'bulletList':
            return (
              <ul key={idx} className="list-disc space-y-1 pl-5">
                {(block.content ?? []).map((item, itemIdx) => (
                  <li key={itemIdx}>{renderInlineNodes(item.content?.[0]?.content ?? item.content)}</li>
                ))}
              </ul>
            );
          case 'orderedList':
            return (
              <ol key={idx} className="list-decimal space-y-1 pl-5">
                {(block.content ?? []).map((item, itemIdx) => (
                  <li key={itemIdx}>{renderInlineNodes(item.content?.[0]?.content ?? item.content)}</li>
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
                  <p key={nIdx}>{renderInlineNodes(n.content)}</p>
                ))}
              </blockquote>
            );
          case 'rule':
            return <hr key={idx} className="border-subtle my-2" />;
          default:
            return (
              <p key={idx}>{renderInlineNodes(block.content)}</p>
            );
        }
      })}
    </div>
  );
};
