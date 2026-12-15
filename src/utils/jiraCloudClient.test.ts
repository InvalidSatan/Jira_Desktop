import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JiraCloudClient,
  applyGadgetConfigToJql,
  buildAssetCreateAttributesPayload,
  buildReferenceAqlCandidates,
  buildSerialAqlCandidates,
  classifyGadgetKind,
  computeRetryDelayMs,
  discoverFieldsFromCatalog,
  ensureBoundedJql,
  isAllowedJiraAttachmentUrl,
  mapIssueType,
  mapJiraAttachment,
  mergeDeduplicatedIssues,
  normalizeSiteUrl,
  pMapLimit,
  pickNonEmptyConfigString,
  shouldSendAuthOnRedirect,
} from '../../electron/jiraCloudClient';
import type { AdfDocument, AssetTypeAttributeDef, Issue } from '../shared/types';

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
  it('preserves custom issue types while normalizing canonical casing and defaults', () => {
    expect(mapIssueType('Epic')).toBe('Epic');
    expect(mapIssueType('EPIC')).toBe('Epic');
    expect(mapIssueType('Initiative / Epic')).toBe('Epic');
    expect(mapIssueType('Sub-task')).toBe('Subtask');
    expect(mapIssueType('Problem')).toBe('Problem');
    expect(mapIssueType('UnknownCustomType')).toBe('UnknownCustomType');
    expect(mapIssueType('')).toBe('Task');
    expect(mapIssueType(undefined)).toBe('Task');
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

describe('discoverFieldsFromCatalog', () => {
  it('discovers Agile, JSM, and Assets custom field IDs dynamically', () => {
    const discovered = discoverFieldsFromCatalog([
      {
        id: 'customfield_10500',
        name: 'Sprint',
        schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' },
      },
      {
        id: 'customfield_10501',
        name: 'Story point estimate',
        schema: { type: 'number', custom: 'com.pyxis.greenhopper.jira:jsw-story-points' },
      },
      {
        id: 'customfield_10502',
        name: 'Story Points',
        schema: { type: 'number', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:float' },
      },
      {
        id: 'customfield_10503',
        name: 'Target start',
        schema: { type: 'date', custom: 'com.atlassian.jpo:jpo-custom-field-baseline-start' },
      },
      {
        id: 'customfield_10504',
        name: 'Epic Link',
        schema: { custom: 'com.pyxis.greenhopper.jira:gh-epic-link' },
      },
      {
        id: 'customfield_10505',
        name: 'Request Type',
        schema: { custom: 'com.atlassian.servicedesk:vp-origin' },
      },
      {
        id: 'customfield_10506',
        name: 'Impacted Device',
        schema: { custom: 'com.riadalabs.jira.plugins.insight:rlabs-customfield-default-object' },
      },
      {
        id: 'customfield_10507',
        name: 'Secondary Assets',
        schema: { custom: 'com.atlassian.jira.plugins.cmdb:cmdb-object-cftype' },
      },
    ]);

    expect(discovered.sprintFieldId).toBe('customfield_10500');
    expect(discovered.storyPointsFieldId).toBe('customfield_10502');
    expect(discovered.storyPointsFieldIds).toEqual([
      'customfield_10502',
      'customfield_10501',
      'customfield_10016',
    ]);
    expect(discovered.startDateFieldId).toBe('customfield_10503');
    expect(discovered.epicLinkFieldId).toBe('customfield_10504');
    expect(discovered.requestTypeFieldId).toBe('customfield_10505');
    expect(discovered.assetFieldIds).toEqual(['customfield_10506', 'customfield_10507']);
  });

  it('falls back to a date field named Start date when no baseline-start plugin field exists', () => {
    const discovered = discoverFieldsFromCatalog([
      {
        id: 'customfield_10600',
        name: 'Start date',
        schema: { type: 'date' },
      },
    ]);

    expect(discovered.startDateFieldId).toBe('customfield_10600');
  });
});

describe('computeRetryDelayMs & pMapLimit', () => {
  it('computes bounded retry delays from Retry-After headers and exponential backoff', () => {
    expect(computeRetryDelayMs(0, '2')).toBe(2000);
    expect(computeRetryDelayMs(0, '0.1')).toBe(250);
    expect(computeRetryDelayMs(0, '60')).toBe(15_000);
    expect(computeRetryDelayMs(0)).toBe(400);
    expect(computeRetryDelayMs(2)).toBe(1600);
    expect(computeRetryDelayMs(10)).toBe(8000);
  });

  it('bounds concurrent async workers and preserves input result ordering', async () => {
    let active = 0;
    let peak = 0;
    const delays = [40, 5, 30, 10, 20, 5, 15];

    const out = await pMapLimit(delays, 3, async (ms, idx) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, ms));
      active--;
      return `${idx}:${ms}`;
    });

    expect(peak).toBeLessThanOrEqual(3);
    expect(out).toEqual(delays.map((ms, idx) => `${idx}:${ms}`));
  });
});

