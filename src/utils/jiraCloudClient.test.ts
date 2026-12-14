import { describe, expect, it } from 'vitest';
import {
  buildReferenceAqlCandidates,
  buildSerialAqlCandidates,
  classifyGadgetKind,
  ensureBoundedJql,
  isAllowedJiraAttachmentUrl,
  mapIssueType,
  mapJiraAttachment,
  mergeDeduplicatedIssues,
  normalizeSiteUrl,
  shouldSendAuthOnRedirect,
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

describe('buildReferenceAqlCandidates', () => {
  it('builds exact objectTypeId query and descendant fallback when includeChildObjectTypes is false', () => {
    const candidates = buildReferenceAqlCandidates({
      referenceObjectTypeId: '44',
      referenceObjectTypeName: 'Departments',
      referenceSchemaId: '9',
      includeChildObjectTypes: false,
      descendantObjectTypeIds: ['44', '45', '46'],
    });
    expect(candidates[0]).toEqual({ qlQuery: 'objectTypeId = 44' });
    expect(candidates[1]).toEqual({
      qlQuery: 'objectSchemaId = 9 AND objectType = "Departments"',
    });
    expect(candidates[2]).toEqual({
      qlQuery: 'objectTypeId IN (44, 45, 46)',
      fallbackOnEmpty: true,
    });
  });

  it('uses descendant IN and objectTypeAndChildren when includeChildObjectTypes is true', () => {
    const withDescendants = buildReferenceAqlCandidates({
      referenceObjectTypeId: '44',
      referenceObjectTypeName: 'Departments',
      includeChildObjectTypes: true,
      descendantObjectTypeIds: ['44', '45'],
    });
    expect(withDescendants.map((c) => c.qlQuery)).toEqual([
      'objectTypeId IN (44, 45)',
      'objectType IN objectTypeAndChildren(44)',
      'objectType IN objectTypeAndChildren("Departments")',
      'objectTypeId = 44',
    ]);

    const withoutDescendants = buildReferenceAqlCandidates({
      referenceObjectTypeId: '44',
      includeChildObjectTypes: true,
    });
    expect(withoutDescendants.map((c) => c.qlQuery)).toEqual([
      'objectType IN objectTypeAndChildren(44)',
      'objectTypeId = 44',
    ]);
  });

  it('applies attribute referenceAql filter and skips dynamic placeholders', () => {
    const filtered = buildReferenceAqlCandidates({
      referenceObjectTypeId: '44',
      referenceAql: 'Status = "Active"',
    });
    expect(filtered).toEqual([
      { qlQuery: '(objectTypeId = 44) AND (Status = "Active")' },
      { qlQuery: 'objectTypeId = 44' },
    ]);

    const placeholderSkipped = buildReferenceAqlCandidates({
      referenceObjectTypeId: '44',
      referenceAql: 'Department = ${Department.label}',
    });
    expect(placeholderSkipped).toEqual([{ qlQuery: 'objectTypeId = 44' }]);
  });

  it('builds search queries with label, Name, anyAttribute, and Key equality', () => {
    const textSearch = buildReferenceAqlCandidates({
      referenceObjectTypeId: '44',
      searchQuery: 'Fin',
    });
    expect(textSearch).toEqual([
      { qlQuery: '(objectTypeId = 44) AND label LIKE "Fin"' },
      { qlQuery: '(objectTypeId = 44) AND Name LIKE "Fin"' },
      { qlQuery: '(objectTypeId = 44) AND anyAttribute LIKE "Fin"', fallbackOnEmpty: true },
    ]);

    const keySearch = buildReferenceAqlCandidates({
      referenceObjectTypeId: '44',
      searchQuery: 'DEP-12',
    });
    expect(keySearch[0]).toEqual({
      qlQuery: '(objectTypeId = 44) AND (Key = "DEP-12" OR label LIKE "DEP-12")',
    });
    expect(keySearch[1]).toEqual({
      qlQuery: '(objectTypeId = 44) AND Key = "DEP-12"',
    });
  });

  it('falls back cleanly when referenceObjectTypeId is missing', () => {
    expect(
      buildReferenceAqlCandidates({ referenceObjectTypeName: 'Departments', referenceSchemaId: '9' })
    ).toEqual([
      { qlQuery: 'objectSchemaId = 9 AND objectType = "Departments"' },
      { qlQuery: 'objectType = "Departments"' },
    ]);
    expect(buildReferenceAqlCandidates({ referenceSchemaId: '9' })).toEqual([
      { qlQuery: 'objectSchemaId = 9' },
    ]);
    expect(buildReferenceAqlCandidates({ fallbackSchemaId: '12' })).toEqual([
      { qlQuery: 'objectSchemaId = 12' },
    ]);
    expect(buildReferenceAqlCandidates({})).toEqual([{ qlQuery: 'objectId > 0' }]);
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

describe('Jira attachment helpers', () => {
  it('normalizes attachment contentUrl and thumbnailUrl', () => {
    const mapped = mapJiraAttachment({
      id: 10555,
      filename: 'screenshot.png',
      size: 98321,
      mimeType: 'image/png',
      created: '2026-12-14T12:00:00Z',
      author: { displayName: 'Jordan Vance' },
      content: 'https://acme.atlassian.net/rest/api/3/attachment/content/10555',
      thumbnail: 'https://acme.atlassian.net/rest/api/3/attachment/thumbnail/10555',
    });

    expect(mapped).toEqual({
      id: '10555',
      filename: 'screenshot.png',
      size: 98321,
      mimeType: 'image/png',
      created: '2026-12-14T12:00:00Z',
      authorName: 'Jordan Vance',
      contentUrl: 'https://acme.atlassian.net/rest/api/3/attachment/content/10555',
      thumbnailUrl: 'https://acme.atlassian.net/rest/api/3/attachment/thumbnail/10555',
    });
  });

  it('validates attachment origins and strips auth on cross-origin redirects', () => {
    const siteUrl = 'https://acme.atlassian.net';
    expect(
      isAllowedJiraAttachmentUrl('https://acme.atlassian.net/rest/api/3/attachment/content/1', siteUrl)
    ).toBe(true);
    expect(
      isAllowedJiraAttachmentUrl('https://api.atlassian.com/ex/jira/123/rest/api/3/attachment/content/1', siteUrl)
    ).toBe(true);
    expect(
      isAllowedJiraAttachmentUrl('https://evil.example.com/payload.png', siteUrl)
    ).toBe(false);
    expect(
      isAllowedJiraAttachmentUrl('http://acme.atlassian.net/rest/api/3/attachment/content/1', siteUrl)
    ).toBe(false);

    expect(
      shouldSendAuthOnRedirect('https://acme.atlassian.net/secure/attachment/1/file.png', siteUrl)
    ).toBe(true);
    expect(
      shouldSendAuthOnRedirect('https://api.media.atlassian.com/file/uuid/binary?token=xyz', siteUrl)
    ).toBe(false);
  });
});
