import { describe, expect, it } from 'vitest';
import {
  adfToPlainText,
  appendMarkdownToAdf,
  detectLossyAdfNodes,
  extractMentionsFromAdf,
  mergePreservedMediaIntoAdf,
  textToAdf,
} from './adf';
import {
  DEFAULT_CANNED_RESPONSES,
  expandCannedResponseTemplate,
  resolveCannedResponses,
} from './cannedResponses';
import type { AdfDocument, AppPreferences } from './types';

describe('rich ADF textToAdf and adfToPlainText round-trip', () => {
  it('handles inline marks, links, bare URLs, rules, and multi-line blockquotes', () => {
    const md = [
      'Check **bold**, *italic*, ~~old~~, `code`, [Docs](https://docs.example.com) and https://status.example.com.',
      '',
      '> First quote line',
      '> Second quote line',
      '',
      '---',
    ].join('\n');

    const doc = textToAdf(md);
    const para = doc.content[0];
    expect(para.type).toBe('paragraph');
    expect(para.content?.some((n) => n.marks?.some((m) => m.type === 'strong'))).toBe(true);
    expect(para.content?.some((n) => n.marks?.some((m) => m.type === 'em'))).toBe(true);
    expect(para.content?.some((n) => n.marks?.some((m) => m.type === 'strike'))).toBe(true);
    expect(para.content?.some((n) => n.marks?.some((m) => m.type === 'code'))).toBe(true);
    expect(
      para.content?.some((n) =>
        n.marks?.some((m) => m.type === 'link' && m.attrs?.href === 'https://docs.example.com')
      )
    ).toBe(true);
    expect(
      para.content?.some((n) =>
        n.marks?.some((m) => m.type === 'link' && m.attrs?.href === 'https://status.example.com')
      )
    ).toBe(true);

    const blockquote = doc.content.find((n) => n.type === 'blockquote');
    expect(blockquote?.content).toHaveLength(2);
    expect(doc.content.some((n) => n.type === 'rule')).toBe(true);

    const plain = adfToPlainText(doc);
    expect(plain).toContain('**bold**');
    expect(plain).toContain('*italic*');
    expect(plain).toContain('~~old~~');
    expect(plain).toContain('[Docs](https://docs.example.com)');
    expect(plain).toContain('> First quote line\n> Second quote line');
    expect(plain).toContain('---');
  });

  it('builds valid Jira Cloud taskList/taskItem and Markdown pipe tables', () => {
    const md = [
      '- [x] Verify DB backup',
      '- [ ] Restart worker node',
      '',
      '| Service | Status |',
      '| --- | --- |',
      '| Auth API | Healthy |',
      '| Billing | Degraded |',
    ].join('\n');

    const doc = textToAdf(md);
    const taskList = doc.content.find((n) => n.type === 'taskList');
    expect(taskList?.attrs?.localId).toBeTruthy();
    expect(taskList?.content).toHaveLength(2);
    expect(taskList?.content?.[0]?.attrs?.localId).toBeTruthy();
    expect(taskList?.content?.[0]?.attrs?.state).toBe('DONE');
    expect(taskList?.content?.[1]?.attrs?.state).toBe('TODO');

    const table = doc.content.find((n) => n.type === 'table');
    expect(table?.content).toHaveLength(3);
    expect(table?.content?.[0]?.content?.[0]?.type).toBe('tableHeader');
    expect(table?.content?.[1]?.content?.[0]?.type).toBe('tableCell');
    expect(table?.content?.[1]?.content?.[0]?.content?.[0]?.type).toBe('paragraph');

    const plain = adfToPlainText(doc);
    expect(plain).toContain('- [x] Verify DB backup');
    expect(plain).toContain('- [ ] Restart worker node');
    expect(plain).toContain('| Service | Status |');
    expect(plain).toContain('| --- | --- |');
    expect(plain).toContain('| Auth API | Healthy |');
  });

  it('turns @DisplayName into ADF mention nodes without matching email addresses', () => {
    const doc = textToAdf('Paging @Alice Chen (email alice@acme.com) for triage', {
      mentionUsers: [
        { accountId: 'acc-alice', displayName: 'Alice Chen' },
        { accountId: 'acc-acme', displayName: 'acme.com' },
      ],
    });

    const inline = doc.content[0]?.content ?? [];
    const mentions = inline.filter((n) => n.type === 'mention');
    expect(mentions).toHaveLength(1);
    expect(mentions[0]?.attrs).toEqual({
      id: 'acc-alice',
      text: '@Alice Chen',
      accessLevel: '',
    });
    expect(adfToPlainText(doc)).toContain('@Alice Chen');
    expect(adfToPlainText(doc)).toContain('alice@acme.com');
  });

  it('serializes panel, expand, decisionList, status, date, and nested lists in adfToPlainText', () => {
    const doc: AdfDocument = {
      version: 1,
      type: 'doc',
      content: [
        {
          type: 'panel',
          attrs: { panelType: 'warning' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Maintenance window' }] }],
        },
        {
          type: 'expand',
          attrs: { title: 'Stack trace' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'NullPointerException' }] }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'status', attrs: { text: 'Blocked', color: 'red' } },
            { type: 'text', text: ' since ' },
            { type: 'date', attrs: { timestamp: '1767225600000' } },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Parent item' }] },
                {
                  type: 'bulletList',
                  content: [
                    {
                      type: 'listItem',
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nested item' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const plain = adfToPlainText(doc);
    expect(plain).toContain('> [WARNING] Maintenance window');
    expect(plain).toContain('[Section: Stack trace]\nNullPointerException');
    expect(plain).toContain('[BLOCKED] since 2026-01-01');
    expect(plain).toContain('- Parent item\n  - Nested item');
  });
});

describe('ADF lossy detection & safe round-trip helpers', () => {
  it('returns empty list for simple Markdown-compatible ADF and flags rich Jira nodes', () => {
    const simple = textToAdf('# Title\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(detectLossyAdfNodes(simple)).toEqual([]);

    const rich: AdfDocument = {
      version: 1,
      type: 'doc',
      content: [
        {
          type: 'mediaSingle',
          content: [{ type: 'media', attrs: { id: 'm1', type: 'file' } }],
        },
        {
          type: 'panel',
          attrs: { panelType: 'info' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Heads up' }] }],
        },
        {
          type: 'expand',
          attrs: { title: 'Logs' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '...' }] }],
        },
        {
          type: 'layoutSection',
          content: [
            {
              type: 'layoutColumn',
              attrs: { width: 50 },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Left' }] }],
            },
          ],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  attrs: { colspan: 2, background: '#deebff' },
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Merged' }] }],
                },
              ],
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'status', attrs: { text: 'LIVE', color: 'green' } },
            { type: 'date', attrs: { timestamp: '1767225600000' } },
            { type: 'inlineCard', attrs: { url: 'https://acme.atlassian.net/browse/DEV-1' } },
          ],
        },
      ],
    };

    const lossy = detectLossyAdfNodes(rich);
    expect(lossy).toContain('embedded media/images');
    expect(lossy).toContain('callout panels');
    expect(lossy).toContain('collapsible sections');
    expect(lossy).toContain('multi-column layouts');
    expect(lossy).toContain('rich formatted tables');
    expect(lossy).toContain('status badges');
    expect(lossy).toContain('date pills');
    expect(lossy).toContain('smart link cards');
  });

  it('appends Markdown safely, merges preserved media blocks, and extracts existing mentions', () => {
    const original: AdfDocument = {
      version: 1,
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Owner: ' },
            { type: 'mention', attrs: { id: 'u-1', text: '@Maya Lin', accessLevel: '' } },
          ],
        },
        {
          type: 'mediaSingle',
          content: [{ type: 'media', attrs: { id: 'att-img-1', type: 'file', alt: 'trace.png' } }],
        },
      ],
    };

    expect(extractMentionsFromAdf(original)).toEqual([
      { accountId: 'u-1', displayName: 'Maya Lin' },
    ]);

    const appended = appendMarkdownToAdf(original, 'Escalated to infra');
    expect(appended.content[0]).toEqual(original.content[0]);
    expect(appended.content[1]).toEqual(original.content[1]);
    expect(appended.content[2]).toEqual({ type: 'rule' });
    expect(appended.content[3]?.type).toBe('paragraph');

    const replaced = mergePreservedMediaIntoAdf(original, textToAdf('Updated overview'));
    expect(replaced.content.some((b) => b.type === 'paragraph')).toBe(true);
    expect(replaced.content.some((b) => b.type === 'mediaSingle')).toBe(true);
  });
});

describe('cannedResponses helpers', () => {
  it('preserves empty custom template lists and expands template placeholders', () => {
    const basePrefs: AppPreferences = {
      theme: 'dark',
      accent: 'cobalt',
      density: 'comfortable',
      autoRefreshMinutes: 5,
      sidebarCollapsed: false,
    };

    expect(resolveCannedResponses(basePrefs)).toEqual(DEFAULT_CANNED_RESPONSES);
    expect(resolveCannedResponses({ ...basePrefs, cannedResponses: [] })).toEqual([]);

    const expanded = expandCannedResponseTemplate(
      'Hi {{reporterName}}, {{issueKey}} ({{summary}}) -> {{assigneeName}} / {{currentUserName}}',
      {
        issueKey: 'ITSM-42',
        summary: 'VPN outage',
        currentUserName: 'Taylor',
      }
    );
    expect(expanded).toBe('Hi there, ITSM-42 (VPN outage) -> Unassigned / Taylor');
  });
});
