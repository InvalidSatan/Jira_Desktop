import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const README_PATH = path.join(ROOT_DIR, 'README.md');
const PKG_PATH = path.join(ROOT_DIR, 'package.json');
const ICON_PATH = path.join(ROOT_DIR, 'build', 'icon.svg');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const HTML_OUT = path.join(DOCS_DIR, 'JIRA-Desktop-Guide.html');
const PDF_OUT = path.join(DOCS_DIR, 'JIRA-Desktop-Guide.pdf');

// ---------------------------------------------------------------------------
// Text & Markdown Primitives
// ---------------------------------------------------------------------------

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, '$1')
    .replace(/&/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function stripInlineMarkdown(text) {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .trim();
}

/**
 * Escapes HTML BEFORE transforming markdown inline syntax so literals such as
 * `< 1h`, `v*`, or `<details>` never break document markup.
 */
function renderInline(rawText) {
  const codeSegments = [];
  const withCodeTokens = String(rawText).replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSegments.length;
    codeSegments.push(`<code class="inline-code">${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  const linkSegments = [];
  const withLinkTokens = withCodeTokens.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_, label, url) => {
      const idx = linkSegments.length;
      const safeUrl = escapeHtml(url.trim());
      const renderedLabel = formatTypography(escapeHtml(label));
      const isExternal = /^https?:\/\//i.test(url.trim());
      const attrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      linkSegments.push(`<a class="doc-link" href="${safeUrl}"${attrs}>${renderedLabel}</a>`);
      return `\u0000LINK${idx}\u0000`;
    }
  );

  let html = escapeHtml(withLinkTokens);
  html = formatTypography(html);

  html = html.replace(/\u0000LINK(\d+)\u0000/g, (_, i) => linkSegments[Number(i)]);
  html = html.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSegments[Number(i)]);
  return html;
}

function formatTypography(escapedText) {
  return escapedText
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(>])\*([^*\n]+)\*(?=$|[\s).,;:<])/g, '$1<em>$2</em>');
}

function parseShieldBadge(line) {
  const match = line.trim().match(/^!\[([^\]]*)\]\((https:\/\/img\.shields\.io\/badge\/([^?\s)]+)[^)]*)\)$/);
  if (!match) return null;
  const [, alt, , rawSpec] = match;
  // Shields uses single `-` as separator; `--` escapes a literal `-`
  const sentinel = '\u0001';
  const parts = rawSpec.replace(/--/g, sentinel).split('-');
  if (parts.length < 3) return null;
  const decodeShieldPart = (s) =>
    decodeURIComponent(s.replace(new RegExp(sentinel, 'g'), '-').replace(/_/g, ' '));
  const label = decodeShieldPart(parts[0]);
  const value = decodeShieldPart(parts.slice(1, -1).join('-'));
  const rawColor = parts[parts.length - 1].replace(/[^0-9a-fA-F]/g, '');
  const color = /^[0-9a-fA-F]{6}$/.test(rawColor) ? `#${rawColor}` : '#3B82F6';
  return { alt, label, value, color };
}

// ---------------------------------------------------------------------------
// README Parser
// ---------------------------------------------------------------------------

function parseHero(heroMarkdown) {
  const lines = heroMarkdown.split(/\r?\n/);
  let title = 'JIRA Desktop';
  let tagline = '';
  const badges = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('# ')) {
      title = trimmed.slice(2).trim();
      continue;
    }
    if (trimmed.startsWith('**') && trimmed.endsWith('**') && !tagline) {
      tagline = trimmed.slice(2, -2).trim();
      continue;
    }
    const badge = parseShieldBadge(trimmed);
    if (badge) {
      badges.push(badge);
    }
  }
  return { title, tagline, badges };
}

const SECTION_META = [
  { match: /^overview$/i, id: 'overview', navLabel: 'Overview', eyebrow: 'WORKSPACE MODES' },
  { match: /^core capabilities$/i, id: 'core-capabilities', navLabel: 'Core Capabilities', eyebrow: 'FEATURE SUITE' },
  { match: /^live watch/i, id: 'live-watch', navLabel: 'Live Watch & Alerts', eyebrow: 'REAL-TIME MONITORING' },
  { match: /^architecture/i, id: 'architecture-security', navLabel: 'Architecture & Security', eyebrow: 'SYSTEM DESIGN' },
  { match: /^quick start$/i, id: 'quick-start', navLabel: 'Quick Start', eyebrow: 'SETUP & DISTRIBUTION' },
  { match: /^connecting to live jira cloud$/i, id: 'live-jira-cloud', navLabel: 'Live Jira Cloud Setup', eyebrow: 'CLOUD ONBOARDING' },
  { match: /^keyboard shortcuts$/i, id: 'keyboard-shortcuts', navLabel: 'Keyboard Shortcuts', eyebrow: 'SPEED & NAVIGATION' },
  { match: /^project structure$/i, id: 'project-structure', navLabel: 'Project Structure', eyebrow: 'CODEBASE MAP' },
  { match: /^development/i, id: 'development-testing', navLabel: 'Development & Testing', eyebrow: 'ENGINEERING' },
];

function parseReadmeSections(markdown) {
  const lines = markdown.split(/\r?\n/);
  const heroLines = [];
  const sections = [];
  let currentSection = null;
  let inCodeFence = false;
  let pastFirstDivider = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
    }

    if (!inCodeFence && trimmed.startsWith('## ')) {
      pastFirstDivider = true;
      const heading = trimmed.slice(3).trim();
      const meta = SECTION_META.find((m) => m.match.test(heading));
      currentSection = {
        index: sections.length + 1,
        title: heading,
        id: meta ? meta.id : slugify(heading),
        navLabel: meta ? meta.navLabel : heading,
        eyebrow: meta ? meta.eyebrow : 'SECTION',
        lines: [],
      };
      sections.push(currentSection);
      continue;
    }

    if (!currentSection) {
      if (!pastFirstDivider && trimmed === '---') {
        pastFirstDivider = true;
        continue;
      }
      if (!pastFirstDivider) {
        heroLines.push(line);
      }
    } else {
      currentSection.lines.push(line);
    }
  }

  for (const sec of sections) {
    while (sec.lines.length && (sec.lines[0].trim() === '' || sec.lines[0].trim() === '---')) {
      sec.lines.shift();
    }
    while (
      sec.lines.length &&
      (sec.lines[sec.lines.length - 1].trim() === '' || sec.lines[sec.lines.length - 1].trim() === '---')
    ) {
      sec.lines.pop();
    }
  }

  return {
    hero: parseHero(heroLines.join('\n')),
    sections,
  };
}

function parseTableRow(line) {
  const stripped = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  let inCode = false;
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
    } else if (ch === '\\' && stripped[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseBlocks(lines) {
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || trimmed === '---') {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = (fenceMatch[1] || 'text').toLowerCase();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push({ type: 'code', lang, content: codeLines.join('\n') });
      continue;
    }

    // <details> block
    if (trimmed.startsWith('<details>')) {
      let summary = 'Details';
      const innerLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('</details>')) {
        const innerTrim = lines[i].trim();
        const sumMatch = innerTrim.match(/^<summary>(.*?)<\/summary>$/);
        if (sumMatch) {
          summary = sumMatch[1].trim();
        } else {
          innerLines.push(lines[i]);
        }
        i += 1;
      }
      i += 1;
      blocks.push({
        type: 'details',
        summary,
        blocks: parseBlocks(innerLines),
      });
      continue;
    }

    // H3 heading
    if (trimmed.startsWith('### ')) {
      blocks.push({ type: 'h3', text: trimmed.slice(4).trim() });
      i += 1;
      continue;
    }

    // GitHub Alert / Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const alertMatch = quoteLines[0]?.match(/^\[!(TIP|NOTE|IMPORTANT|WARNING|CAUTION)\]$/i);
      if (alertMatch) {
        blocks.push({
          type: 'alert',
          variant: alertMatch[1].toUpperCase(),
          lines: quoteLines.slice(1).filter(Boolean),
        });
      } else {
        blocks.push({
          type: 'quote',
          lines: quoteLines.filter(Boolean),
        });
      }
      continue;
    }

    // Markdown pipe table
    if (trimmed.startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(trimmed);
      i += 2; // skip header + separator
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur === '---' ||
        cur.startsWith('### ') ||
        cur.startsWith('```') ||
        cur.startsWith('>') ||
        cur.startsWith('<details>') ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        (cur.startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length) {
      blocks.push({ type: 'p', text: paraLines.join(' ') });
    }
  }

  return blocks;
}

// ---------------------------------------------------------------------------
// Inline SVG Assets (Zero External Dependencies)
// ---------------------------------------------------------------------------

