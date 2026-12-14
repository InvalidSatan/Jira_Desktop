import type { AdfDocument, AdfNode } from './types';
import { getAdfMediaDisplayName } from './attachmentUtils';

export interface AdfMentionCandidate {
  accountId: string;
  displayName: string;
}

export interface TextToAdfOptions {
  mentionUsers?: AdfMentionCandidate[];
}

export function isAdfDocument(value: unknown): value is AdfDocument {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as AdfDocument).type === 'doc' &&
    Array.isArray((value as AdfDocument).content)
  );
}

let adfIdCounter = 0;
function nextLocalId(): string {
  adfIdCounter += 1;
  return `adf-${Date.now().toString(36)}-${adfIdCounter}`;
}

function getSafeLinkHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function formatAdfTimestamp(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return String(raw);
  try {
    return new Date(num).toISOString().slice(0, 10);
  } catch {
    return String(raw);
  }
}

function extractInlineText(nodes: AdfNode[] | undefined): string {
  if (!nodes || !Array.isArray(nodes)) return '';
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        const rawText = node.text ?? '';
        const hasCode = node.marks?.some((m) => m.type === 'code');
        const hasBold = node.marks?.some((m) => m.type === 'strong');
        const hasItalic = node.marks?.some((m) => m.type === 'em');
        const hasStrike = node.marks?.some((m) => m.type === 'strike');
        const linkMark = node.marks?.find((m) => m.type === 'link');
        const href = linkMark ? getSafeLinkHref(linkMark.attrs?.href) : null;

        let out = rawText;
        if (hasCode) {
          out = `\`${out}\``;
        } else {
          if (hasBold) out = `**${out}**`;
          if (hasItalic) out = `*${out}*`;
          if (hasStrike) out = `~~${out}~~`;
        }
        if (href && rawText.trim() !== href) {
          out = `[${out}](${href})`;
        }
        return out;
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
      if (node.type === 'status') {
        const label = String(node.attrs?.text ?? '').trim();
        return label ? `[${label.toUpperCase()}]` : '';
      }
      if (node.type === 'date') {
        return formatAdfTimestamp(node.attrs?.timestamp);
      }
      if (node.type === 'emoji') {
        return String(node.attrs?.text ?? node.attrs?.shortName ?? '');
      }
      if (node.content) return extractInlineText(node.content);
      return '';
    })
    .join('');
}

function serializeListItem(item: AdfNode, bulletPrefix: string, indentLevel: number): string[] {
  const indent = '  '.repeat(indentLevel);
  const children = item.content ?? [];
  if (children.length === 0) {
    return [`${indent}${bulletPrefix}`];
  }

  const lines: string[] = [];
  children.forEach((child, idx) => {
    if (child.type === 'bulletList' || child.type === 'orderedList') {
      lines.push(...serializeListBlock(child, indentLevel + 1));
      return;
    }
    const text =
      child.type === 'paragraph' || child.type === 'heading'
        ? extractInlineText(child.content)
        : blockNodesToStrings([child], indentLevel + 1).join('\n');
    if (idx === 0) {
      lines.push(`${indent}${bulletPrefix}${text}`);
    } else if (text.trim()) {
      lines.push(`${indent}  ${text}`);
    }
  });
  return lines;
}

function serializeListBlock(listNode: AdfNode, indentLevel = 0): string[] {
  const isOrdered = listNode.type === 'orderedList';
  const items = listNode.content ?? [];
  const out: string[] = [];
  items.forEach((item, idx) => {
    const prefix = isOrdered ? `${idx + 1}. ` : '- ';
    out.push(...serializeListItem(item, prefix, indentLevel));
  });
  return out;
}

