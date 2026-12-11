import { describe, expect, it } from 'vitest';
import {
  buildSerialAqlCandidates,
  classifyGadgetKind,
  ensureBoundedJql,
  mapIssueType,
  mergeDeduplicatedIssues,
  normalizeSiteUrl,
} from '../../electron/jiraCloudClient';
import type { Issue } from '../shared/types';

describe('JiraCloudClient URL & bounded JQL helpers', () => {
  it('normalizes Jira Cloud URLs to clean origin without extra paths', () => {
    expect(normalizeSiteUrl('mycompany.atlassian.net')).toBe('https://mycompany.atlassian.net');
    expect(normalizeSiteUrl('https://mycompany.atlassian.net/')).toBe('https://mycompany.atlassian.net');
    expect(normalizeSiteUrl('https://mycompany.atlassian.net/jira/your-work')).toBe(
      'https://mycompany.atlassian.net'
    );
  });

  it('bounds empty and order-only JQL queries for Jira Cloud /rest/api/3/search/jql', () => {
    expect(ensureBoundedJql('')).toBe('updated >= -180d ORDER BY updated DESC');
    expect(ensureBoundedJql('ORDER BY updated DESC')).toBe(
      'updated >= -180d ORDER BY updated DESC'
    );
    expect(ensureBoundedJql('ORDER BY created ASC', ['PLAT', 'ITSD'])).toBe(
      'project IN ("PLAT", "ITSD") AND updated >= -180d ORDER BY created ASC'
    );
  });

  it('preserves already bounded JQL queries untouched', () => {
    const q = 'project = PLAT AND status != Done ORDER BY priority DESC';
    expect(ensureBoundedJql(q, ['ITSD'])).toBe(q);
  });
});

describe('buildSerialAqlCandidates', () => {
  it('builds scoped queries for discovered serial attributes, Name, Key, and fallback', () => {
    const queries = buildSerialAqlCandidates('END-301', ['Hardware Serial', 'Service Tag'], '4');
    expect(queries).toContain('objectSchemaId = 4 AND "Hardware Serial" LIKE "END-301"');
    expect(queries).toContain('objectSchemaId = 4 AND "Service Tag" LIKE "END-301"');
    expect(queries).toContain('objectSchemaId = 4 AND Key = "END-301"');
    expect(queries).toContain('objectSchemaId = 4 AND Name LIKE "END-301"');
    expect(queries[queries.length - 1]).toBe('objectSchemaId = 4 AND anyAttribute LIKE "END-301"');
  });

  it('builds unscoped common serial queries across all schemas when schemaId is omitted', () => {
    const queries = buildSerialAqlCandidates('C02YM4X8', []);
    expect(queries).toContain('"Serial Number" LIKE "C02YM4X8"');
    expect(queries).toContain('Name LIKE "C02YM4X8"');
    expect(queries.some((q) => q.startsWith('Key ='))).toBe(false);
  });
});

describe('classifyGadgetKind', () => {
  it('classifies standard Jira Cloud gadget types accurately', () => {
    expect(
      classifyGadgetKind('com.atlassian.jira.gadgets:filter-results-gadget', undefined, 'Open')
    ).toBe('filter-results');
    expect(
      classifyGadgetKind('com.atlassian.jira.gadgets:pie-chart-gadget', undefined, 'Pie Chart')
    ).toBe('pie-chart');
    expect(
      classifyGadgetKind('com.atlassian.jira.gadgets:stats-gadget', undefined, 'Issue Statistics')
    ).toBe('issue-stats');
    expect(
      classifyGadgetKind(
        'com.atlassian.jira.gadgets:two-dimensional-stats-gadget',
        undefined,
        '2D Matrix'
      )
    ).toBe('two-dimensional');
    expect(
      classifyGadgetKind('com.atlassian.jira.gadgets:assigned-to-me-gadget', undefined, 'Mine')
    ).toBe('assigned-to-me');
    expect(
      classifyGadgetKind(
        'com.atlassian.jira.gadgets:created-vs-resolved-issues-chart-gadget',
        undefined,
        'Trend'
      )
    ).toBe('created-vs-resolved');
    expect(classifyGadgetKind('com.vendor.forge:custom-widget', undefined, 'Custom')).toBe(
      'generic'
    );
  });
});

describe('mergeDeduplicatedIssues', () => {
  const makeStub = (key: string, updated: string, flags?: Partial<Issue>): Issue => ({
    id: key,
    key,
    projectKey: key.split('-')[0],
    summary: `Summary for ${key}`,
    descriptionText: '',
    status: { id: '1', name: 'In Progress', category: 'indeterminate' },
    priority: 'Medium',
    issueType: 'Task',
    reporter: { accountId: 'acc-1', displayName: 'User' },
    labels: [],
    created: updated,
    updated,
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
    ...flags,
  });

  it('merges personal assigned, watched, and workspace feeds without losing items or flags', () => {
    const personal = [
      makeStub('OPS-1', '2026-01-01T10:00:00Z'),
      makeStub('OPS-2', '2026-12-10T10:00:00Z', { mentionedMe: true }),
    ];
    const watched = [
      makeStub('OPS-2', '2026-12-10T10:00:00Z', { watching: true }),
      makeStub('OPS-3', '2026-12-09T10:00:00Z', { watching: true }),
    ];
    const orgFeed = [
      makeStub('HR-99', '2026-12-11T10:00:00Z'),
      makeStub('OPS-1', '2026-01-01T10:00:00Z'),
    ];

    const merged = mergeDeduplicatedIssues([personal, watched, orgFeed]);
    expect(merged.map((i) => i.key)).toEqual(['HR-99', 'OPS-2', 'OPS-3', 'OPS-1']);
    const ops2 = merged.find((i) => i.key === 'OPS-2')!;
    expect(ops2.watching).toBe(true);
    expect(ops2.mentionedMe).toBe(true);
  });
});

describe('mapIssueType', () => {
  it('detects Epic issue types case-insensitively and across custom variants', () => {
    expect(mapIssueType('Epic')).toBe('Epic');
    expect(mapIssueType('EPIC')).toBe('Epic');
    expect(mapIssueType('Initiative / Epic')).toBe('Epic');
    expect(mapIssueType('Sub-task')).toBe('Subtask');
    expect(mapIssueType('UnknownCustomType')).toBe('Task');
  });
});
