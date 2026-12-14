import type { AdfDocument, AdfNode } from './types';
import { getAdfMediaDisplayName } from './attachmentUtils';

export function isAdfDocument(value: unknown): value is AdfDocument {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as AdfDocument).type === 'doc' &&
    Array.isArray((value as AdfDocument).content)
  );
}

function extractInlineText(nodes: AdfNode[] | undefined): string {
  if (!nodes || !Array.isArray(nodes)) return '';
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        const text = node.text ?? '';
        const hasCode = node.marks?.some((m) => m.type === 'code');
        const hasBold = node.marks?.some((m) => m.type === 'strong');
        if (hasCode) return `\`${text}\``;
        if (hasBold) return `**${text}**`;
        return text;
      }
      if (node.type === 'hardBreak') return '\n';
      if (node.type === 'mention') {
        const mentionText = (node.attrs?.text as string) ?? '@user';
        return mentionText;
      }
      if (node.type === 'inlineCard') {
        return (node.attrs?.url as string) ?? '';
      }
      if (node.type === 'media' || node.type === 'mediaInline') {
        return `[Attachment: ${getAdfMediaDisplayName(node.attrs)}]`;
      }
      if (node.content) return extractInlineText(node.content);
      return '';
    })
    .join('');
}

export function adfToPlainText(adf: unknown): string {
  if (!adf) return '';
  if (typeof adf === 'string') return adf;
  if (!isAdfDocument(adf)) return '';

  const blocks: string[] = [];
  for (const block of adf.content) {
    switch (block.type) {
      case 'heading': {
        const level = Number(block.attrs?.level ?? 2);
        const prefix = '#'.repeat(Math.min(Math.max(level, 1), 6));
        blocks.push(`${prefix} ${extractInlineText(block.content)}`);
        break;
      }
      case 'paragraph': {
        blocks.push(extractInlineText(block.content));
        break;
      }
      case 'bulletList': {
        const items = (block.content ?? []).map((item) => `- ${extractInlineText(item.content)}`);
        blocks.push(items.join('\n'));
        break;
      }
      case 'orderedList': {
        const items = (block.content ?? []).map((item, idx) => `${idx + 1}. ${extractInlineText(item.content)}`);
        blocks.push(items.join('\n'));
        break;
      }
      case 'codeBlock': {
        const lang = (block.attrs?.language as string) ?? '';
        const code = (block.content ?? []).map((n) => n.text ?? '').join('');
        blocks.push(`\`\`\`${lang}\n${code}\n\`\`\``);
        break;
      }
      case 'blockquote': {
        const quote = (block.content ?? []).map((n) => extractInlineText(n.content)).join('\n');
        blocks.push(`> ${quote}`);
        break;
      }
      case 'rule': {
        blocks.push('---');
        break;
      }
      case 'mediaSingle':
      case 'mediaGroup': {
        const mediaTexts = (block.content ?? [])
          .filter((child) => child.type === 'media' || child.type === 'mediaInline')
          .map((child) => `[Attachment: ${getAdfMediaDisplayName(child.attrs)}]`);
        const captions = (block.content ?? [])
          .filter((child) => child.type === 'caption')
          .map((child) => extractInlineText(child.content))
          .filter(Boolean);
        const line = [...mediaTexts, ...captions].join(' ').trim();
        if (line) blocks.push(line);
        break;
      }
      default: {
        const fallback = extractInlineText(block.content);
        if (fallback) blocks.push(fallback);
      }
    }
  }

  return blocks.join('\n\n').trim();
}

function parseInlineMarks(line: string): AdfNode[] {
  const nodes: AdfNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      nodes.push({ type: 'text', text: line.slice(lastIdx, match.index) });
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push({
        type: 'text',
        text: token.slice(1, -1),
        marks: [{ type: 'code' }],
      });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push({
        type: 'text',
        text: token.slice(2, -2),
        marks: [{ type: 'strong' }],
      });
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < line.length) {
    nodes.push({ type: 'text', text: line.slice(lastIdx) });
  }
  return nodes.length > 0 ? nodes : [{ type: 'text', text: '' }];
}

export function textToAdf(markdownText: string): AdfDocument {
  const lines = (markdownText ?? '').replace(/\r\n/g, '\n').split('\n');
  const content: AdfNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim() || 'text';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      content.push({
        type: 'codeBlock',
        attrs: { language: lang },
        content: [{ type: 'text', text: codeLines.join('\n') }],
      });
      i++;
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (headingMatch) {
      content.push({
        type: 'heading',
        attrs: { level: headingMatch[1].length },
        content: parseInlineMarks(headingMatch[2]),
      });
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const listItems: AdfNode[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^[-*]\s+/, '');
        listItems.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInlineMarks(itemText) }],
        });
        i++;
      }
      content.push({ type: 'bulletList', content: listItems });
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const listItems: AdfNode[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\d+\.\s+/, '');
        listItems.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInlineMarks(itemText) }],
        });
        i++;
      }
      content.push({ type: 'orderedList', content: listItems });
      continue;
    }

    if (line.trim().startsWith('> ')) {
      content.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: parseInlineMarks(line.trim().slice(2)) }],
      });
      i++;
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    content.push({
      type: 'paragraph',
      content: parseInlineMarks(line),
    });
    i++;
  }

  return {
    version: 1,
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }],
  };
}