describe('buildAssetCreateAttributesPayload', () => {
  it('maps Name, Status option IDs, Owner, and editable custom attributes', () => {
    const defs: AssetTypeAttributeDef[] = [
      {
        id: '10',
        objectTypeId: '5',
        name: 'Name',
        kind: 'text',
        editable: true,
        required: true,
        multiValue: false,
      },
      {
        id: '11',
        objectTypeId: '5',
        name: 'Status',
        kind: 'status',
        editable: true,
        required: false,
        multiValue: false,
        statusOptions: [
          { id: '1', name: 'Operational' },
          { id: '2', name: 'Maintenance' },
        ],
      },
      {
        id: '12',
        objectTypeId: '5',
        name: 'Owner',
        kind: 'user',
        editable: true,
        required: false,
        multiValue: false,
      },
      {
        id: '13',
        objectTypeId: '5',
        name: 'Serial Number',
        kind: 'text',
        editable: true,
        required: false,
        multiValue: false,
      },
      {
        id: '14',
        objectTypeId: '5',
        name: 'Created',
        kind: 'date',
        editable: false,
        required: false,
        multiValue: false,
      },
    ];

    const payload = buildAssetCreateAttributesPayload(
      {
        schemaId: '1',
        objectTypeId: '5',
        label: 'MBP-16-0042',
        status: 'Maintenance',
        ownerAccountId: 'acc-99',
        attributes: [
          { attributeId: '13', name: 'Serial Number', type: 'text', value: 'C02XYZ', rawValues: ['C02XYZ'] },
          { attributeId: '14', name: 'Created', type: 'date', value: '2026-01-01', rawValues: ['2026-01-01'] },
        ],
        references: [],
      },
      defs
    );

    expect(payload).toEqual([
      { objectTypeAttributeId: '10', objectAttributeValues: [{ value: 'MBP-16-0042' }] },
      { objectTypeAttributeId: '11', objectAttributeValues: [{ value: '2' }] },
      { objectTypeAttributeId: '12', objectAttributeValues: [{ value: 'acc-99' }] },
      { objectTypeAttributeId: '13', objectAttributeValues: [{ value: 'C02XYZ' }] },
    ]);
  });
});