function serializeTableBlock(tableNode: AdfNode): string {
  const rows = (tableNode.content ?? []).filter((r) => r.type === 'tableRow');
  if (rows.length === 0) return '';

  const formattedRows = rows.map((row) =>
    (row.content ?? []).map((cell) => {
      const cellBlocks = blockNodesToStrings(cell.content ?? []);
      return cellBlocks.join(' ').replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\|').trim();
    })
  );

  const colCount = Math.max(1, ...formattedRows.map((r) => r.length));
  const normalizeRow = (cells: string[]) => {
    const padded = Array.from({ length: colCount }, (_, i) => cells[i] ?? '');
    return `| ${padded.join(' | ')} |`;
  };

  const lines: string[] = [];
  lines.push(normalizeRow(formattedRows[0]));
  lines.push(`| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`);
  for (let i = 1; i < formattedRows.length; i++) {
    lines.push(normalizeRow(formattedRows[i]));
  }
  return lines.join('\n');
}

function blockNodesToStrings(nodes: AdfNode[] | undefined, indentLevel = 0): string[] {
  if (!nodes || !Array.isArray(nodes)) return [];
  const blocks: string[] = [];

  for (const block of nodes) {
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
      case 'bulletList':
      case 'orderedList': {
        blocks.push(serializeListBlock(block, indentLevel).join('\n'));
        break;
      }
      case 'taskList': {
        const indent = '  '.repeat(indentLevel);
        const lines: string[] = [];
        for (const child of block.content ?? []) {
          if (child.type === 'taskList') {
            lines.push(...blockNodesToStrings([child], indentLevel + 1));
          } else {
            const done = String(child.attrs?.state ?? '').toUpperCase() === 'DONE';
            const text = extractInlineText(child.content);
            lines.push(`${indent}- [${done ? 'x' : ' '}] ${text}`);
          }
        }
        if (lines.length > 0) blocks.push(lines.join('\n'));
        break;
      }
      case 'decisionList': {
        const lines = (block.content ?? []).map(
          (item) => `- [Decision] ${extractInlineText(item.content)}`
        );
        if (lines.length > 0) blocks.push(lines.join('\n'));
        break;
      }
      case 'codeBlock': {
        const lang = (block.attrs?.language as string) ?? '';
        const code = (block.content ?? []).map((n) => n.text ?? '').join('');
        blocks.push(`\`\`\`${lang}\n${code}\n\`\`\``);
        break;
      }
      case 'blockquote': {
        const inner = blockNodesToStrings(block.content ?? []);
        const quoted = inner
          .join('\n')
          .split('\n')
          .map((line) => (line ? `> ${line}` : '>'))
          .join('\n');
        blocks.push(quoted);
        break;
      }
      case 'panel': {
        const panelType = String(block.attrs?.panelType ?? 'info').toUpperCase();
        const inner = blockNodesToStrings(block.content ?? [])
          .join('\n')
          .split('\n')
          .filter((l) => l.length > 0);
        if (inner.length === 0) {
          blocks.push(`> [${panelType}]`);
        } else {
          blocks.push(
            inner
              .map((line, idx) => (idx === 0 ? `> [${panelType}] ${line}` : `> ${line}`))
              .join('\n')
          );
        }
        break;
      }
      case 'expand':
      case 'nestedExpand': {
        const title = String(block.attrs?.title ?? 'Details').trim() || 'Details';
        const inner = blockNodesToStrings(block.content ?? []).join('\n\n').trim();
        blocks.push(inner ? `[Section: ${title}]\n${inner}` : `[Section: ${title}]`);
        break;
      }
      case 'layoutSection': {
        const cols = (block.content ?? [])
          .map((col) => blockNodesToStrings(col.content ?? []).join('\n\n').trim())
          .filter(Boolean);
        if (cols.length > 0) blocks.push(cols.join('\n\n'));
        break;
      }
      case 'table': {
        const tableMd = serializeTableBlock(block);
        if (tableMd) blocks.push(tableMd);
        break;
      }
      case 'rule': {
        blocks.push('---');
        break;
      }
      case 'blockCard':
      case 'embedCard': {
        const url = String(block.attrs?.url ?? '').trim();
        if (url) blocks.push(url);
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

  return blocks;
}

export function adfToPlainText(adf: unknown): string {
  if (!adf) return '';
  if (typeof adf === 'string') return adf;
  if (!isAdfDocument(adf)) return '';

  return blockNodesToStrings(adf.content).join('\n\n').trim();
}

function normalizeMentionCandidates(mentionUsers?: AdfMentionCandidate[]): AdfMentionCandidate[] {
  if (!mentionUsers || mentionUsers.length === 0) return [];
  const deduped = new Map<string, AdfMentionCandidate>();
  for (const u of mentionUsers) {
    const accountId = (u?.accountId ?? '').trim();
    const displayName = (u?.displayName ?? '').replace(/^@+/, '').trim();
    if (!accountId || !displayName) continue;
    if (!deduped.has(accountId)) {
      deduped.set(accountId, { accountId, displayName });
    }
  }
  return Array.from(deduped.values()).sort(
    (a, b) => b.displayName.length - a.displayName.length
  );
}

function parseInlineMarks(line: string, options?: TextToAdfOptions): AdfNode[] {
  const nodes: AdfNode[] = [];
  const mentions = normalizeMentionCandidates(options?.mentionUsers);
  let textBuffer = '';

  const flushText = () => {
    if (textBuffer.length > 0) {
      nodes.push({ type: 'text', text: textBuffer });
      textBuffer = '';
    }
  };

  let i = 0;
  while (i < line.length) {
    const slice = line.slice(i);

    // 1. Inline code
    if (slice.startsWith('`')) {
      const codeMatch = /^`([^`\n]+)`/.exec(slice);
      if (codeMatch) {
        flushText();
        nodes.push({
          type: 'text',
          text: codeMatch[1],
          marks: [{ type: 'code' }],
        });
        i += codeMatch[0].length;
        continue;
      }
    }

    // 2. Markdown link [label](url)
    if (slice.startsWith('[')) {
      const linkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/i.exec(slice);
      if (linkMatch) {
        const safeHref = getSafeLinkHref(linkMatch[2]);
        if (safeHref) {
          flushText();
          nodes.push({
            type: 'text',
            text: linkMatch[1],
            marks: [{ type: 'link', attrs: { href: safeHref } }],
          });
          i += linkMatch[0].length;
          continue;
        }
      }
    }

    // 3. Bold **...**
    if (slice.startsWith('**')) {
      const boldMatch = /^\*\*([^*\n]+(?:\*(?!\*)[^*\n]*)*)\*\*/.exec(slice);
      if (boldMatch) {
        flushText();
        nodes.push({
          type: 'text',
          text: boldMatch[1],
          marks: [{ type: 'strong' }],
        });
        i += boldMatch[0].length;
        continue;
      }
    }

    // 4. Strikethrough ~~...~~
    if (slice.startsWith('~~')) {
      const strikeMatch = /^~~([^~\n]+)~~/.exec(slice);
      if (strikeMatch) {
        flushText();
        nodes.push({
          type: 'text',
          text: strikeMatch[1],
          marks: [{ type: 'strike' }],
        });
        i += strikeMatch[0].length;
        continue;
      }
    }

    // 5. Italic *...* (single asterisk, non-whitespace bounded)
    if (slice.startsWith('*') && !slice.startsWith('**')) {
      const italicMatch = /^\*([^\s*\n](?:[^*\n]*[^\s*\n])?)\*/.exec(slice);
      if (italicMatch) {
        flushText();
        nodes.push({
          type: 'text',
          text: italicMatch[1],
          marks: [{ type: 'em' }],
        });
        i += italicMatch[0].length;
        continue;
      }
    }

    // 6. Bare URL http(s)://...
    if (
      (slice.startsWith('http://') || slice.startsWith('https://')) &&
      (i === 0 || !/[a-z0-9]/i.test(line[i - 1]))
    ) {
      const urlMatch = /^https?:\/\/[^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)?/i.exec(slice);
      if (urlMatch) {
        let rawUrl = urlMatch[0];
        while (/[.,;:!?]$/.test(rawUrl)) {
          rawUrl = rawUrl.slice(0, -1);
        }
        const safeHref = getSafeLinkHref(rawUrl);
        if (safeHref) {
          flushText();
          nodes.push({
            type: 'text',
            text: rawUrl,
            marks: [{ type: 'link', attrs: { href: safeHref } }],
          });
          i += rawUrl.length;
          continue;
        }
      }
    }

    // 7. @mention matching (only after start or delimiter, never inside email addresses)
    if (
      slice.startsWith('@') &&
      mentions.length > 0 &&
      (i === 0 || /[\s([{\-:,>"']/.test(line[i - 1]))
    ) {
      const afterAt = slice.slice(1);
      const afterAtLower = afterAt.toLowerCase();
      let matchedUser: AdfMentionCandidate | null = null;
      for (const candidate of mentions) {
        if (afterAtLower.startsWith(candidate.displayName.toLowerCase())) {
          const nextChar = afterAt[candidate.displayName.length];
          if (nextChar === undefined || !/[a-z0-9_@-]/i.test(nextChar)) {
            matchedUser = candidate;
            break;
          }
        }
      }
      if (matchedUser) {
        flushText();
        nodes.push({
          type: 'mention',
          attrs: {
            id: matchedUser.accountId,
            text: `@${matchedUser.displayName}`,
            accessLevel: '',
          },
        });
        i += 1 + matchedUser.displayName.length;
        continue;
      }
    }

    textBuffer += line[i];
    i++;
  }

  flushText();
  return nodes.length > 0 ? nodes : [{ type: 'text', text: '' }];
}

function splitMarkdownTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitMarkdownTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function isMarkdownTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && trimmed.replace(/\|/g, '').trim().length > 0;
}

export function textToAdf(markdownText: string, options?: TextToAdfOptions): AdfDocument {
  const lines = (markdownText ?? '').replace(/\r\n/g, '\n').split('\n');
  const content: AdfNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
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

    // Horizontal rule
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      content.push({ type: 'rule' });
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (headingMatch) {
      content.push({
        type: 'heading',
        attrs: { level: headingMatch[1].length },
        content: parseInlineMarks(headingMatch[2], options),
      });
      i++;
      continue;
    }

    // Markdown pipe table (header row + separator row + 0+ body rows)
    if (
      i + 1 < lines.length &&
      isMarkdownTableRow(line) &&
      isMarkdownTableSeparator(lines[i + 1])
    ) {
      const headerCells = splitMarkdownTableRow(line);
      const sepCells = splitMarkdownTableRow(lines[i + 1]);
      const colCount = Math.max(headerCells.length, sepCells.length);

      const makeCells = (rawCells: string[], cellType: 'tableHeader' | 'tableCell'): AdfNode[] =>
        Array.from({ length: colCount }, (_, colIdx) => {
          const raw = rawCells[colIdx] ?? '';
          return {
            type: cellType,
            attrs: { colspan: 1, rowspan: 1 },
            content: [
              {
                type: 'paragraph',
                content: raw ? parseInlineMarks(raw, options) : [],
              },
            ],
          };
        });

      const rows: AdfNode[] = [
        { type: 'tableRow', content: makeCells(headerCells, 'tableHeader') },
      ];
      i += 2;

      while (i < lines.length && isMarkdownTableRow(lines[i])) {
        rows.push({
          type: 'tableRow',
          content: makeCells(splitMarkdownTableRow(lines[i]), 'tableCell'),
        });
        i++;
      }

      content.push({
        type: 'table',
        attrs: { isNumberColumnEnabled: false, layout: 'default' },
        content: rows,
      });
      continue;
    }

    // Task checklist (- [ ] / - [x])
    if (/^\s*[-*]\s+\[( |x|X)\]\s+/.test(line)) {
      const taskItems: AdfNode[] = [];
      while (i < lines.length && /^\s*[-*]\s+\[( |x|X)\]\s+/.test(lines[i])) {
        const m = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/.exec(lines[i]);
        const checked = m ? m[1].toLowerCase() === 'x' : false;
        const itemText = m ? m[2] : '';
        taskItems.push({
          type: 'taskItem',
          attrs: {
            localId: nextLocalId(),
            state: checked ? 'DONE' : 'TODO',
          },
          content: itemText ? parseInlineMarks(itemText, options) : [],
        });
        i++;
      }
      content.push({
        type: 'taskList',
        attrs: { localId: nextLocalId() },
        content: taskItems,
      });
      continue;
    }

    // Bullet list
    if (/^[-*]\s+/.test(line)) {
      const listItems: AdfNode[] = [];
      while (
        i < lines.length &&
        /^[-*]\s+/.test(lines[i]) &&
        !/^\s*[-*]\s+\[( |x|X)\]\s+/.test(lines[i])
      ) {
        const itemText = lines[i].replace(/^[-*]\s+/, '');
        listItems.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInlineMarks(itemText, options) }],
        });
        i++;
      }
      content.push({ type: 'bulletList', content: listItems });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const listItems: AdfNode[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\d+\.\s+/, '');
        listItems.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInlineMarks(itemText, options) }],
        });
        i++;
      }
      content.push({ type: 'orderedList', content: listItems });
      continue;
    }

    // Multi-line blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteParagraphs: AdfNode[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        const qLine = lines[i].replace(/^\s*>\s?/, '');
        if (qLine.trim().length > 0) {
          quoteParagraphs.push({
            type: 'paragraph',
            content: parseInlineMarks(qLine, options),
          });
        }
        i++;
      }
      content.push({
        type: 'blockquote',
        content:
          quoteParagraphs.length > 0
            ? quoteParagraphs
            : [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }],
      });
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    content.push({
      type: 'paragraph',
      content: parseInlineMarks(line, options),
    });
    i++;
  }

  return {
    version: 1,
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }],
  };
}

function tableHasComplexStructure(tableNode: AdfNode): boolean {
  for (const row of tableNode.content ?? []) {
    if (row.type !== 'tableRow') return true;
    for (const cell of row.content ?? []) {
      const colspan = Number(cell.attrs?.colspan ?? 1);
      const rowspan = Number(cell.attrs?.rowspan ?? 1);
      if (colspan > 1 || rowspan > 1 || Boolean(cell.attrs?.background)) {
        return true;
      }
      const cellContent = cell.content ?? [];
      if (cellContent.length > 1) return true;
      if (cellContent.length === 1 && cellContent[0].type !== 'paragraph') {
        return true;
      }
    }
  }
  return false;
}

/**
 * Detects ADF nodes that cannot be losslessly edited via plain Markdown round-tripping.
 */
export function detectLossyAdfNodes(adf?: AdfDocument): string[] {
  if (!adf || !isAdfDocument(adf)) return [];
  const found = new Set<string>();

  const walk = (nodes?: AdfNode[]) => {
    if (!nodes) return;
    for (const node of nodes) {
      switch (node.type) {
        case 'mediaSingle':
        case 'mediaGroup':
        case 'media':
        case 'mediaInline':
          found.add('embedded media/images');
          break;
        case 'panel':
          found.add('callout panels');
          break;
        case 'expand':
        case 'nestedExpand':
          found.add('collapsible sections');
          break;
        case 'layoutSection':
          found.add('multi-column layouts');
          break;
        case 'decisionList':
          found.add('decision lists');
          break;
        case 'inlineCard':
        case 'blockCard':
        case 'embedCard':
          found.add('smart link cards');
          break;
        case 'status':
          found.add('status badges');
          break;
        case 'date':
          found.add('date pills');
          break;
        case 'table':
          if (tableHasComplexStructure(node)) {
            found.add('rich formatted tables');
          }
          break;
        default:
          break;
      }
      if (node.content && node.content.length > 0) {
        walk(node.content);
      }
    }
  };

  walk(adf.content);
  return Array.from(found);
}

/**
 * Extracts unique `@mention` candidates from an existing ADF document so edits preserve mentions.
 */
export function extractMentionsFromAdf(adf?: AdfDocument): AdfMentionCandidate[] {
  if (!adf || !isAdfDocument(adf)) return [];
  const seen = new Map<string, AdfMentionCandidate>();

  const walk = (nodes?: AdfNode[]) => {
    if (!nodes) return;
    for (const node of nodes) {
      if (node.type === 'mention' && typeof node.attrs?.id === 'string') {
        const accountId = node.attrs.id.trim();
        const displayName =
          String(node.attrs?.text ?? '')
            .replace(/^@+/, '')
            .trim() || accountId;
        if (accountId && !seen.has(accountId)) {
          seen.set(accountId, { accountId, displayName });
        }
      }
      if (node.content && node.content.length > 0) {
        walk(node.content);
      }
    }
  };

  walk(adf.content);
  return Array.from(seen.values());
}

function cloneAdfNode(node: AdfNode): AdfNode {
  return JSON.parse(JSON.stringify(node)) as AdfNode;
}

function isAdfContentEmpty(nodes: AdfNode[]): boolean {
  if (nodes.length === 0) return true;
  if (nodes.length === 1 && nodes[0].type === 'paragraph') {
    const inner = nodes[0].content ?? [];
    return inner.length === 0 || inner.every((n) => n.type === 'text' && !(n.text ?? '').trim());
  }
  return false;
}

/**
 * Safely appends Markdown content to an existing ADF document without altering prior blocks.
 */
export function appendMarkdownToAdf(
  originalAdf: AdfDocument | undefined,
  markdownToAppend: string,
  options?: TextToAdfOptions
): AdfDocument {
  const baseContent: AdfNode[] = isAdfDocument(originalAdf)
    ? originalAdf.content.map(cloneAdfNode)
    : [];

  const trimmed = (markdownToAppend ?? '').trim();
  if (!trimmed) {
    return {
      version: 1,
      type: 'doc',
      content:
        baseContent.length > 0
          ? baseContent
          : [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }],
    };
  }

  const appendDoc = textToAdf(markdownToAppend, options);
  if (isAdfContentEmpty(baseContent)) {
    return appendDoc;
  }

  return {
    version: 1,
    type: 'doc',
    content: [...baseContent, { type: 'rule' }, ...appendDoc.content],
  };
}

function collectMediaSignatures(nodes?: AdfNode[], out = new Set<string>()): Set<string> {
  if (!nodes) return out;
  for (const node of nodes) {
    if (node.type === 'media' || node.type === 'mediaInline') {
      const id = typeof node.attrs?.id === 'string' ? node.attrs.id.trim() : '';
      const url = typeof node.attrs?.url === 'string' ? node.attrs.url.trim() : '';
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt.trim() : '';
      if (id) out.add(`id:${id}`);
      if (url) out.add(`url:${url}`);
      if (alt) out.add(`alt:${alt}`);
    }
    if (node.content && node.content.length > 0) {
      collectMediaSignatures(node.content, out);
    }
  }
  return out;
}

/**
 * Re-attaches top-level `mediaSingle` / `mediaGroup` blocks from the original ADF
 * that would otherwise be dropped by a plain Markdown replace edit.
 */
export function mergePreservedMediaIntoAdf(
  originalAdf: AdfDocument | undefined,
  nextAdf: AdfDocument
): AdfDocument {
  if (!originalAdf || !isAdfDocument(originalAdf)) return nextAdf;

  const existingMedia = collectMediaSignatures(nextAdf.content);
  const preservedBlocks: AdfNode[] = [];

  for (const block of originalAdf.content) {
    if (block.type !== 'mediaSingle' && block.type !== 'mediaGroup') continue;
    const blockSigs = collectMediaSignatures([block]);
    const alreadyPresent =
      blockSigs.size > 0 && Array.from(blockSigs).every((sig) => existingMedia.has(sig));
    if (!alreadyPresent) {
      preservedBlocks.push(cloneAdfNode(block));
    }
  }

  if (preservedBlocks.length === 0) return nextAdf;
  const nextContent = isAdfContentEmpty(nextAdf.content) ? [] : nextAdf.content;

  return {
    version: 1,
    type: 'doc',
    content: [...nextContent, ...preservedBlocks],
  };
}