const ICONS = {
  tabs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18"/><path d="M9 4v5"/><path d="M15 4v5"/></svg>`,
  inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>`,
  chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/></svg>`,
  kanban: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/><path d="M3 9h6"/><path d="M9 14h6"/></svg>`,
  ticket: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
  headset: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>`,
  network: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/></svg>`,
  palette: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
  key: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`,
  database: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  tip: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/></svg>`,
  info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
  printer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
};

function renderArchitectureDiagramSvg() {
  return `
  <div class="diagram-card">
    <div class="diagram-header">
      <div class="diagram-title">System Process Boundary &amp; Atlassian Cloud Data Flow</div>
      <div class="diagram-badge">Sandboxed Electron 33 Architecture</div>
    </div>
    <svg class="arch-svg" viewBox="0 0 920 334" width="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="JIRA Desktop Process Architecture Diagram">
      <defs>
        <linearGradient id="archRendererBg" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#EFF6FF"/>
          <stop offset="100%" stop-color="#DBEAFE"/>
        </linearGradient>
        <linearGradient id="archBridgeBg" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#4F46E5"/>
          <stop offset="100%" stop-color="#3730A3"/>
        </linearGradient>
        <linearGradient id="archMainBg" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0F172A"/>
          <stop offset="100%" stop-color="#1E293B"/>
        </linearGradient>
        <linearGradient id="archCloudBg" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ECFDF5"/>
          <stop offset="100%" stop-color="#D1FAE5"/>
        </linearGradient>
        <marker id="arrowCobalt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#3B82F6"/>
        </marker>
        <marker id="arrowSlate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#64748B"/>
        </marker>
        <marker id="arrowEmerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#10B981"/>
        </marker>
      </defs>

      <!-- Background subtle dot pattern -->
      <rect x="0" y="0" width="920" height="334" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>

      <!-- Column 1: Renderer Process -->
      <rect x="18" y="20" width="214" height="294" rx="12" fill="url(#archRendererBg)" stroke="#93C5FD" stroke-width="1.4"/>
      <text x="34" y="45" font-size="10.5" font-weight="700" fill="#1E40AF" letter-spacing="0.06em" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">RENDERER PROCESS</text>
      <text x="34" y="61" font-size="9.5" font-weight="500" fill="#3B82F6" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Sandboxed UI · No Node Access</text>

      <!-- UI Node -->
      <rect x="34" y="84" width="182" height="74" rx="9" fill="#FFFFFF" stroke="#60A5FA" stroke-width="1.3"/>
      <rect x="44" y="96" width="8" height="50" rx="4" fill="#3B82F6"/>
      <text x="62" y="114" font-size="11.5" font-weight="700" fill="#0F172A" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">React 18 UI Layer</text>
      <text x="62" y="131" font-size="9.8" fill="#475569" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Tailwind CSS 3.4 + Recharts</text>
      <text x="62" y="146" font-size="9.5" fill="#64748B" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Multi-Tab Workspace &amp; SVG</text>

      <!-- Arrow UI -> Store -->
      <line x1="125" y1="158" x2="125" y2="196" stroke="#3B82F6" stroke-width="1.8" marker-end="url(#arrowCobalt)"/>

      <!-- Store Node -->
      <rect x="34" y="202" width="182" height="84" rx="9" fill="#FFFFFF" stroke="#60A5FA" stroke-width="1.3"/>
      <rect x="44" y="214" width="8" height="60" rx="4" fill="#06B6D4"/>
      <text x="62" y="232" font-size="11.5" font-weight="700" fill="#0F172A" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Zustand Store</text>
      <text x="62" y="249" font-size="9.8" fill="#475569" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Client JQL / AQL Query Engine</text>
      <text x="62" y="264" font-size="9.5" fill="#64748B" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Demo Persistence (localStorage)</text>

      <!-- Bridge Column: Preload contextBridge -->
      <line x1="216" y1="244" x2="254" y2="244" stroke="#3B82F6" stroke-width="2" marker-end="url(#arrowCobalt)"/>

      <!-- Dashed Security Boundary Line -->
      <line x1="305" y1="18" x2="305" y2="316" stroke="#CBD5E1" stroke-width="1.4" stroke-dasharray="5 4"/>
      <rect x="260" y="146" width="90" height="122" rx="10" fill="url(#archBridgeBg)" stroke="#818CF8" stroke-width="1.4"/>
      <text x="305" y="176" text-anchor="middle" font-size="10.5" font-weight="700" fill="#FFFFFF" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Preload</text>
      <text x="305" y="191" text-anchor="middle" font-size="10" font-weight="600" fill="#E0E7FF" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">contextBridge</text>
      <rect x="270" y="206" width="70" height="22" rx="5" fill="rgba(255,255,255,0.16)"/>
      <text x="305" y="220.5" text-anchor="middle" font-size="8.6" font-weight="600" fill="#F8FAFC" font-family="'Consolas', 'Cascadia Mono', monospace">isolation: true</text>
      <rect x="270" y="234" width="70" height="22" rx="5" fill="rgba(255,255,255,0.16)"/>
      <text x="305" y="248.5" text-anchor="middle" font-size="8.6" font-weight="600" fill="#F8FAFC" font-family="'Consolas', 'Cascadia Mono', monospace">sandbox: true</text>

      <!-- Arrow Bridge -> Main IPC -->
      <path d="M 350 207 L 368 207 L 368 122 L 386 122" fill="none" stroke="#3B82F6" stroke-width="2" marker-end="url(#arrowCobalt)"/>

      <!-- Column 3: Electron Main Process -->
      <rect x="378" y="20" width="256" height="294" rx="12" fill="url(#archMainBg)" stroke="#334155" stroke-width="1.4"/>
      <text x="396" y="45" font-size="10.5" font-weight="700" fill="#93C5FD" letter-spacing="0.06em" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">ELECTRON MAIN PROCESS</text>
      <text x="396" y="61" font-size="9.5" font-weight="500" fill="#94A3B8" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Trusted OS Runtime &amp; Secrets Vault</text>

      <!-- IPC Handlers -->
      <rect x="394" y="80" width="224" height="62" rx="9" fill="#1E293B" stroke="#475569" stroke-width="1.2"/>
      <rect x="404" y="92" width="7" height="38" rx="3.5" fill="#60A5FA"/>
      <text x="420" y="107" font-size="11" font-weight="700" fill="#F8FAFC" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">IPC Handlers &amp; Tray</text>
      <text x="420" y="124" font-size="9.5" fill="#CBD5E1" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Native Notifications + URL Guards</text>

      <!-- Branching lines from IPC -->
      <path d="M 454 142 L 454 166" fill="none" stroke="#94A3B8" stroke-width="1.6" marker-end="url(#arrowSlate)"/>
      <path d="M 556 142 L 556 238" fill="none" stroke="#34D399" stroke-width="1.8" marker-end="url(#arrowEmerald)"/>

      <!-- Vault Node -->
      <rect x="394" y="172" width="144" height="58" rx="8" fill="#1E293B" stroke="#F59E0B" stroke-opacity="0.65" stroke-width="1.2"/>
      <text x="406" y="191" font-size="10.5" font-weight="700" fill="#FCD34D" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">OS Credential Vault</text>
      <text x="406" y="206" font-size="9" fill="#E2E8F0" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">DPAPI / Keychain</text>
      <text x="406" y="219" font-size="8.8" fill="#94A3B8" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">+ Atomic config.json</text>

      <!-- JiraCloudClient Node -->
      <rect x="394" y="244" width="224" height="54" rx="8" fill="#0F172A" stroke="#34D399" stroke-width="1.4"/>
      <rect x="404" y="254" width="7" height="34" rx="3.5" fill="#10B981"/>
      <text x="420" y="269" font-size="11" font-weight="700" fill="#F8FAFC" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">JiraCloudClient (HTTPS)</text>
      <text x="420" y="285" font-size="9.3" fill="#A7F3D0" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Isolated Session · Token Injected Main-Side</text>

      <!-- Fan-out connectors from JiraCloudClient to Cloud APIs -->
      <path d="M 618 271 L 650 271 L 650 108 L 678 108" fill="none" stroke="#10B981" stroke-width="1.6" marker-end="url(#arrowEmerald)"/>
      <path d="M 650 163 L 678 163" fill="none" stroke="#10B981" stroke-width="1.6" marker-end="url(#arrowEmerald)"/>
      <path d="M 650 218 L 678 218" fill="none" stroke="#10B981" stroke-width="1.6" marker-end="url(#arrowEmerald)"/>
      <path d="M 650 271 L 678 271" fill="none" stroke="#10B981" stroke-width="1.6" marker-end="url(#arrowEmerald)"/>

      <!-- Column 4: Atlassian Cloud APIs -->
      <rect x="668" y="20" width="234" height="294" rx="12" fill="url(#archCloudBg)" stroke="#6EE7B7" stroke-width="1.4"/>
      <text x="684" y="45" font-size="10.5" font-weight="700" fill="#065F46" letter-spacing="0.06em" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">ATLASSIAN CLOUD APIS</text>
      <text x="684" y="61" font-size="9.5" font-weight="500" fill="#047857" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Direct TLS Integration (*.atlassian.net)</text>

      <!-- API Card 1 -->
      <rect x="684" y="82" width="202" height="46" rx="8" fill="#FFFFFF" stroke="#A7F3D0" stroke-width="1.3"/>
      <text x="696" y="102" font-size="10.8" font-weight="700" fill="#0F172A" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Jira Platform REST API v3</text>
      <text x="696" y="117" font-size="9" fill="#475569" font-family="'Consolas', 'Cascadia Mono', monospace">/rest/api/3/* · Issues, JQL, Media</text>

      <!-- API Card 2 -->
      <rect x="684" y="137" width="202" height="46" rx="8" fill="#FFFFFF" stroke="#A7F3D0" stroke-width="1.3"/>
      <text x="696" y="157" font-size="10.8" font-weight="700" fill="#0F172A" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">Jira Software Agile API 1.0</text>
      <text x="696" y="172" font-size="9" fill="#475569" font-family="'Consolas', 'Cascadia Mono', monospace">/rest/agile/1.0/* · Boards, Sprints</text>

      <!-- API Card 3 -->
      <rect x="684" y="192" width="202" height="46" rx="8" fill="#FFFFFF" stroke="#A7F3D0" stroke-width="1.3"/>
      <text x="696" y="212" font-size="10.8" font-weight="700" fill="#0F172A" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">JSM Service Desk API</text>
      <text x="696" y="227" font-size="9" fill="#475569" font-family="'Consolas', 'Cascadia Mono', monospace">/rest/servicedeskapi/* · SLAs, CAB</text>

      <!-- API Card 4 -->
      <rect x="684" y="247" width="202" height="46" rx="8" fill="#FFFFFF" stroke="#A7F3D0" stroke-width="1.3"/>
      <text x="696" y="267" font-size="10.8" font-weight="700" fill="#0F172A" font-family="'Segoe UI Variable', 'Segoe UI', sans-serif">JSM Assets Cloud API v1</text>
      <text x="696" y="282" font-size="9" fill="#475569" font-family="'Consolas', 'Cascadia Mono', monospace">api.atlassian.com/jsm/assets/v1</text>
    </svg>
  </div>`;
}

// ---------------------------------------------------------------------------
// Code & Directory Tree Highlighters
// ---------------------------------------------------------------------------

function highlightShellCode(code) {
  return code
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('#')) {
        return `<span class="tok-comment">${escapeHtml(line)}</span>`;
      }
      const escaped = escapeHtml(line);
      return escaped
        .replace(
          /^(\s*)(git|cd|npm|chmod|xattr)\b/,
          '$1<span class="tok-cmd">$2</span>'
        )
        .replace(
          /\b(clone|install|run|build|start|test|typecheck|dev:vite|dev|dist:mac:arm64|dist:mac:x64|dist:mac|dist:win)\b/g,
          '<span class="tok-sub">$1</span>'
        )
        .replace(
          /(&quot;[^&]+&quot;|https?:\/\/[^\s]+)/g,
          '<span class="tok-str">$1</span>'
        );
    })
    .join('\n');
}

function highlightProjectTree(treeText) {
  return treeText
    .split(/\r?\n/)
    .map((line) => {
      const hashIdx = line.indexOf('#');
      const mainPart = hashIdx >= 0 ? line.slice(0, hashIdx) : line;
      const commentPart = hashIdx >= 0 ? line.slice(hashIdx) : '';

      const treeMatch = mainPart.match(/^([│├└─\s]*)(.*)$/);
      const prefix = treeMatch ? treeMatch[1] : '';
      const entry = treeMatch ? treeMatch[2] : mainPart;

      const isDir = entry.trim().endsWith('/');
      const entryHtml = isDir
        ? `<span class="tok-dir">${escapeHtml(entry)}</span>`
        : `<span class="tok-file">${escapeHtml(entry)}</span>`;

      const prefixHtml = prefix ? `<span class="tok-tree">${escapeHtml(prefix)}</span>` : '';
      const commentHtml = commentPart
        ? `<span class="tok-comment">${escapeHtml(commentPart)}</span>`
        : '';

      return `${prefixHtml}${entryHtml}${commentHtml}`;
    })
    .join('\n');
}

function renderCodeBlock(lang, content, { compactTree = false } = {}) {
  const isTree = lang === 'text' && content.includes('├──');
  const displayLang = isTree ? 'DIRECTORY TREE' : lang.toUpperCase();
  let highlighted;
  if (isTree) {
    highlighted = highlightProjectTree(content);
  } else if (lang === 'bash' || lang === 'powershell' || lang === 'sh' || lang === 'ps1') {
    highlighted = highlightShellCode(content);
  } else {
    highlighted = escapeHtml(content);
  }

  return `
  <div class="code-block${compactTree ? ' code-block-tree' : ''}">
    <div class="code-header">
      <div class="code-dots" aria-hidden="true">
        <span class="dot dot-red"></span>
        <span class="dot dot-amber"></span>
        <span class="dot dot-green"></span>
      </div>
      <span class="code-lang">${escapeHtml(displayLang)}</span>
      <button type="button" class="copy-btn screen-only" data-copy-target="next" title="Copy snippet">
        ${ICONS.copy}
        <span>Copy</span>
      </button>
    </div>
    <pre class="code-pre${isTree ? ' tree-pre' : ''}"><code>${highlighted}</code></pre>
  </div>`;
}

// ---------------------------------------------------------------------------
// Generic & Specialized Section Renderers
// ---------------------------------------------------------------------------

function renderGenericBlocks(blocks) {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'p':
          return `<p class="body-p">${renderInline(block.text)}</p>`;
        case 'h3':
          return `<h3 class="sub-heading">${renderInline(block.text)}</h3>`;
        case 'ul':
          return `<ul class="styled-list">${block.items
            .map((item) => `<li>${renderInline(item)}</li>`)
            .join('')}</ul>`;
        case 'ol':
          return `<ol class="styled-ol">${block.items
            .map((item) => `<li>${renderInline(item)}</li>`)
            .join('')}</ol>`;
        case 'code':
          if (block.lang === 'mermaid') {
            return renderArchitectureDiagramSvg();
          }
          return renderCodeBlock(block.lang, block.content);
        case 'alert':
          return renderAlertCallout(block.variant, block.lines);
        case 'quote':
          return `<blockquote class="quote-box">${block.lines
            .map((l) => `<p>${renderInline(l)}</p>`)
            .join('')}</blockquote>`;
        case 'table':
          return renderStyledTable(block.headers, block.rows);
        case 'details':
          return renderDetailsCard(block.summary, block.blocks);
        default:
          return '';
      }
    })
    .join('\n');
}

function renderAlertCallout(variant, lines) {
  const isTip = variant === 'TIP';
  const cls = isTip ? 'callout callout-tip' : 'callout callout-note';
  const icon = isTip ? ICONS.tip : ICONS.info;
  return `
  <div class="${cls}">
    <div class="callout-icon">${icon}</div>
    <div class="callout-body">
      <div class="callout-label">${escapeHtml(variant)}</div>
      ${lines.map((line) => `<p>${renderInline(line)}</p>`).join('')}
    </div>
  </div>`;
}

function renderDetailsCard(summary, innerBlocks) {
  return `
  <div class="callout callout-note details-card">
    <div class="callout-icon">${ICONS.info}</div>
    <div class="callout-body">
      <div class="callout-label">${renderInline(summary)}</div>
      ${renderGenericBlocks(innerBlocks)}
    </div>
  </div>`;
}

function renderStyledTable(headers, rows, options = {}) {
  const { colWidths = [], className = '' } = options;
  const colgroup =
    colWidths.length === headers.length
      ? `<colgroup>${colWidths.map((w) => `<col style="width: ${w}">`).join('')}</colgroup>`
      : '';
  return `
  <div class="table-wrap ${className}">
    <table class="data-table">
      ${colgroup}
      <thead>
        <tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join('')}</tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) =>
              `<tr>${row
                .map((cell, idx) => `<td${idx === 0 ? ' class="td-lead"' : ''}>${renderInline(cell)}</td>`)
                .join('')}</tr>`
          )
          .join('')}
      </tbody>
    </table>
  </div>`;
}

// Section 01: Overview -> Intro + 2 side-by-side Mode Cards
function renderOverviewSection(blocks) {
  const parts = [];
  for (const block of blocks) {
    if (block.type === 'table' && block.rows.length === 2) {
      const cardsHtml = block.rows
        .map((row, idx) => {
          const isDemo = idx === 0;
          const accentClass = isDemo ? 'mode-demo' : 'mode-live';
          const badgeText = isDemo ? 'ZERO-SETUP SANDBOX' : 'PRODUCTION ATLASSIAN';
          const [mode, purpose, persistence] = row;
          return `
          <div class="mode-card ${accentClass}">
            <div class="mode-card-top">
              <span class="mode-pill">${badgeText}</span>
              <h3 class="mode-title">${renderInline(mode)}</h3>
            </div>
            <div class="mode-field">
              <div class="mode-label">${renderInline(block.headers[1] || 'Purpose')}</div>
              <p>${renderInline(purpose)}</p>
            </div>
            <div class="mode-field">
              <div class="mode-label">${renderInline(block.headers[2] || 'Persistence & Data')}</div>
              <p>${renderInline(persistence)}</p>
            </div>
          </div>`;
        })
        .join('');
      parts.push(`<div class="mode-grid">${cardsHtml}</div>`);
    } else {
      parts.push(renderGenericBlocks([block]));
    }
  }
  return parts.join('\n');
}

// Section 02: Core Capabilities -> 2-column Bento Capability Grid
const CAPABILITY_STYLES = [
  { match: /tabbed/i, icon: ICONS.tabs, accent: 'cobalt', full: true, tag: 'Workspace Chrome' },
  { match: /personal command/i, icon: ICONS.inbox, accent: 'indigo', full: false, tag: 'My Work' },
  { match: /executive/i, icon: ICONS.chart, accent: 'emerald', full: false, tag: 'Analytics' },
  { match: /jql/i, icon: ICONS.search, accent: 'cobalt', full: false, tag: 'JQL Explorer' },
  { match: /delivery/i, icon: ICONS.kanban, accent: 'amber', full: false, tag: 'Boards · Backlog · Timeline' },
  { match: /inspector/i, icon: ICONS.ticket, accent: 'indigo', full: true, tag: 'Issue Detail' },
  { match: /service management/i, icon: ICONS.headset, accent: 'rose', full: false, tag: 'Service Queues' },
  { match: /assets/i, icon: ICONS.network, accent: 'emerald', full: false, tag: 'Assets CMDB' },
  { match: /appearance/i, icon: ICONS.palette, accent: 'cobalt', full: true, tag: 'Personalization' },
];

function renderCapabilitiesSection(blocks) {
  const cards = [];
  let current = null;
  for (const block of blocks) {
    if (block.type === 'h3') {
      if (current) cards.push(current);
      current = { title: block.text, blocks: [] };
    } else if (current) {
      current.blocks.push(block);
    }
  }
  if (current) cards.push(current);

  return `
  <div class="cap-grid">
    ${cards
      .map((card) => {
        const style = CAPABILITY_STYLES.find((s) => s.match.test(card.title)) || {
          icon: ICONS.tabs,
          accent: 'cobalt',
          full: false,
          tag: 'Module',
        };
        const cleanTitle = stripInlineMarkdown(card.title).replace(/\s*\([^)]+\)\s*$/, '');
        return `
        <article class="cap-card cap-${style.accent}${style.full ? ' cap-full' : ''}">
          <div class="cap-head">
            <div class="cap-icon">${style.icon}</div>
            <div class="cap-title-wrap">
              <span class="cap-tag">${escapeHtml(style.tag)}</span>
              <h3 class="cap-title">${escapeHtml(cleanTitle)}</h3>
            </div>
          </div>
          <div class="cap-body">
            ${renderGenericBlocks(card.blocks)}
          </div>
        </article>`;
      })
      .join('')}
  </div>`;
}

// Section 04: Architecture & Security -> Diagram + 2x2 Security Grid + API Table
function renderArchitectureSection(blocks) {
  const out = [];
  let i = 0;

  while (i < blocks.length) {
    const block = blocks[i];
    if (block.type === 'h3' && /security/i.test(block.text) && blocks[i + 1]?.type === 'ul') {
      const securityIcons = [ICONS.shield, ICONS.key, ICONS.database, ICONS.lock];
      const items = blocks[i + 1].items;
      out.push(`<h3 class="sub-heading">${renderInline(block.text)}</h3>`);
      out.push(`
      <div class="security-grid">
        ${items
          .map((item, idx) => {
            const splitMatch = item.match(/^\*\*([^*]+)\*\*:\s*(.+)$/);
            const heading = splitMatch ? splitMatch[1] : 'Security Control';
            const body = splitMatch ? splitMatch[2] : item;
            return `
            <div class="sec-card">
              <div class="sec-icon">${securityIcons[idx % securityIcons.length]}</div>
              <div>
                <div class="sec-title">${escapeHtml(heading)}</div>
                <p class="sec-desc">${renderInline(body)}</p>
              </div>
            </div>`;
          })
          .join('')}
      </div>`);
      i += 2;
      continue;
    }

    if (block.type === 'h3' && /api coverage/i.test(block.text) && blocks[i + 1]?.type === 'table') {
      out.push(`<h3 class="sub-heading">${renderInline(block.text)}</h3>`);
      out.push(
        renderStyledTable(blocks[i + 1].headers, blocks[i + 1].rows, {
          colWidths: ['20%', '41%', '39%'],
          className: 'api-table',
        })
      );
      i += 2;
      continue;
    }

    out.push(renderGenericBlocks([block]));
    i += 1;
  }
  return out.join('\n');
}

// Section 05: Quick Start -> Highlighted prerequisites strip + clean code cards & callouts
function renderQuickStartSection(blocks) {
  const out = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];
    if (block.type === 'h3' && /prerequisites/i.test(block.text) && blocks[i + 1]?.type === 'ul') {
      out.push(`
      <div class="prereq-strip">
        <div class="prereq-label">${renderInline(block.text)}</div>
        <div class="prereq-items">
          ${blocks[i + 1].items
            .map((item) => `<div class="prereq-chip">${renderInline(item)}</div>`)
            .join('')}
        </div>
      </div>`);
      i += 2;
      continue;
    }
    out.push(renderGenericBlocks([block]));
    i += 1;
  }
  return out.join('\n');
}

// Section 06: Connecting to Live Jira Cloud -> Numbered Stepper + Expanded Info Card
function renderOnboardingSection(blocks) {
  return blocks
    .map((block) => {
      if (block.type === 'ol') {
        return `
        <div class="stepper">
          ${block.items
            .map(
              (item, idx) => `
              <div class="stepper-item">
                <div class="stepper-num">${idx + 1}</div>
                <div class="stepper-content">${renderInline(item)}</div>
              </div>`
            )
            .join('')}
        </div>`;
      }
      return renderGenericBlocks([block]);
    })
    .join('\n');
}

// Section 07: Keyboard Shortcuts -> 2-Column Tactile Keycap Reference Grid
function formatKeycapExpression(rawCell) {
  // Handle notes like `⌘,` *(macOS)*
  const noteMatch = rawCell.match(/^(`[^`]+`)\s*(\*\([^)]+\)\*)$/);
  if (noteMatch) {
    return `${formatKeySequence(noteMatch[1])} <span class="key-note">${renderInline(noteMatch[2])}</span>`;
  }

  // Handle slash alternatives e.g. `Ctrl+K` / `⌘K`
  if (rawCell.includes(' / ')) {
    return rawCell
      .split(' / ')
      .map((part) => formatKeySequence(part.trim()))
      .join('<span class="key-sep">/</span>');
  }

  return formatKeySequence(rawCell);
}

function formatKeySequence(rawSeq) {
  const clean = rawSeq.replace(/`/g, '').trim();
  if (/ then /i.test(clean)) {
    return clean
      .split(/\s+then\s+/i)
      .map((k) => `<kbd class="keycap">${escapeHtml(k.trim())}</kbd>`)
      .join('<span class="key-then">then</span>');
  }

  if (clean.includes('+')) {
    return clean
      .split('+')
      .map((k) => `<kbd class="keycap">${escapeHtml(k.trim())}</kbd>`)
      .join('<span class="key-plus">+</span>');
  }

  // Split macOS chords like ⌘⇧] or ⌘K into readable keycaps or compact chord
  if (clean.startsWith('⌘') && clean.length > 1) {
    const rest = clean.slice(1);
    if (rest.startsWith('⇧') && rest.length > 1) {
      return `<kbd class="keycap">⌘</kbd><kbd class="keycap">⇧</kbd><kbd class="keycap">${escapeHtml(rest.slice(1))}</kbd>`;
    }
    return `<kbd class="keycap">⌘</kbd><kbd class="keycap">${escapeHtml(rest)}</kbd>`;
  }

  return `<kbd class="keycap">${escapeHtml(clean)}</kbd>`;
}

function renderShortcutsSection(blocks) {
  return blocks
    .map((block) => {
      if (block.type === 'table') {
        return `
        <div class="shortcuts-grid">
          ${block.rows
            .map(([shortcut, action]) => {
              return `
              <div class="shortcut-row">
                <div class="shortcut-keys">${formatKeycapExpression(shortcut)}</div>
                <div class="shortcut-action">${renderInline(action)}</div>
              </div>`;
            })
            .join('')}
        </div>`;
      }
      return renderGenericBlocks([block]);
    })
    .join('\n');
}

// Section 08: Project Structure -> Compact Syntax-Highlighted Tree
function renderProjectStructureSection(blocks) {
  return blocks
    .map((block) => {
      if (block.type === 'code') {
        return renderCodeBlock(block.lang, block.content, { compactTree: true });
      }
      return renderGenericBlocks([block]);
    })
    .join('\n');
}

// Section 09: Development & Testing -> Scripts Table + Tech Stack Grid + Checks
function renderDevelopmentSection(blocks) {
  const out = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];
    if (block.type === 'h3' && /technology stack/i.test(block.text) && blocks[i + 1]?.type === 'table') {
      out.push(`<h3 class="sub-heading">${renderInline(block.text)}</h3>`);
      out.push(`
      <div class="stack-grid">
        ${blocks[i + 1].rows
          .map(
            ([layer, tech]) => `
            <div class="stack-card">
              <div class="stack-layer">${renderInline(layer)}</div>
              <div class="stack-tech">${renderInline(tech)}</div>
            </div>`
          )
          .join('')}
      </div>`);
      i += 2;
      continue;
    }

    if (block.type === 'h3' && /available scripts/i.test(block.text) && blocks[i + 1]?.type === 'table') {
      out.push(`<h3 class="sub-heading">${renderInline(block.text)}</h3>`);
      out.push(
        renderStyledTable(blocks[i + 1].headers, blocks[i + 1].rows, {
          colWidths: ['28%', '72%'],
          className: 'scripts-table',
        })
      );
      i += 2;
      continue;
    }

    out.push(renderGenericBlocks([block]));
    i += 1;
  }
  return out.join('\n');
}

function renderSectionBody(section) {
  const blocks = parseBlocks(section.lines);
  switch (section.id) {
    case 'overview':
      return renderOverviewSection(blocks);
    case 'core-capabilities':
      return renderCapabilitiesSection(blocks);
    case 'architecture-security':
      return renderArchitectureSection(blocks);
    case 'quick-start':
      return renderQuickStartSection(blocks);
    case 'live-jira-cloud':
      return renderOnboardingSection(blocks);
    case 'keyboard-shortcuts':
      return renderShortcutsSection(blocks);
    case 'project-structure':
      return renderProjectStructureSection(blocks);
    case 'development-testing':
      return renderDevelopmentSection(blocks);
    default:
      return renderGenericBlocks(blocks);
  }
}

// ---------------------------------------------------------------------------
// Document Assembly (Executive Cover + Content + Print/Screen CSS)
// ---------------------------------------------------------------------------

function scopeSvgIds(svg, prefix) {
  return svg
    .replace(/\bid="([^"]+)"/g, `id="${prefix}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}-$1)`);
}

function buildHtmlDocument({ readmeText, pkg, iconSvg }) {
  const { hero, sections } = parseReadmeSections(readmeText);
  const navIconSvg = scopeSvgIds(iconSvg, 'nav-logo');
  const coverIconSvg = scopeSvgIds(iconSvg, 'cover-logo');
  const version = pkg.version || '1.0.0';
  const generatedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const badgesHtml = hero.badges
    .map(
      (b) => `
      <span class="hero-badge">
        <span class="hero-badge-dot" style="background:${escapeHtml(b.color)}"></span>
        <span class="hero-badge-label">${escapeHtml(b.label)}</span>
        <span class="hero-badge-val">${escapeHtml(b.value)}</span>
      </span>`
    )
    .join('');

  const coverHighlights = [
    { metric: '4 Cloud APIs', label: 'REST v3 · Agile 1.0 · JSM · Assets v1' },
    { metric: 'Dual Modes', label: 'NovaCorp Demo & Live Atlassian Tenant' },
    { metric: 'Keyboard-First', label: 'Ctrl+K Palette, Multi-Tabs & Hotkeys' },
    { metric: 'OS Vault', label: 'DPAPI & macOS Keychain Encrypted Tokens' },
  ];

  const tocItemsHtml = sections
    .map(
      (sec) => `
      <a class="cover-toc-item" href="#${escapeHtml(sec.id)}">
        <span class="cover-toc-num">${String(sec.index).padStart(2, '0')}</span>
        <span class="cover-toc-title">${escapeHtml(sec.navLabel)}</span>
        <span class="cover-toc-arrow">&rarr;</span>
      </a>`
    )
    .join('');

  const sidebarNavHtml = sections
    .map(
      (sec) => `
      <a class="side-nav-link" href="#${escapeHtml(sec.id)}" data-section="${escapeHtml(sec.id)}">
        <span class="side-nav-num">${String(sec.index).padStart(2, '0')}</span>
        <span>${escapeHtml(sec.navLabel)}</span>
      </a>`
    )
    .join('');

  const pageBreakBeforeIds = new Set(['architecture-security', 'project-structure']);
  const sectionsHtml = sections
    .map((sec) => {
      const pageBreakClass = pageBreakBeforeIds.has(sec.id) ? ' page-break-before' : '';
      return `
      <section id="${escapeHtml(sec.id)}" class="doc-section${pageBreakClass}">
        <header class="section-header">
          <div class="section-num-badge">${String(sec.index).padStart(2, '0')}</div>
          <div>
            <div class="section-eyebrow">${escapeHtml(sec.eyebrow)}</div>
            <h2 class="section-title">${escapeHtml(sec.title)}</h2>
          </div>
        </header>
        <div class="section-body">
          ${renderSectionBody(sec)}
        </div>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(hero.title)} — Product &amp; Architecture Guide (v${escapeHtml(version)})</title>
  <style>
    :root,
    [data-theme="light"] {
      --bg-page: #EEF2F7;
      --bg-paper: #FFFFFF;
      --bg-surface: #F8FAFC;
      --bg-elevated: #F1F5F9;
      --bg-hover: #E2E8F0;
      --border-subtle: #E2E8F0;
      --border-strong: #CBD5E1;
      --text-primary: #0F172A;
      --text-secondary: #334155;
      --text-muted: #64748B;
      --accent: #2563EB;
      --accent-soft: #EFF6FF;
      --accent-border: #BFDBFE;
      --emerald: #059669;
      --emerald-soft: #ECFDF5;
      --emerald-border: #A7F3D0;
      --code-bg: #0F172A;
      --code-header: #1E293B;
      --code-border: #334155;
      --shadow-paper: 0 20px 60px rgba(15, 23, 42, 0.12), 0 2px 10px rgba(15, 23, 42, 0.05);
      --keycap-bg: linear-gradient(180deg, #FFFFFF 0%, #F1F5F9 100%);
      --keycap-border: #CBD5E1;
      --keycap-text: #0F172A;
    }

    [data-theme="dark"] {
      --bg-page: #0B0D12;
      --bg-paper: #10131A;
      --bg-surface: #151923;
      --bg-elevated: #1B2130;
      --bg-hover: #21283A;
      --border-subtle: rgba(255, 255, 255, 0.08);
      --border-strong: rgba(255, 255, 255, 0.16);
      --text-primary: #F1F5F9;
      --text-secondary: #CBD5E1;
      --text-muted: #94A3B8;
      --accent: #3B82F6;
      --accent-soft: rgba(59, 130, 246, 0.14);
      --accent-border: rgba(59, 130, 246, 0.35);
      --emerald: #34D399;
      --emerald-soft: rgba(16, 185, 129, 0.14);
      --emerald-border: rgba(16, 185, 129, 0.35);
      --code-bg: #0B0F19;
      --code-header: #161D2E;
      --code-border: rgba(255, 255, 255, 0.12);
      --shadow-paper: 0 24px 64px rgba(0, 0, 0, 0.55);
      --keycap-bg: linear-gradient(180deg, #1E293B 0%, #0F172A 100%);
      --keycap-border: #334155;
      --keycap-text: #F8FAFC;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    html {
      scroll-behavior: smooth;
    }

    body {
      margin: 0;
      padding: 0;
      background: var(--bg-page);
      color: var(--text-primary);
      font-family: 'Segoe UI Variable', 'Segoe UI', -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
      font-size: 9.75pt;
      line-height: 1.54;
      font-variant-numeric: tabular-nums;
    }

    a {
      color: inherit;
    }

    /* ---------------- Screen Shell ---------------- */
    .screen-toolbar {
      position: fixed;
      top: 16px;
      right: 20px;
      z-index: 50;
      display: flex;
      gap: 8px;
      padding: 6px;
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.86);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
    }

    .toolbar-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 0;
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      color: #F8FAFC;
      background: rgba(255, 255, 255, 0.08);
      transition: background 140ms ease, transform 120ms ease;
    }

    .toolbar-btn:hover {
      background: rgba(255, 255, 255, 0.18);
    }

    .toolbar-btn-primary {
      background: #2563EB;
    }

    .toolbar-btn-primary:hover {
      background: #1D4ED8;
    }

    .toolbar-btn svg {
      width: 14px;
      height: 14px;
    }

    .page-layout {
      display: flex;
      justify-content: center;
      gap: 28px;
      padding: 28px 24px 60px;
      max-width: 1320px;
      margin: 0 auto;
    }

    .side-nav {
      display: none;
    }

    @media screen and (min-width: 1220px) {
      .side-nav {
        display: block;
        width: 244px;
        flex-shrink: 0;
      }

      .side-nav-inner {
        position: sticky;
        top: 24px;
        background: var(--bg-paper);
        border: 1px solid var(--border-subtle);
        border-radius: 14px;
        padding: 16px 12px;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
      }
    }

    .side-nav-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 4px 8px 12px;
      margin-bottom: 8px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .side-nav-brand svg {
      width: 28px;
      height: 28px;
      flex-shrink: 0;
    }

    .side-nav-brand-title {
      font-size: 13px;
      font-weight: 700;
      color: var(--text-primary);
      line-height: 1.15;
    }

    .side-nav-brand-sub {
      font-size: 11px;
      color: var(--text-muted);
    }

    .side-nav-link {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 9px;
      border-radius: 8px;
      text-decoration: none;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--text-secondary);
      transition: background 120ms ease, color 120ms ease;
    }

    .side-nav-link:hover {
      background: var(--bg-elevated);
      color: var(--text-primary);
    }

    .side-nav-link.active {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }

    .side-nav-num {
      font-family: 'Consolas', 'Cascadia Mono', ui-monospace, monospace;
      font-size: 10.5px;
      font-weight: 700;
      opacity: 0.7;
    }

    .document-sheet {
      width: 100%;
      max-width: 920px;
      background: var(--bg-paper);
      border-radius: 18px;
      border: 1px solid var(--border-subtle);
      box-shadow: var(--shadow-paper);
      overflow: hidden;
    }

    /* ---------------- Executive Cover Page ---------------- */
    .cover-page {
      position: relative;
      background: radial-gradient(circle at 86% 14%, rgba(59, 130, 246, 0.24), transparent 44%),
                  radial-gradient(circle at 14% 88%, rgba(16, 185, 129, 0.16), transparent 42%),
                  linear-gradient(155deg, #0B0D12 0%, #0F172A 54%, #172554 100%);
      color: #F8FAFC;
      padding: 44px 48px 36px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 26px;
    }

    .cover-grid-bg {
      position: absolute;
      inset: 0;
      opacity: 0.11;
      pointer-events: none;
      background-image:
        linear-gradient(to right, rgba(148, 163, 184, 0.35) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(148, 163, 184, 0.35) 1px, transparent 1px);
      background-size: 36px 36px;
    }

    .cover-inner {
      position: relative;
      z-index: 2;
    }

    .cover-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 18px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.18);
    }

    .cover-brand-lockup {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .cover-logo svg {
      width: 48px;
      height: 48px;
      display: block;
      filter: drop-shadow(0 8px 18px rgba(37, 99, 235, 0.35));
    }

    .cover-kicker {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #93C5FD;
    }

    .cover-subbrand {
      font-size: 12.5px;
      color: #CBD5E1;
      font-weight: 500;
      margin-top: 2px;
    }

    .cover-meta-pills {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

    .cover-meta-pill {
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
      padding: 5px 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.15);
      color: #E2E8F0;
    }

    .cover-hero {
      padding: 24px 0 8px;
    }

    .cover-eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.15em;
      color: #34D399;
      text-transform: uppercase;
      margin-bottom: 10px;
    }

    .cover-eyebrow::before {
      content: "";
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: #34D399;
      box-shadow: 0 0 10px #34D399;
    }

    .cover-title {
      margin: 0;
      font-size: 42px;
      font-weight: 800;
      letter-spacing: -0.03em;
      line-height: 1.06;
      color: #FFFFFF;
    }

    .cover-tagline {
      margin: 12px 0 20px;
      font-size: 15px;
      line-height: 1.5;
      color: #CBD5E1;
      max-width: 660px;
      font-weight: 400;
    }

    .hero-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .hero-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3.5px 8.5px;
      border-radius: 7px;
      background: rgba(15, 23, 42, 0.68);
      border: 1px solid rgba(148, 163, 184, 0.22);
      font-size: 10.2px;
      white-space: nowrap;
    }

    .hero-badge-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      flex-shrink: 0;
    }

    .hero-badge-label {
      color: #94A3B8;
      font-weight: 500;
    }

    .hero-badge-val {
      color: #F8FAFC;
      font-weight: 700;
    }

    .cover-kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-top: 22px;
    }

    .cover-kpi-card {
      background: rgba(255, 255, 255, 0.055);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      padding: 12px 13px;
    }

    .cover-kpi-metric {
      font-size: 13.5px;
      font-weight: 700;
      color: #93C5FD;
      margin-bottom: 3px;
    }

    .cover-kpi-label {
      font-size: 10.5px;
      line-height: 1.35;
      color: #CBD5E1;
    }

    .cover-toc-box {
      background: rgba(11, 13, 18, 0.56);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 14px;
      padding: 18px 20px;
    }

    .cover-toc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
      padding-bottom: 8px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.15);
    }

    .cover-toc-heading {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #93C5FD;
    }

    .cover-toc-sub {
      font-size: 10.5px;
      color: #94A3B8;
    }

    .cover-toc-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px 18px;
    }

    .cover-toc-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 8px;
      border-radius: 7px;
      text-decoration: none;
      border: 1px solid transparent;
      transition: background 120ms ease, border-color 120ms ease;
    }

    .cover-toc-item:hover {
      background: rgba(59, 130, 246, 0.14);
      border-color: rgba(96, 165, 250, 0.35);
    }

    .cover-toc-num {
      font-family: 'Consolas', 'Cascadia Mono', ui-monospace, monospace;
      font-size: 10.5px;
      font-weight: 700;
      color: #60A5FA;
      background: rgba(59, 130, 246, 0.16);
      padding: 2px 6px;
      border-radius: 5px;
      min-width: 24px;
      text-align: center;
    }

    .cover-toc-title {
      font-size: 12px;
      font-weight: 600;
      color: #F1F5F9;
      flex: 1;
    }

    .cover-toc-arrow {
      font-size: 11px;
      color: #64748B;
    }

    .cover-footer {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 14px;
      border-top: 1px solid rgba(148, 163, 184, 0.18);
      font-size: 10.5px;
      color: #94A3B8;
    }

    .cover-footer a {
      color: #93C5FD;
      text-decoration: none;
      font-weight: 600;
    }

    /* ---------------- Main Editorial Body ---------------- */
    .doc-content {
      padding: 36px 46px 48px;
    }

    .doc-section {
      margin-bottom: 30px;
    }

    .doc-section:last-child {
      margin-bottom: 0;
    }

    .section-header {
      display: flex;
      align-items: center;
      gap: 13px;
      padding-bottom: 10px;
      margin-bottom: 14px;
      border-bottom: 2px solid var(--border-subtle);
      break-after: avoid;
      page-break-after: avoid;
    }

    .section-num-badge {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border-radius: 9px;
      background: linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%);
      color: #FFFFFF;
      font-family: 'Consolas', 'Cascadia Mono', ui-monospace, monospace;
      font-size: 12px;
      font-weight: 700;
      flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(37, 99, 235, 0.22);
    }

    .section-eyebrow {
      font-size: 7.8pt;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--accent);
      line-height: 1.1;
    }

    .section-title {
      margin: 2px 0 0;
      font-size: 15.5pt;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: var(--text-primary);
      line-height: 1.2;
    }

    .sub-heading {
      margin: 16px 0 8px;
      font-size: 11pt;
      font-weight: 700;
      color: var(--text-primary);
      display: flex;
      align-items: center;
      gap: 8px;
      break-after: avoid;
      page-break-after: avoid;
    }

    .sub-heading::before {
      content: "";
      width: 4px;
      height: 14px;
      border-radius: 2px;
      background: var(--accent);
      flex-shrink: 0;
    }

    .body-p {
      margin: 0 0 10px;
      color: var(--text-secondary);
    }

    .doc-link {
      color: var(--accent);
      text-decoration: underline;
      text-decoration-thickness: 1px;
      text-underline-offset: 2px;
      font-weight: 600;
    }

    .inline-code {
      font-family: 'Consolas', 'Cascadia Mono', 'SFMono-Regular', ui-monospace, monospace;
      font-variant-ligatures: none;
      font-feature-settings: "liga" 0, "calt" 0;
      font-size: 0.87em;
      background: var(--bg-elevated);
      color: var(--text-primary);
      border: 1px solid var(--border-subtle);
      padding: 1px 5px;
      border-radius: 5px;
      overflow-wrap: anywhere;
      word-break: break-word;
    }

    .styled-list {
      margin: 6px 0 12px;
      padding-left: 18px;
      color: var(--text-secondary);
    }

    .styled-list li {
      margin-bottom: 5px;
    }

    .styled-list li::marker {
      color: var(--accent);
    }

    .styled-ol {
      margin: 6px 0 12px;
      padding-left: 20px;
      color: var(--text-secondary);
    }

    .styled-ol li {
      margin-bottom: 6px;
    }

    /* ---------------- Overview Mode Cards ---------------- */
    .mode-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 10px;
    }

    .mode-card {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 14px 16px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .mode-demo {
      border-top: 3px solid #10B981;
    }

    .mode-live {
      border-top: 3px solid #2563EB;
    }

    .mode-card-top {
      margin-bottom: 10px;
    }

    .mode-pill {
      display: inline-block;
      font-size: 7.2pt;
      font-weight: 700;
      letter-spacing: 0.09em;
      padding: 2px 7px;
      border-radius: 999px;
      margin-bottom: 5px;
    }

    .mode-demo .mode-pill {
      background: var(--emerald-soft);
      color: var(--emerald);
      border: 1px solid var(--emerald-border);
    }

    .mode-live .mode-pill {
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid var(--accent-border);
    }

    .mode-title {
      margin: 0;
      font-size: 11.2pt;
      font-weight: 700;
      color: var(--text-primary);
    }

    .mode-field {
      margin-top: 8px;
    }

    .mode-label {
      font-size: 7.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      margin-bottom: 2px;
    }

    .mode-field p {
      margin: 0;
      font-size: 9pt;
      color: var(--text-secondary);
      line-height: 1.45;
    }

    /* ---------------- Core Capabilities Bento Grid ---------------- */
    .cap-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 9px;
    }

    .cap-card {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 11px;
      padding: 10px 13px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .cap-full {
      grid-column: 1 / -1;
    }

    .cap-head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 8px;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .cap-icon {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .cap-icon svg {
      width: 16px;
      height: 16px;
    }

    .cap-cobalt .cap-icon { background: rgba(37, 99, 235, 0.12); color: #2563EB; }
    .cap-indigo .cap-icon { background: rgba(99, 102, 241, 0.12); color: #6366F1; }
    .cap-emerald .cap-icon { background: rgba(16, 185, 129, 0.12); color: #059669; }
    .cap-amber .cap-icon { background: rgba(245, 158, 11, 0.14); color: #D97706; }
    .cap-rose .cap-icon { background: rgba(244, 63, 94, 0.12); color: #E11D48; }

    .cap-tag {
      display: inline-block;
      font-size: 7pt;
      font-weight: 700;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--text-muted);
    }

    .cap-title {
      margin: 0;
      font-size: 10pt;
      font-weight: 700;
      color: var(--text-primary);
      line-height: 1.2;
    }

    .cap-body .styled-list {
      margin: 0;
      padding-left: 16px;
      font-size: 8.85pt;
      line-height: 1.44;
    }

    .cap-body .styled-list li {
      margin-bottom: 4px;
    }

    .cap-body .styled-list li:last-child {
      margin-bottom: 0;
    }

    /* ---------------- Tables ---------------- */
    .table-wrap {
      border: 1px solid var(--border-subtle);
      border-radius: 11px;
      overflow: hidden;
      margin: 8px 0 14px;
      background: var(--bg-paper);
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 8.75pt;
      line-height: 1.44;
    }

    .data-table thead {
      display: table-header-group;
    }

    .data-table th {
      text-align: left;
      padding: 7px 10px;
      background: var(--accent-soft);
      color: var(--text-primary);
      font-weight: 700;
      font-size: 7.8pt;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      border-bottom: 1.5px solid var(--accent-border);
    }

    .data-table td {
      padding: 6px 10px;
      border-bottom: 1px solid var(--border-subtle);
      color: var(--text-secondary);
      vertical-align: top;
      overflow-wrap: anywhere;
      word-break: break-word;
    }

    .data-table tbody tr:last-child td {
      border-bottom: none;
    }

    .data-table tbody tr:nth-child(even) {
      background: var(--bg-surface);
    }

    .data-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .td-lead {
      font-weight: 600;
      color: var(--text-primary);
    }

    /* ---------------- Architecture Diagram & Security ---------------- */
    .diagram-card {
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 12px 14px;
      background: var(--bg-surface);
      margin-bottom: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .diagram-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
      gap: 10px;
    }

    .diagram-title {
      font-size: 9.2pt;
      font-weight: 700;
      color: var(--text-primary);
    }

    .diagram-badge {
      font-size: 7.4pt;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid var(--accent-border);
    }

    .arch-svg {
      display: block;
      width: 100%;
      height: auto;
    }

    .security-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 14px;
    }

    .sec-card {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 10px;
      padding: 11px 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .sec-icon {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      background: var(--accent-soft);
      color: var(--accent);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .sec-icon svg {
      width: 15px;
      height: 15px;
    }

    .sec-title {
      font-size: 9.2pt;
      font-weight: 700;
      color: var(--text-primary);
      margin-bottom: 2px;
    }

    .sec-desc {
      margin: 0;
      font-size: 8.45pt;
      line-height: 1.42;
      color: var(--text-secondary);
    }

    /* ---------------- Code Blocks & Project Tree ---------------- */
    .code-block {
      border-radius: 11px;
      overflow: hidden;
      border: 1px solid var(--code-border);
      background: var(--code-bg);
      margin: 8px 0 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .code-header {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 12px;
      background: var(--code-header);
      border-bottom: 1px solid var(--code-border);
    }

    .code-dots {
      display: flex;
      gap: 5px;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
    }

    .dot-red { background: #FB7185; }
    .dot-amber { background: #FBBF24; }
    .dot-green { background: #34D399; }

    .code-lang {
      font-family: 'Consolas', 'Cascadia Mono', ui-monospace, monospace;
      font-size: 7.4pt;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #94A3B8;
      margin-right: auto;
    }

    .copy-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #E2E8F0;
      border-radius: 6px;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }

    .copy-btn:hover {
      background: rgba(255, 255, 255, 0.15);
    }

    .copy-btn svg {
      width: 12px;
      height: 12px;
    }

    .code-pre {
      margin: 0;
      padding: 11px 14px;
      font-family: 'Consolas', 'Cascadia Mono', 'SFMono-Regular', ui-monospace, monospace;
      font-variant-ligatures: none;
      font-feature-settings: "liga" 0, "calt" 0;
      font-size: 8.35pt;
      line-height: 1.48;
      color: #E2E8F0;
      overflow-x: auto;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    .tree-pre {
      font-size: 7.5pt;
      line-height: 1.38;
      padding: 11px 13px;
      white-space: pre;
    }

    .tok-comment { color: #94A3B8; font-style: italic; }
    .tok-cmd { color: #60A5FA; font-weight: 700; }
    .tok-sub { color: #93C5FD; }
    .tok-str { color: #34D399; }
    .tok-tree { color: #475569; }
    .tok-dir { color: #7DD3FC; font-weight: 700; }
    .tok-file { color: #F1F5F9; }

    /* ---------------- Prerequisites & Callouts ---------------- */
    .prereq-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding: 10px 14px;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      margin-bottom: 10px;
      break-inside: avoid;
    }

    .prereq-label {
      font-size: 8.8pt;
      font-weight: 700;
      color: var(--text-primary);
    }

    .prereq-items {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .prereq-chip {
      font-size: 8.4pt;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--accent-soft);
      border: 1px solid var(--accent-border);
      color: var(--text-primary);
    }

    .callout {
      display: flex;
      gap: 11px;
      padding: 11px 14px;
      border-radius: 10px;
      margin: 10px 0;
      border: 1px solid;
      border-left-width: 4px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .callout-tip {
      background: var(--emerald-soft);
      border-color: var(--emerald-border);
      border-left-color: #10B981;
    }

    .callout-note {
      background: var(--accent-soft);
      border-color: var(--accent-border);
      border-left-color: #3B82F6;
    }

    .callout-icon {
      width: 22px;
      height: 22px;
      flex-shrink: 0;
      margin-top: 1px;
    }

    .callout-tip .callout-icon { color: #059669; }
    .callout-note .callout-icon { color: #2563EB; }
    .callout-icon svg { width: 18px; height: 18px; }

    .callout-label {
      font-size: 8pt;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-bottom: 3px;
    }

    .callout-tip .callout-label { color: #059669; }
    .callout-note .callout-label { color: #2563EB; }

    .callout-body p {
      margin: 0 0 5px;
      font-size: 8.75pt;
      color: var(--text-secondary);
    }

    .callout-body p:last-child,
    .callout-body .styled-list {
      margin-bottom: 0;
    }

    .callout-body .styled-list {
      font-size: 8.75pt;
    }

    /* ---------------- Onboarding Stepper ---------------- */
    .stepper {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 9px;
      margin: 10px 0 12px;
    }

    .stepper-item {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 10px 13px;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .stepper-num {
      width: 24px;
      height: 24px;
      border-radius: 999px;
      background: #2563EB;
      color: #FFFFFF;
      font-size: 8.8pt;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }

    .stepper-content {
      font-size: 9pt;
      color: var(--text-secondary);
      line-height: 1.48;
    }

    /* ---------------- Keyboard Shortcuts Keycap Grid ---------------- */
    .shortcuts-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px 14px;
      margin-top: 8px;
    }

    .shortcut-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6.5px 10px;
      border-radius: 8px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .shortcut-keys {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 3px;
      flex-shrink: 0;
    }

    .keycap {
      display: inline-block;
      font-family: 'Consolas', 'Cascadia Mono', ui-monospace, monospace;
      font-variant-ligatures: none;
      font-feature-settings: "liga" 0, "calt" 0;
      font-size: 7.7pt;
      font-weight: 700;
      color: var(--keycap-text);
      background: var(--keycap-bg);
      border: 1px solid var(--keycap-border);
      border-bottom-width: 2px;
      border-radius: 5px;
      padding: 1.5px 5.5px;
      line-height: 1.25;
      box-shadow: 0 1px 0 rgba(15, 23, 42, 0.08);
    }

    .key-plus,
    .key-sep,
    .key-then,
    .key-note {
      font-size: 7.6pt;
      color: var(--text-muted);
      font-weight: 600;
      margin: 0 1px;
    }

    .shortcut-action {
      font-size: 8.4pt;
      color: var(--text-secondary);
      text-align: right;
    }

    /* ---------------- Tech Stack Grid ---------------- */
    .stack-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 9px;
      margin: 8px 0 14px;
    }

    .stack-card {
      padding: 10px 13px;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      break-inside: avoid;
    }

    .stack-layer {
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--accent);
      margin-bottom: 3px;
    }

    .stack-tech {
      font-size: 8.75pt;
      color: var(--text-primary);
      font-weight: 500;
    }

    /* ---------------- Print Rules ---------------- */
    @page {
      size: letter;
      margin: 0.65in 0.56in 0.65in 0.56in;
      @top-left {
        content: "JIRA DESKTOP  ·  PRODUCT & ARCHITECTURE GUIDE";
        font-family: 'Segoe UI Variable', 'Segoe UI', sans-serif;
        font-size: 7.2pt;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: #64748B;
        border-bottom: 0.5pt solid #E2E8F0;
        padding-bottom: 5pt;
        margin-bottom: 10pt;
        vertical-align: bottom;
      }
      @top-right {
        content: "v${escapeHtml(version)}";
        font-family: 'Segoe UI Variable', 'Segoe UI', sans-serif;
        font-size: 7.2pt;
        font-weight: 600;
        color: #94A3B8;
        border-bottom: 0.5pt solid #E2E8F0;
        padding-bottom: 5pt;
        margin-bottom: 10pt;
        vertical-align: bottom;
      }
      @bottom-left {
        content: "Jira Software  ·  Jira Service Management  ·  JSM Assets CMDB";
        font-family: 'Segoe UI Variable', 'Segoe UI', sans-serif;
        font-size: 7.2pt;
        color: #94A3B8;
        border-top: 0.5pt solid #E2E8F0;
        padding-top: 5pt;
        margin-top: 10pt;
        vertical-align: top;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: 'Segoe UI Variable', 'Segoe UI', sans-serif;
        font-size: 7.2pt;
        font-weight: 700;
        color: #475569;
        border-top: 0.5pt solid #E2E8F0;
        padding-top: 5pt;
        margin-top: 10pt;
        vertical-align: top;
      }
    }

    @page :first {
      margin: 0;
      @top-left { content: none; border: none; }
      @top-right { content: none; border: none; }
      @bottom-left { content: none; border: none; }
      @bottom-right { content: none; border: none; }
    }

    @media print {
      :root,
      [data-theme="dark"] {
        --bg-page: #FFFFFF;
        --bg-paper: #FFFFFF;
        --bg-surface: #F8FAFC;
        --bg-elevated: #F1F5F9;
        --bg-hover: #E2E8F0;
        --border-subtle: #E2E8F0;
        --border-strong: #CBD5E1;
        --text-primary: #0F172A;
        --text-secondary: #334155;
        --text-muted: #64748B;
        --accent: #2563EB;
        --accent-soft: #EFF6FF;
        --accent-border: #BFDBFE;
        --emerald: #059669;
        --emerald-soft: #ECFDF5;
        --emerald-border: #A7F3D0;
        --keycap-bg: linear-gradient(180deg, #FFFFFF 0%, #F1F5F9 100%);
        --keycap-border: #CBD5E1;
        --keycap-text: #0F172A;
      }

      .screen-only {
        display: none !important;
      }

      body {
        background: #FFFFFF;
        font-size: 9pt;
        line-height: 1.46;
      }

      .page-layout {
        display: block;
        padding: 0;
        margin: 0;
        max-width: none;
      }

      .document-sheet {
        max-width: none;
        border: none;
        border-radius: 0;
        box-shadow: none;
        overflow: visible;
      }

      .cover-page {
        width: 8.5in;
        height: 11in;
        padding: 0.6in 0.62in 0.54in;
        border-radius: 0;
        break-after: page;
        page-break-after: always;
        overflow: hidden;
      }

      .doc-content {
        padding: 0;
      }

      .doc-section {
        margin-bottom: 16px;
      }

      .section-header {
        margin-bottom: 10px;
        padding-bottom: 8px;
      }

      .page-break-before {
        break-before: page;
        page-break-before: always;
      }

      .code-pre {
        white-space: pre-wrap;
        word-break: break-word;
      }

      .tree-pre {
        white-space: pre;
        font-size: 7.45pt;
        line-height: 1.38;
      }
    }
  </style>
</head>
<body>
  <div class="screen-toolbar screen-only" role="toolbar" aria-label="Document Controls">
    <button type="button" class="toolbar-btn" id="themeToggleBtn" title="Switch Porcelain Light / Obsidian Dark">
      ${ICONS.moon}
      <span id="themeToggleLabel">Dark Mode</span>
    </button>
    <button type="button" class="toolbar-btn toolbar-btn-primary" id="printBtn" title="Print or Save as PDF">
      ${ICONS.printer}
      <span>Print / Save PDF</span>
    </button>
  </div>

  <div class="page-layout">
    <aside class="side-nav screen-only" aria-label="Document Navigation">
      <div class="side-nav-inner">
        <div class="side-nav-brand">
          ${navIconSvg}
          <div>
            <div class="side-nav-brand-title">${escapeHtml(hero.title)}</div>
            <div class="side-nav-brand-sub">Guide · v${escapeHtml(version)}</div>
          </div>
        </div>
        <nav>
          ${sidebarNavHtml}
        </nav>
      </div>
    </aside>

    <main class="document-sheet">
      <!-- Page 1: Full-Bleed Executive Cover -->
      <section class="cover-page" aria-label="Cover Page">
        <div class="cover-grid-bg" aria-hidden="true"></div>

        <div class="cover-inner">
          <div class="cover-top-bar">
            <div class="cover-brand-lockup">
              <div class="cover-logo">${coverIconSvg}</div>
              <div>
                <div class="cover-kicker">Product &amp; Architecture Guide</div>
                <div class="cover-subbrand">Enterprise Atlassian Workstation · v${escapeHtml(version)}</div>
              </div>
            </div>
            <div class="cover-meta-pills">
              <span class="cover-meta-pill">Windows 10 / 11</span>
              <span class="cover-meta-pill">macOS 12+ (arm64 · x64)</span>
            </div>
          </div>

          <div class="cover-hero">
            <div class="cover-eyebrow">Desktop Engineering Documentation</div>
            <h1 class="cover-title">${escapeHtml(hero.title)}</h1>
            <p class="cover-tagline">${escapeHtml(hero.tagline)}</p>
            <div class="hero-badges">${badgesHtml}</div>

            <div class="cover-kpi-grid">
              ${coverHighlights
                .map(
                  (h) => `
                  <div class="cover-kpi-card">
                    <div class="cover-kpi-metric">${escapeHtml(h.metric)}</div>
                    <div class="cover-kpi-label">${escapeHtml(h.label)}</div>
                  </div>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="cover-inner">
          <div class="cover-toc-box">
            <div class="cover-toc-header">
              <span class="cover-toc-heading">Contents</span>
              <span class="cover-toc-sub">9 Chapters · Click any section to jump</span>
            </div>
            <div class="cover-toc-grid">
              ${tocItemsHtml}
            </div>
          </div>

          <div class="cover-footer">
            <span>Repository: <a href="https://github.com/InvalidSatan/Jira_Desktop" target="_blank" rel="noopener noreferrer">github.com/InvalidSatan/Jira_Desktop</a></span>
            <span>Generated ${escapeHtml(generatedDate)} · v${escapeHtml(version)}</span>
          </div>
        </div>
      </section>

      <!-- Document Body -->
      <div class="doc-content">
        ${sectionsHtml}
      </div>
    </main>
  </div>

  <script>
    (function () {
      const root = document.documentElement;
      const themeBtn = document.getElementById('themeToggleBtn');
      const themeLabel = document.getElementById('themeToggleLabel');
      const printBtn = document.getElementById('printBtn');

      if (themeBtn) {
        themeBtn.addEventListener('click', function () {
          const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
          root.setAttribute('data-theme', next);
          if (themeLabel) {
            themeLabel.textContent = next === 'dark' ? 'Light Mode' : 'Dark Mode';
          }
        });
      }

      if (printBtn) {
        printBtn.addEventListener('click', function () {
          window.print();
        });
      }

      document.querySelectorAll('.copy-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const block = btn.closest('.code-block');
          const codeEl = block ? block.querySelector('pre code') : null;
          if (!codeEl) return;
          const text = codeEl.textContent || '';
          const span = btn.querySelector('span');
          const finish = function () {
            if (!span) return;
            const prev = span.textContent;
            span.textContent = 'Copied!';
            setTimeout(function () { span.textContent = prev; }, 1400);
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(finish).catch(function () {});
          } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); finish(); } catch (_) {}
            document.body.removeChild(ta);
          }
        });
      });

      const navLinks = Array.from(document.querySelectorAll('.side-nav-link'));
      const sections = navLinks
        .map(function (link) {
          return { link: link, el: document.getElementById(link.getAttribute('data-section') || '') };
        })
        .filter(function (entry) { return Boolean(entry.el); });

      if ('IntersectionObserver' in window && sections.length) {
        const observer = new IntersectionObserver(
          function (entries) {
            entries.forEach(function (entry) {
              if (!entry.isIntersecting) return;
              navLinks.forEach(function (l) { l.classList.remove('active'); });
              const active = sections.find(function (s) { return s.el === entry.target; });
              if (active) active.link.classList.add('active');
            });
          },
          { rootMargin: '-20% 0px -65% 0px' }
        );
        sections.forEach(function (s) { observer.observe(s.el); });
      }
    })();
  </script>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Headless Browser PDF Exporter
// ---------------------------------------------------------------------------

function findChromiumBrowser() {
  const candidates = [
    process.env.PDF_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'google-chrome',
    'chromium',
    'chromium-browser',
    'microsoft-edge',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      try {
        const cmd = process.platform === 'win32' ? 'where' : 'which';
        const resolved = execFileSync(cmd, [candidate], { stdio: 'pipe', encoding: 'utf8' })
          .split(/\r?\n/)[0]
          .trim();
        if (resolved) return resolved;
      } catch {
        // Ignore missing candidate
      }
    }
  }
  return null;
}

function renderPdfWithBrowser(htmlPath, pdfPath) {
  const browserPath = findChromiumBrowser();
  if (!browserPath) {
    throw new Error(
      'No Chrome or Edge browser binary found. Set PDF_BROWSER_PATH to a Chromium executable.'
    );
  }

  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'jira-desktop-pdf-'));
  try {
    const fileUrl = pathToFileURL(htmlPath).href;
    const args = [
      '--headless',
      '--disable-gpu',
      '--no-sandbox',
      '--no-pdf-header-footer',
      '--run-all-compositor-stages-before-draw',
      `--user-data-dir=${tmpProfile}`,
      `--print-to-pdf=${pdfPath}`,
      fileUrl,
    ];
    execFileSync(browserPath, args, { stdio: 'pipe', timeout: 60000 });
  } finally {
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }

  if (!fs.existsSync(pdfPath) || fs.statSync(pdfPath).size < 10240) {
    throw new Error(`PDF output missing or unexpectedly small at ${pdfPath}`);
  }
  return browserPath;
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------

function main() {
  const readmeText = fs.readFileSync(README_PATH, 'utf8');
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  const iconSvg = fs.readFileSync(ICON_PATH, 'utf8').trim();

  fs.mkdirSync(DOCS_DIR, { recursive: true });
  const html = buildHtmlDocument({ readmeText, pkg, iconSvg });
  fs.writeFileSync(HTML_OUT, html, 'utf8');

  const browserUsed = renderPdfWithBrowser(HTML_OUT, PDF_OUT);

  const htmlKb = (fs.statSync(HTML_OUT).size / 1024).toFixed(1);
  const pdfKb = (fs.statSync(PDF_OUT).size / 1024).toFixed(1);

  console.log(`Generated ${path.relative(ROOT_DIR, HTML_OUT)} (${htmlKb} KB)`);
  console.log(`Generated ${path.relative(ROOT_DIR, PDF_OUT)} (${pdfKb} KB) via ${browserUsed}`);
}

main();