describe('JiraCloudClient retry handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('retries HTTP 429 responses using Retry-After and succeeds on recovery', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ errorMessages: ['Rate limited'] }), {
          status: 429,
          headers: { 'Retry-After': '0.1', 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            transitions: [{ id: '31', name: 'In Progress', to: { id: '3', name: 'In Progress' } }],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      );

    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    const transitions = await client.getTransitions('PROJ-1');
    expect(transitions).toHaveLength(1);
    expect(transitions[0]?.id).toBe('31');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry non-idempotent POST requests on 503', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ errorMessages: ['Service unavailable'] }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    await expect(client.createSprint({ boardId: '10', name: 'Sprint 42' })).rejects.toThrow(/503/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('JiraCloudClient ADF comment & description payloads', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('posts bodyAdf and sd.public.comment property to Jira REST v3 comment endpoint', async () => {
    const customAdf: AdfDocument = {
      version: 1,
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Ping ' },
            { type: 'mention', attrs: { id: 'acc-9', text: '@Jordan', accessLevel: '' } },
          ],
        },
      ],
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: '10099',
          author: { accountId: 'acc-1', displayName: 'Agent' },
          body: customAdf,
          created: '2026-12-14T10:00:00.000Z',
          jsdPublic: false,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    const saved = await client.addComment('ITSM-10', 'Ping @Jordan', true, customAdf);
    expect(saved.isInternal).toBe(true);
    expect(saved.bodyAdf).toEqual(customAdf);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/rest/api/3/issue/ITSM-10/comment');
    const sent = JSON.parse(String(init?.body));
    expect(sent.body).toEqual(customAdf);
    expect(sent.properties).toEqual([{ key: 'sd.public.comment', value: { internal: true } }]);
  });

  it('falls back to JSM servicedeskapi comment when Jira v3 comment fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ errorMessages: ['Bad ADF request'] }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '555',
            author: { accountId: 'acc-1', displayName: 'Agent' },
            body: 'Customer reply',
            created: { iso8601: '2026-12-14T10:01:00.000Z' },
            public: true,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    const saved = await client.addComment('ITSM-11', 'Customer reply', false);
    expect(saved.isInternal).toBe(false);
    expect(saved.bodyText).toBe('Customer reply');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('/rest/servicedeskapi/request/ITSM-11/comment');
  });

  it('sends patch.descriptionAdf verbatim in updateIssue without re-parsing descriptionText', async () => {
    const verbatimAdf: AdfDocument = {
      version: 1,
      type: 'doc',
      content: [
        {
          type: 'panel',
          attrs: { panelType: 'info' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Preserved panel' }] }],
        },
      ],
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    await client.updateIssue('DEV-7', {
      descriptionAdf: verbatimAdf,
      descriptionText: 'flattened fallback ignored',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [putUrl, putInit] = fetchMock.mock.calls[1];
    expect(String(putUrl)).toContain('/rest/api/3/issue/DEV-7');
    const sent = JSON.parse(String(putInit?.body));
    expect(sent.fields.description).toEqual(verbatimAdf);
  });
});

describe('JiraCloudClient Phase 3 ticket operations & createmeta', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('parses transition screen fields and submits fields + ADF comment on transitionIssue', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            transitions: [
              {
                id: '41',
                name: 'Resolve',
                hasScreen: true,
                to: { id: '5', name: 'Done', statusCategory: { key: 'done' } },
                fields: {
                  comment: { name: 'Comment' },
                  resolution: {
                    name: 'Resolution',
                    required: true,
                    schema: { type: 'resolution' },
                    allowedValues: [{ id: '10000', name: 'Fixed' }],
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    const transitions = await client.getTransitions('DEV-1');
    expect(String(fetchMock.mock.calls[0][0])).toContain('expand=transitions.fields');
    expect(transitions[0]?.hasScreen).toBe(true);
    expect(transitions[0]?.fields?.map((f) => f.key)).toEqual(['resolution']);
    expect(transitions[0]?.fields?.[0]?.required).toBe(true);

    await client.transitionIssue(
      'DEV-1',
      '41',
      { resolution: { id: '10000' } },
      'Deployed hotfix'
    );
    const sent = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(sent.transition).toEqual({ id: '41' });
    expect(sent.fields).toEqual({ resolution: { id: '10000' } });
    expect(sent.update.comment[0].add.body.type).toBe('doc');
  });

  it('toggles watchers via POST and DELETE /watchers and creates/deletes issue links', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accountId: 'acc-me', displayName: 'Me' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            watchCount: 2,
            isWatching: true,
            watchers: [
              { accountId: 'acc-1', displayName: 'Lead' },
              { accountId: 'acc-me', displayName: 'Me' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            watchCount: 1,
            isWatching: false,
            watchers: [{ accountId: 'acc-1', displayName: 'Lead' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    const watched = await client.setWatching('DEV-2', true);
    expect(watched.isWatching).toBe(true);
    expect(watched.watchCount).toBe(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toBe('acc-me');

    const unwatched = await client.setWatching('DEV-2', false);
    expect(unwatched.isWatching).toBe(false);
    expect(String(fetchMock.mock.calls[3][0])).toContain('accountId=acc-me');
    expect(fetchMock.mock.calls[3][1]?.method).toBe('DELETE');

    await client.createIssueLink({
      outwardIssueKey: 'DEV-1',
      inwardIssueKey: 'DEV-2',
      linkTypeName: 'Blocks',
    });
    const linkPayload = JSON.parse(String(fetchMock.mock.calls[5][1]?.body));
    expect(linkPayload).toEqual({
      type: { name: 'Blocks' },
      outwardIssue: { key: 'DEV-1' },
      inwardIssue: { key: 'DEV-2' },
    });

    await client.deleteIssueLink('lnk-77');
    expect(String(fetchMock.mock.calls[6][0])).toContain('/rest/api/3/issueLink/lnk-77');
    expect(fetchMock.mock.calls[6][1]?.method).toBe('DELETE');
  });

  it('updates/deletes worklogs and loads cached project createmeta issue types and fields', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'wl-9',
            author: { accountId: 'acc-me', displayName: 'Me' },
            timeSpentSeconds: 3600,
            timeSpent: '1h',
            started: '2026-12-14T15:30:00.000+0000',
            comment: {
              version: 1,
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Updated work' }] }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            issueTypes: [
              { id: '10001', name: 'Incident', subtask: false },
              { id: '10002', name: 'Sub-task', subtask: true },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            values: [{ id: '4', projectKey: 'ITSM' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            values: [{ id: '55', name: 'Report System Outage', issueTypeId: '10001' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            fields: [
              {
                fieldId: 'customfield_900',
                name: 'Impact Scope',
                required: true,
                schema: { type: 'option' },
                allowedValues: [{ id: '1', value: 'Enterprise' }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    const updatedWl = await client.updateWorklog(
      'ITSM-5',
      'wl-9',
      3600,
      'Updated work',
      '2026-12-14T15:30:00.000Z'
    );
    expect(updatedWl.id).toBe('wl-9');
    const wlBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(wlBody.started).toBe('2026-12-14T15:30:00.000+0000');
    expect(fetchMock.mock.calls[0][1]?.method).toBe('PUT');

    await client.deleteWorklog('ITSM-5', 'wl-9');
    expect(fetchMock.mock.calls[1][1]?.method).toBe('DELETE');

    const projMeta = await client.getProjectCreateMeta('ITSM');
    expect(projMeta.issueTypes).toEqual([
      { id: '10001', name: 'Incident', description: undefined, subtask: false },
    ]);
    expect(projMeta.requestTypes).toEqual([
      {
        id: '55',
        serviceDeskId: '4',
        name: 'Report System Outage',
        description: undefined,
        issueTypeId: '10001',
      },
    ]);

    const fields = await client.getCreateMetaFields('ITSM', '10001');
    expect(fields).toHaveLength(1);
    expect(fields[0]?.key).toBe('customfield_900');
    expect(fields[0]?.required).toBe(true);
    expect(fields[0]?.kind).toBe('select');
  });

  it('loads paginated board issues with sprint fallback and supports saved filter CRUD', async () => {
    const makeRawIssue = (key: string, summary: string) => ({
      id: key,
      key,
      fields: {
        summary,
        project: { key: key.split('-')[0] },
        status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        priority: { name: 'High' },
        issuetype: { name: 'Story' },
        reporter: { accountId: 'acc-1', displayName: 'Alex' },
        labels: [],
        created: '2026-12-01T10:00:00.000Z',
        updated: '2026-12-10T10:00:00.000Z',
      },
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ accountId: 'acc-me', displayName: 'Me' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ errorMessages: ['Sprint missing on board'] }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            issues: [makeRawIssue('PLAT-10', 'Board issue 1'), makeRawIssue('OPS-4', 'Cross-project issue')],
            total: 2,
            isLast: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '10444',
            name: 'Urgent SRE',
            jql: 'priority >= High',
            favourite: true,
            description: 'Critical queue',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
    });

    const boardIssues = await client.getBoardIssues('7', '88');
    expect(boardIssues.map((i) => i.key)).toEqual(['PLAT-10', 'OPS-4']);
    expect(String(fetchMock.mock.calls[2][0])).toContain('/rest/agile/1.0/board/7/sprint/88/issue');
    expect(String(fetchMock.mock.calls[3][0])).toContain('/rest/agile/1.0/board/7/issue');

    const createdFilter = await client.createSavedFilter({
      name: 'Urgent SRE',
      jql: 'priority >= High',
      description: 'Critical queue',
    });
    expect(createdFilter).toEqual({
      id: '10444',
      name: 'Urgent SRE',
      jql: 'priority >= High',
      favorite: true,
      description: 'Critical queue',
    });
    expect(fetchMock.mock.calls[4][1]?.method).toBe('POST');

    await client.setFilterFavourite('10444', false);
    expect(fetchMock.mock.calls[5][1]?.method).toBe('DELETE');
    expect(String(fetchMock.mock.calls[5][0])).toContain('/rest/api/3/filter/10444/favourite');

    await client.setFilterFavourite('10444', true);
    expect(fetchMock.mock.calls[6][1]?.method).toBe('PUT');

    await client.deleteSavedFilter('10444');
    expect(fetchMock.mock.calls[7][1]?.method).toBe('DELETE');
    expect(String(fetchMock.mock.calls[7][0])).toContain('/rest/api/3/filter/10444');
  });

  it('fetches asset history, asset attachments, and deletes asset objects', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 'h-1',
              actor: { displayName: 'Alex Rivera' },
              affectedAttribute: 'Environment',
              oldValue: 'Staging',
              newValue: 'Production',
              created: '2026-12-10T10:00:00.000Z',
            },
            {
              id: 'h-2',
              actor: { displayName: 'Maya Lin' },
              affectedAttribute: 'Status',
              oldValue: 'Operational',
              newValue: 'Degraded',
              created: '2026-12-12T10:00:00.000Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 'att-7',
              filename: 'rack-diagram.pdf',
              mimeType: 'application/pdf',
              filesize: 20480,
              author: { displayName: 'Maya Lin' },
              created: '2026-12-11T09:00:00.000Z',
              url: 'https://api.atlassian.com/jsm/assets/workspace/ws-1/v1/attachments/7',
              comment: 'Updated rack elevation',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
      assetsWorkspaceId: 'ws-1',
    });

    const history = await client.getAssetHistory('ws-1', '501');
    expect(history).toHaveLength(2);
    expect(history[0]?.id).toBe('h-2');
    expect(history[0]?.affectedAttribute).toBe('Status');
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      '/jsm/assets/workspace/ws-1/v1/object/501/history'
    );

    const atts = await client.getAssetAttachments('ws-1', '501');
    expect(atts).toEqual([
      {
        id: 'att-7',
        filename: 'rack-diagram.pdf',
        mimeType: 'application/pdf',
        size: 20480,
        authorName: 'Maya Lin',
        created: '2026-12-11T09:00:00.000Z',
        url: 'https://api.atlassian.com/jsm/assets/workspace/ws-1/v1/attachments/7',
        comment: 'Updated rack elevation',
      },
    ]);
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      '/jsm/assets/workspace/ws-1/v1/attachments/object/501'
    );

    await client.deleteAssetObject('ws-1', '501');
    expect(fetchMock.mock.calls[2][1]?.method).toBe('DELETE');
    expect(String(fetchMock.mock.calls[2][0])).toContain(
      '/jsm/assets/workspace/ws-1/v1/object/501'
    );
  });
});

describe('JiraCloudClient Data Center PAT & fetchImpl support', () => {
  it('preserves context path when normalizeSiteUrl preservePath=true', () => {
    expect(normalizeSiteUrl('https://jira.corp.local/jira/', true)).toBe(
      'https://jira.corp.local/jira'
    );
    expect(normalizeSiteUrl('jira.corp.local/jira/', true)).toBe('https://jira.corp.local/jira');
    expect(normalizeSiteUrl('https://mycompany.atlassian.net/jira/your-work')).toBe(
      'https://mycompany.atlassian.net'
    );
  });

  it('uses Bearer auth, REST v2 paths, startAt pagination, and plain text payloads in datacenter-pat mode', async () => {
    const injectedFetch = vi
      .fn()
      // 1. ensureDiscoveredFields -> /rest/api/2/field
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      // 2. POST /rest/api/2/search page 1
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            startAt: 0,
            maxResults: 100,
            total: 2,
            issues: [
              {
                id: '101',
                key: 'DC-1',
                fields: {
                  summary: 'On-prem cluster issue',
                  description: 'Plain text v2 description',
                  project: { key: 'DC' },
                  status: { id: '1', name: 'Open', statusCategory: { key: 'todo' } },
                  priority: { name: 'High' },
                  issuetype: { name: 'Bug' },
                  reporter: { name: 'jdoe', displayName: 'Jane Doe' },
                  labels: [],
                  created: '2026-12-10T10:00:00.000Z',
                  updated: '2026-12-12T10:00:00.000Z',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 3. POST /rest/api/2/search page 2
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            startAt: 1,
            maxResults: 100,
            total: 2,
            issues: [
              {
                id: '102',
                key: 'DC-2',
                fields: {
                  summary: 'Second DC item',
                  project: { key: 'DC' },
                  status: { id: '3', name: 'Done', statusCategory: { key: 'done' } },
                  priority: { name: 'Low' },
                  issuetype: { name: 'Task' },
                  reporter: { key: 'jdoe', displayName: 'Jane Doe' },
                  labels: [],
                  created: '2026-12-11T10:00:00.000Z',
                  updated: '2026-12-12T10:00:00.000Z',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 4. POST /rest/api/2/issue createIssue
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: '103', key: 'DC-3' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      // 5. POST /rest/api/2/search reload DC-3
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            startAt: 0,
            maxResults: 1,
            total: 1,
            issues: [
              {
                id: '103',
                key: 'DC-3',
                fields: {
                  summary: 'Created DC ticket',
                  description: 'Plain DC body',
                  project: { key: 'DC' },
                  status: { id: '1', name: 'Open', statusCategory: { key: 'todo' } },
                  priority: { name: 'Medium' },
                  issuetype: { name: 'Task' },
                  assignee: { name: 'jdoe', displayName: 'Jane Doe' },
                  reporter: { name: 'jdoe', displayName: 'Jane Doe' },
                  labels: [],
                  created: '2026-12-14T10:00:00.000Z',
                  updated: '2026-12-14T10:00:00.000Z',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 6. POST /rest/api/2/issue/DC-3/comment
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'c-1',
            author: { name: 'jdoe', displayName: 'Jane Doe' },
            body: 'Plain text comment',
            created: '2026-12-14T11:00:00.000Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 7-10. testConnection (/rest/api/2/myself, /rest/api/2/project, agile boards, servicedesk)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ name: 'jdoe', displayName: 'Jane Doe' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: '100', key: 'DC', name: 'Data Center' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ values: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ values: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const client = new JiraCloudClient({
      authType: 'datacenter-pat',
      siteUrl: 'https://jira.corp.local/jira/',
      email: 'jdoe',
      apiToken: 'pat-secret-xyz',
      fetchImpl: injectedFetch as unknown as typeof fetch,
    });

    const page = await client.searchIssuesPage('project = DC', 100);
    expect(page.issues.map((i) => i.key)).toEqual(['DC-1', 'DC-2']);
    expect(page.issues[0]?.descriptionText).toBe('Plain text v2 description');
    expect(page.issues[0]?.descriptionAdf).toBeUndefined();
    expect(page.isLast).toBe(true);

    expect(injectedFetch.mock.calls[0]?.[0]).toBe(
      'https://jira.corp.local/jira/rest/api/2/field'
    );
    expect(
      (injectedFetch.mock.calls[0]?.[1]?.headers as Record<string, string>)?.Authorization
    ).toBe('Bearer pat-secret-xyz');
    expect(injectedFetch.mock.calls[1]?.[0]).toBe(
      'https://jira.corp.local/jira/rest/api/2/search'
    );

    const created = await client.createIssue({
      projectKey: 'DC',
      issueType: 'Task',
      summary: 'Created DC ticket',
      descriptionText: 'Plain DC body',
      priority: 'Medium',
      assigneeAccountId: 'jdoe',
      labels: [],
      linkedAssetIds: [],
    });
    expect(created.key).toBe('DC-3');
    const createBody = JSON.parse(String(injectedFetch.mock.calls[3]?.[1]?.body));
    expect(createBody.fields.description).toBe('Plain DC body');
    expect(createBody.fields.assignee).toEqual({ name: 'jdoe' });

    const comment = await client.addComment('DC-3', 'Plain text comment');
    expect(comment.bodyText).toBe('Plain text comment');
    const commentBody = JSON.parse(String(injectedFetch.mock.calls[5]?.[1]?.body));
    expect(commentBody.body).toBe('Plain text comment');

    const connRes = await client.testConnection();
    expect(connRes.ok).toBe(true);
    expect(connRes.projectCount).toBe(1);
    expect(connRes.user?.accountId).toBe('jdoe');
    expect(injectedFetch.mock.calls[6]?.[0]).toBe(
      'https://jira.corp.local/jira/rest/api/2/myself'
    );
    expect(injectedFetch.mock.calls[7]?.[0]).toBe(
      'https://jira.corp.local/jira/rest/api/2/project'
    );
  });

  it('sends X-Atlassian-Token, non-browser User-Agent, and credentials: omit and surfaces plain-text 403 details', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response('XSRF check failed', {
          status: 403,
          headers: { 'Content-Type': 'text/plain' },
        })
      );

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(client.searchIssuesPage('ORDER BY updated DESC', 50)).rejects.toThrow(
      'Access denied (HTTP 403 (/rest/api/3/search/jql)): XSRF check failed'
    );

    const searchCallInit = fetchMock.mock.calls[1]?.[1];
    const searchHeaders = searchCallInit?.headers as Record<string, string>;
    expect(searchCallInit?.credentials).toBe('omit');
    expect(searchHeaders['X-Atlassian-Token']).toBe('no-check');
    expect(searchHeaders['User-Agent']).toBe('JIRA-Desktop/1.0');
    expect(searchHeaders['User-Agent']).not.toContain('Mozilla');
  });

  it('follows cross-origin 303 CDN redirect in fetchAttachmentBytes without leaking Authorization', async () => {
    const pngSample = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 303,
          headers: {
            Location: 'https://api.media.atlassian.com/file/abc/binary',
          },
        })
      )
      .mockResolvedValueOnce(
        new Response(pngSample, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      );

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await client.fetchAttachmentBytes(
      'https://acme.atlassian.net/rest/api/3/attachment/content/99'
    );

    expect(result.mimeType).toBe('image/png');
    expect(result.bytes).toEqual(pngSample);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const hop1Init = fetchMock.mock.calls[0]?.[1];
    const hop1Headers = hop1Init?.headers as Record<string, string>;
    expect(hop1Init?.redirect).toBe('manual');
    expect(hop1Init?.credentials).toBe('omit');
    expect(hop1Headers.Authorization).toMatch(/^Basic /);

    const hop2Url = fetchMock.mock.calls[1]?.[0];
    const hop2Init = fetchMock.mock.calls[1]?.[1];
    const hop2Headers = hop2Init?.headers as Record<string, string>;
    expect(hop2Url).toBe('https://api.media.atlassian.com/file/abc/binary');
    expect(hop2Init?.redirect).toBe('manual');
    expect(hop2Init?.credentials).toBe('omit');
    expect(hop2Headers.Authorization).toBeUndefined();
  });

  it('resolves non-empty filter refs, applies includeResolvedIssues, and paginates all assignees in importDashboard stats gadgets', async () => {
    expect(pickNonEmptyConfigString('', '   ', 'filter-10420')).toBe('filter-10420');

    expect(
      applyGadgetConfigToJql(
        'project = OPS ORDER BY updated DESC',
        { includeResolvedIssues: 'false' },
        'issue-stats'
      )
    ).toBe('(project = OPS) AND resolution = Unresolved ORDER BY updated DESC');

    expect(
      applyGadgetConfigToJql(
        'project = OPS AND resolution = Unresolved ORDER BY updated DESC',
        { includeResolvedIssues: false },
        'issue-stats'
      )
    ).toBe('project = OPS AND resolution = Unresolved ORDER BY updated DESC');

    expect(
      applyGadgetConfigToJql(
        'project = OPS ORDER BY updated DESC',
        { includeResolvedIssues: 'true' },
        'issue-stats'
      )
    ).toBe('project = OPS ORDER BY updated DESC');

    const makeRaw = (key: string, assigneeName?: string) => ({
      id: key,
      key,
      fields: {
        summary: `Task ${key}`,
        project: { key: 'OPS' },
        status: { id: '2', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        priority: { name: 'Medium' },
        issuetype: { name: 'Task' },
        assignee: assigneeName
          ? { accountId: `acc-${assigneeName}`, displayName: assigneeName }
          : null,
        reporter: { accountId: 'acc-rep', displayName: 'Reporter' },
        labels: [],
        created: '2026-12-01T10:00:00.000Z',
        updated: '2026-12-10T10:00:00.000Z',
      },
    });

    const fetchMock = vi
      .fn()
      // 1. GET /dashboard/200/gadget
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            gadgets: [
              {
                id: 'g1',
                title: 'Work Statistics',
                moduleKey: 'com.atlassian.jira.gadgets:stats-gadget',
                position: { column: 0, row: 0 },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 2. GET /dashboard/200/items/g1/properties
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ keys: [{ key: 'config' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      // 3. GET /dashboard/200/items/g1/properties/config
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: {
              filterId: '',
              projectOrFilterId: 'filter-55',
              statType: 'assignees',
              num: '2',
              includeResolvedIssues: 'false',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 4. GET /filter/55
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '55',
            name: 'Ops Open Backlog',
            jql: 'project = OPS ORDER BY updated DESC',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 5. POST /search/jql page 1
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            issues: [
              makeRaw('OPS-1', 'Alice'),
              makeRaw('OPS-2', 'Alice'),
              makeRaw('OPS-3', 'Bob'),
            ],
            nextPageToken: 'p2',
            isLast: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 6. POST /search/jql page 2
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            issues: [
              makeRaw('OPS-4', 'Carol'),
              makeRaw('OPS-5', 'Carol'),
              makeRaw('OPS-6', 'Dave'),
            ],
            isLast: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const imported = await client.importDashboard('200', {
      id: '200',
      name: 'Ops Dashboard',
    });

    expect(imported.gadgets).toHaveLength(1);
    const gadget = imported.gadgets[0]!;
    expect(gadget.kind).toBe('issue-stats');
    expect(gadget.filterName).toBe('Ops Open Backlog');
    expect(gadget.resolvedJql).toBe(
      '(project = OPS) AND resolution = Unresolved ORDER BY updated DESC'
    );
    expect(gadget.totalCount).toBe(6);
    expect(gadget.statBuckets).toEqual([
      { name: 'Alice', value: 2 },
      { name: 'Carol', value: 2 },
      { name: 'Bob', value: 1 },
      { name: 'Dave', value: 1 },
    ]);

    const page1Body = JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body));
    expect(page1Body.maxResults).toBe(100);
    expect(page1Body.jql).toBe(
      '(project = OPS) AND resolution = Unresolved ORDER BY updated DESC'
    );
  });
});

describe('JiraCloudClient Assets status type resolution & status preservation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('merges global and schema-scoped statuses without leaking unrelated schemas for unrestricted and restricted attributes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/objecttype/50/attributes')) {
        return new Response(
          JSON.stringify([
            { id: '101', name: 'Name', type: 0, editable: true, label: true, minimumCardinality: 1 },
            { id: '102', name: 'Status', type: 7, editable: true, typeValueMulti: [] },
            { id: '103', name: 'Audit Status', type: 7, editable: true, typeValueMulti: ['1', '2', '10', '11'] },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/config/statustype')) {
        return new Response(
          JSON.stringify([
            { id: '1', name: 'Action Needed', category: 2, objectSchemaId: null },
            { id: '2', name: 'Active', category: 1, objectSchemaId: null },
            { id: '99', name: 'Other Schema Only', category: 0, objectSchemaId: '77' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/config/statustype?objectSchemaId=12')) {
        return new Response(
          JSON.stringify([
            { id: '10', name: 'In Stock', category: 2, objectSchemaId: '12' },
            { id: '11', name: 'Deployed', category: 1, objectSchemaId: '12' },
            { id: '12', name: 'Retired', category: 0, objectSchemaId: '12' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const defs = await client.getObjectTypeAttributes('ws-1', '50', '12');
    const mainStatus = defs.find((d) => d.id === '102')!;
    const restrictedStatus = defs.find((d) => d.id === '103')!;

    expect(mainStatus.kind).toBe('status');
    expect(mainStatus.statusOptions?.map((s) => s.name)).toEqual([
      'Action Needed',
      'Active',
      'In Stock',
      'Deployed',
      'Retired',
    ]);
    expect(mainStatus.statusOptions?.some((s) => s.id === '99')).toBe(false);

    expect(restrictedStatus.statusOptions?.map((s) => s.name)).toEqual([
      'Action Needed',
      'Active',
      'In Stock',
      'Deployed',
    ]);
  });

  it('resolves missing status IDs in typeValueMulti via /config/statustype/{id} fallback and discovers objectSchemaId from /objecttype/{id}', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/objecttype/60/attributes')) {
        return new Response(
          JSON.stringify([
            { id: '201', name: 'Status', type: 7, editable: true, typeValueMulti: ['2', '42'] },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/objecttype/60')) {
        return new Response(
          JSON.stringify({ id: '60', name: 'Servers', objectSchemaId: '15' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/config/statustype')) {
        return new Response(
          JSON.stringify([{ id: '2', name: 'Active', category: 1, objectSchemaId: null }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/config/statustype?objectSchemaId=15')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/config/statustype/42')) {
        return new Response(
          JSON.stringify({ id: '42', name: 'Awaiting Disposal', category: 0, objectSchemaId: '15' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const defs = await client.getObjectTypeAttributes('ws-1', '60');
    expect(defs[0]?.statusOptions).toEqual([
      { id: '2', name: 'Active', category: 1 },
      { id: '42', name: 'Awaiting Disposal', category: 0, objectSchemaId: '15' },
    ]);
  });

  it('preserves exact Jira status strings and empty unset status in getAssetObjectFull and searchAssetsAql', async () => {
    const rawObjects = [
      {
        id: '501',
        objectKey: 'IT-501',
        label: 'Laptop 1',
        objectType: { id: '50', name: 'Laptop', objectSchemaId: '12' },
        attributes: [
          {
            objectTypeAttributeId: '102',
            objectTypeAttribute: { id: '102', name: 'Status', type: 7 },
            objectAttributeValues: [
              {
                displayValue: 'Active',
                status: { id: '2', name: 'Active', category: 1, objectSchemaId: null },
              },
            ],
          },
        ],
        updated: '2026-12-15T10:00:00Z',
      },
      {
        id: '502',
        objectKey: 'IT-502',
        label: 'Laptop 2',
        objectType: { id: '50', name: 'Laptop', objectSchemaId: '12' },
        attributes: [
          {
            objectTypeAttributeId: '102',
            objectTypeAttribute: { id: '102', name: 'Status', type: 7 },
            objectAttributeValues: [
              {
                displayValue: 'In Stock',
                status: { id: '10', name: 'In Stock', category: 2, objectSchemaId: '12' },
              },
            ],
          },
        ],
        updated: '2026-12-15T10:00:00Z',
      },
      {
        id: '503',
        objectKey: 'IT-503',
        label: 'Laptop 3',
        objectType: { id: '50', name: 'Laptop', objectSchemaId: '12' },
        attributes: [],
        updated: '2026-12-15T10:00:00Z',
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/object/aql/totalcount')) {
        return new Response(JSON.stringify({ totalCount: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/object/aql?')) {
        return new Response(JSON.stringify({ values: rawObjects, isLast: true, total: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/object/502')) {
        return new Response(JSON.stringify(rawObjects[1]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/object/502/connectedtickets')) {
        return new Response(JSON.stringify({ tickets: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/objecttype/50/attributes')) {
        return new Response(
          JSON.stringify([{ id: '102', name: 'Status', type: 7, editable: true, typeValueMulti: [] }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/config/statustype')) {
        return new Response(
          JSON.stringify([
            { id: '1', name: 'Action Needed', category: 2, objectSchemaId: null },
            { id: '2', name: 'Active', category: 1, objectSchemaId: null },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/config/statustype?objectSchemaId=12')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alice@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const searchRes = await client.searchAssetsAql('ws-1', 'objectSchemaId = 12');
    expect(searchRes.objects.map((o) => [o.status, o.statusCategory])).toEqual([
      ['Active', 1],
      ['In Stock', 2],
      ['', undefined],
    ]);

    const fullRes = await client.getAssetObjectFull('ws-1', '502');
    expect(fullRes.object.status).toBe('In Stock');
    expect(fullRes.object.statusCategory).toBe(2);
    // Observed status from raw objects is merged with global statuses when schema endpoint returned empty
    const statusDef = fullRes.attributes.find((d) => d.id === '102')!;
    expect(statusDef.statusOptions?.map((s) => s.name)).toEqual([
      'Action Needed',
      'Active',
      'In Stock',
    ]);
  });
});

describe('JiraCloudClient pollUpdates queue & dashboard filtering', () => {
  it('polls only selected dashboard gadget JQLs in selected-queues-only mode without personal queries or service desk fallback', async () => {
    const queriedJqls: string[] = [];
    const serviceDeskCalls: string[] = [];

    const makeRaw = (key: string, summary: string) => ({
      id: key,
      key,
      fields: {
        summary,
        status: { id: '1', name: 'Open', statusCategory: { key: 'new' } },
        priority: { name: 'High' },
        issuetype: { name: 'Incident' },
        reporter: { accountId: 'u-marcus', displayName: 'Marcus' },
        project: { key: key.split('-')[0] },
        created: '2026-12-15T10:00:00.000Z',
        updated: '2026-12-15T10:05:00.000Z',
        labels: [],
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/rest/api/3/field')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/rest/api/3/myself')) {
        return new Response(JSON.stringify({ accountId: 'acc-alex', displayName: 'Alex' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/rest/servicedeskapi/')) {
        serviceDeskCalls.push(url);
        return new Response('Should not be called', { status: 500 });
      }
      if (url.endsWith('/rest/api/3/search/jql')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { jql?: string };
        const jql = String(body.jql ?? '');
        queriedJqls.push(jql);
        if (jql.includes('project = BROKEN')) {
          return new Response('Bad JQL', { status: 400 });
        }
        return new Response(
          JSON.stringify({
            issues: [makeRaw('ITSD-901', 'Dashboard queue alert')],
            isLast: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alex@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await client.pollUpdates({
      sinceIso: '2026-12-15T10:00:00.000Z',
      scopeMode: 'selected-queues-only',
      watchedProjectKeys: [],
      includePersonal: true,
      watchedQueues: [
        {
          id: 'dash:d1:g1',
          name: 'Incidents Gadget',
          jql: 'project = ITSD AND issuetype = Incident ORDER BY priority DESC',
          sourceKind: 'dashboard-gadget',
        },
        {
          id: 'dash:d1:g2',
          name: 'Broken Gadget',
          jql: 'project = BROKEN',
          sourceKind: 'dashboard-gadget',
        },
      ],
    });

    expect(queriedJqls).toHaveLength(2);
    expect(queriedJqls.some((j) => j.includes('currentUser()'))).toBe(false);
    expect(serviceDeskCalls).toHaveLength(0);
    expect(res.evaluatedQueueIds).toEqual(['dash:d1:g1']);
    expect(res.issues).toHaveLength(1);
    expect(res.issues[0]?.queueIds).toEqual(['dash:d1:g1']);
  });

  it('polls both personal and watched dashboard queues in selected-queues mode and deduplicates queueIds', async () => {
    const queriedJqls: string[] = [];

    const sharedRaw = {
      id: 'ITSD-902',
      key: 'ITSD-902',
      fields: {
        summary: 'Shared item',
        status: { id: '1', name: 'Open', statusCategory: { key: 'new' } },
        priority: { name: 'High' },
        issuetype: { name: 'Incident' },
        assignee: { accountId: 'acc-alex', displayName: 'Alex' },
        reporter: { accountId: 'u-marcus', displayName: 'Marcus' },
        project: { key: 'ITSD' },
        created: '2026-12-15T10:00:00.000Z',
        updated: '2026-12-15T10:05:00.000Z',
        labels: [],
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/rest/api/3/field')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/rest/api/3/myself')) {
        return new Response(JSON.stringify({ accountId: 'acc-alex', displayName: 'Alex' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/rest/api/3/search/jql')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { jql?: string };
        queriedJqls.push(String(body.jql ?? ''));
        return new Response(
          JSON.stringify({
            issues: [sharedRaw],
            isLast: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const client = new JiraCloudClient({
      siteUrl: 'https://acme.atlassian.net',
      email: 'alex@acme.com',
      apiToken: 'token-123',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await client.pollUpdates({
      sinceIso: '2026-12-15T10:00:00.000Z',
      scopeMode: 'selected-queues',
      watchedProjectKeys: [],
      includePersonal: true,
      watchedQueues: [
        {
          id: 'dash:d1:g1',
          name: 'Incidents Gadget',
          jql: 'project = ITSD',
          sourceKind: 'dashboard-gadget',
        },
      ],
    });

    expect(queriedJqls).toHaveLength(2);
    expect(queriedJqls.some((j) => j.includes('currentUser()'))).toBe(true);
    expect(queriedJqls.some((j) => j.includes('(project = ITSD)'))).toBe(true);
    expect(res.evaluatedQueueIds).toEqual(['dash:d1:g1']);
    expect(res.issues).toHaveLength(1);
    expect(res.issues[0]?.queueIds).toEqual(['dash:d1:g1']);
  });
});
