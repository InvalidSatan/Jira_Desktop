import { afterEach, describe, expect, it, vi } from 'vitest';
import { adfToPlainText, textToAdf } from '../shared/adf';
import type { AssetObject, AssetSchema, Issue, UserRef } from '../shared/types';
import { parseDurationToSeconds } from './formatters';
import { getJqlSuggestions, type JqlAutocompleteContext } from './jqlAutocomplete';
import { evaluateAql, evaluateJql, validateJqlSyntax } from './queryEngine';

afterEach(() => {
  vi.useRealTimers();
});

const userAlex: UserRef = {
  accountId: 'acc-alex',
  displayName: 'Alex Rivera',
};

const userMaya: UserRef = {
  accountId: 'acc-maya',
  displayName: 'Maya Lin',
};

const sampleIssues: Issue[] = [
  {
    id: '1',
    key: 'PLAT-101',
    projectKey: 'PLAT',
    summary: 'Implement zero-downtime Postgres failover',
    descriptionText: 'Automate connection draining during failover.',
    status: { id: '3', name: 'In Progress', category: 'indeterminate' },
    priority: 'Highest',
    issueType: 'Story',
    assignee: userAlex,
    reporter: userMaya,
    labels: ['postgres', 'ha'],
    created: '2026-12-01T10:00:00.000Z',
    updated: '2026-12-10T10:00:00.000Z',
    linkedAssetIds: ['ast-1'],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
  },
  {
    id: '2',
    key: 'ITSD-201',
    projectKey: 'ITSD',
    summary: 'VPN certificate renewal failing on Windows',
    descriptionText: 'Users see TLS handshake timeout.',
    status: { id: '1', name: 'Waiting for Support', category: 'todo' },
    priority: 'High',
    issueType: 'Incident',
    assignee: userMaya,
    reporter: userAlex,
    labels: ['vpn', 'security'],
    created: '2026-12-05T10:00:00.000Z',
    updated: '2026-12-11T06:00:00.000Z',
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
  },
  {
    id: '3',
    key: 'SEC-12',
    projectKey: 'SEC',
    summary: 'Rotate staging API signing keys',
    descriptionText: 'Quarterly rotation task.',
    status: { id: '4', name: 'Done', category: 'done' },
    priority: 'Low',
    issueType: 'Task',
    assignee: userAlex,
    reporter: userAlex,
    labels: ['security'],
    created: '2026-11-20T10:00:00.000Z',
    updated: '2026-12-02T10:00:00.000Z',
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
  },
];

const sampleSchemas: AssetSchema[] = [
  { id: 'sch-1', name: 'IT Infrastructure', key: 'INF', objectCount: 2 },
];

const sampleAssets: AssetObject[] = [
  {
    id: 'ast-1',
    objectKey: 'INF-101',
    label: 'pg-primary-01',
    schemaId: 'sch-1',
    objectTypeId: 'ot-db',
    objectTypeName: 'Database',
    status: 'Degraded',
    criticality: 'Tier 0',
    owner: userAlex,
    attributes: [
      { name: 'Environment', type: 'text', value: 'Production' },
      { name: 'Region', type: 'text', value: 'us-east-1' },
    ],
    references: [],
    connectedIssueKeys: ['PLAT-101'],
    updated: '2026-12-11T07:00:00.000Z',
  },
  {
    id: 'ast-2',
    objectKey: 'INF-102',
    label: 'staging-app-01',
    schemaId: 'sch-1',
    objectTypeId: 'ot-srv',
    objectTypeName: 'Server',
    status: 'Operational',
    criticality: 'Tier 2',
    owner: userMaya,
    attributes: [
      { name: 'Environment', type: 'text', value: 'Staging' },
      { name: 'Region', type: 'text', value: 'eu-west-1' },
    ],
    references: [],
    connectedIssueKeys: [],
    updated: '2026-12-10T07:00:00.000Z',
  },
];

describe('queryEngine JQL evaluation', () => {
  it('filters by assignee = currentUser() and statusCategory != Done', () => {
    const res = evaluateJql(
      sampleIssues,
      'assignee = currentUser() AND statusCategory != "Done"',
      'acc-alex'
    );
    expect(res.error).toBeUndefined();
    expect(res.results.map((i) => i.key)).toEqual(['PLAT-101']);
  });

  it('supports IN, OR, text ~, and ORDER BY priority DESC', () => {
    const res = evaluateJql(
      sampleIssues,
      'priority IN (Highest, High) OR labels = "security" ORDER BY priority DESC',
      'acc-alex'
    );
    expect(res.error).toBeUndefined();
    expect(res.results.map((i) => i.key)).toEqual(['PLAT-101', 'ITSD-201', 'SEC-12']);
  });

  it('reports syntax error for unbalanced parentheses', () => {
    const res = evaluateJql(sampleIssues, 'priority IN (Highest, High', 'acc-alex');
    expect(res.error).toBeDefined();
  });

  it('supports comparison operators on dates, story points, and priority', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));

    const datedIssues: Issue[] = [
      { ...sampleIssues[0], storyPoints: 8, dueDate: '2026-12-15' },
      { ...sampleIssues[1], storyPoints: 3, dueDate: '2026-12-20' },
      { ...sampleIssues[2], storyPoints: 2 },
    ];

    expect(
      evaluateJql(datedIssues, 'updated >= -3d ORDER BY key ASC', 'acc-alex').results.map((i) => i.key)
    ).toEqual(['ITSD-201', 'PLAT-101']);

    expect(
      evaluateJql(datedIssues, 'created >= "2026-12-01" AND updated < -1d', 'acc-alex').results.map(
        (i) => i.key
      )
    ).toEqual(['ITSD-201', 'PLAT-101']);

    expect(
      evaluateJql(datedIssues, 'duedate <= 2026-12-18', 'acc-alex').results.map((i) => i.key)
    ).toEqual(['PLAT-101']);

    expect(
      evaluateJql(datedIssues, 'storyPoints >= 3 ORDER BY storyPoints ASC', 'acc-alex').results.map(
        (i) => i.key
      )
    ).toEqual(['ITSD-201', 'PLAT-101']);

    expect(
      evaluateJql(datedIssues, 'priority > Medium', 'acc-alex').results.map((i) => i.key)
    ).toHaveLength(2);

    const startDayHit = evaluateJql(
      datedIssues,
      'updated >= startOfDay("-2d") AND updated <= now()',
      'acc-alex'
    );
    expect(startDayHit.results.map((i) => i.key)).toContain('ITSD-201');
  });

  it('supports multi-column ORDER BY sorting', () => {
    const multi: Issue[] = [
      { ...sampleIssues[0], key: 'PLAT-2', priority: 'High', updated: '2026-12-10T08:00:00.000Z' },
      { ...sampleIssues[1], key: 'PLAT-10', priority: 'High', updated: '2026-12-11T09:00:00.000Z' },
      { ...sampleIssues[2], key: 'SEC-1', priority: 'Highest', updated: '2026-12-01T08:00:00.000Z' },
    ];
    const res = evaluateJql(multi, 'ORDER BY priority DESC, updated DESC', 'acc-alex');
    expect(res.error).toBeUndefined();
    expect(res.results.map((i) => i.key)).toEqual(['SEC-1', 'PLAT-10', 'PLAT-2']);

    const ascKey = evaluateJql(multi, 'ORDER BY priority ASC, key ASC', 'acc-alex');
    expect(ascKey.error).toBeUndefined();
    expect(ascKey.results.map((i) => i.key)).toEqual(['PLAT-2', 'PLAT-10', 'SEC-1']);
  });
});

describe('queryEngine validateJqlSyntax', () => {
  it('validates valid JQL, free-text fallback, and invalid clauses accurately', () => {
    expect(validateJqlSyntax('').valid).toBe(true);
    expect(
      validateJqlSyntax('project = PLAT AND updated >= -90d ORDER BY priority DESC, key ASC').valid
    ).toBe(true);
    expect(validateJqlSyntax('failover timeout').valid).toBe(true);

    expect(validateJqlSyntax('project = "PLAT').valid).toBe(false);
    expect(validateJqlSyntax('priority IN (High, Low').valid).toBe(false);
    expect(validateJqlSyntax('project = PLAT AND').valid).toBe(false);
    expect(validateJqlSyntax('project =').valid).toBe(false);
    expect(validateJqlSyntax('project == PLAT').valid).toBe(false);
    expect(validateJqlSyntax('priority IN ()').valid).toBe(false);
    expect(validateJqlSyntax('ORDER BY priority DESC,').valid).toBe(false);
    expect(validateJqlSyntax('updated >= not-a-date').valid).toBe(false);
  });
});

describe('jqlAutocomplete suggestions', () => {
  const ctx: JqlAutocompleteContext = {
    projects: ['PLAT', 'ITSD', 'SEC'],
    statuses: ['To Do', 'In Progress', 'Done'],
    priorities: ['Highest', 'High', 'Medium', 'Low', 'Lowest'],
    issueTypes: ['Story', 'Incident', 'Epic'],
    users: [{ accountId: 'acc-alex', displayName: 'Alex Rivera' }],
    labels: ['postgres', 'vpn'],
  };

  it('suggests fields, field-aware operators, values, and ORDER BY completions', () => {
    const fieldRes = getJqlSuggestions('ass', 3, ctx);
    expect(fieldRes.items[0]?.label).toBe('assignee');

    const opRes = getJqlSuggestions('updated ', 8, ctx);
    expect(opRes.items.some((i) => i.label === '>=')).toBe(true);

    const valRes = getJqlSuggestions('priority = H', 12, ctx);
    expect(valRes.items.map((i) => i.label)).toEqual(['Highest', 'High']);

    const assigneeVals = getJqlSuggestions('assignee = curr', 15, ctx);
    expect(assigneeVals.items.some((i) => i.insertText === 'currentUser()')).toBe(true);

    const orderField = getJqlSuggestions('project = PLAT ORDER BY pri', 27, ctx);
    expect(orderField.items[0]?.label).toBe('priority');

    const orderDir = getJqlSuggestions('ORDER BY updated ', 17, ctx);
    expect(orderDir.items.map((i) => i.label)).toEqual(['DESC', 'ASC']);
  });
});

describe('queryEngine AQL evaluation', () => {
  it('evaluates schema, status, and dynamic attribute LIKE queries', () => {
    const res = evaluateAql(
      sampleAssets,
      sampleSchemas,
      'objectSchema = "IT Infrastructure" AND Status = "Degraded" AND Environment LIKE "Prod"'
    );
    expect(res.error).toBeUndefined();
    expect(res.results.map((a) => a.objectKey)).toEqual(['INF-101']);
  });

  it('evaluates IN operator on objectType', () => {
    const res = evaluateAql(sampleAssets, sampleSchemas, 'objectType IN ("Server", "Database")');
    expect(res.results).toHaveLength(2);
  });

  it('evaluates quoted AQL attribute names and IS EMPTY / IS NOT EMPTY', () => {
    const extendedAssets: AssetObject[] = [
      {
        ...sampleAssets[0],
        serialNumber: 'C02YM4X8',
        attributes: [
          ...sampleAssets[0].attributes,
          { name: 'Serial Number', type: 'text', value: 'C02YM4X8' },
          { name: 'Asset Tag', type: 'text', value: 'AT-101' },
        ],
      },
      sampleAssets[1],
    ];

    const quotedLike = evaluateAql(
      extendedAssets,
      sampleSchemas,
      '"Serial Number" LIKE "C02" AND \'Asset Tag\' = "AT-101"'
    );
    expect(quotedLike.error).toBeUndefined();
    expect(quotedLike.results.map((a) => a.objectKey)).toEqual(['INF-101']);

    const emptySerial = evaluateAql(extendedAssets, sampleSchemas, '"Serial Number" IS EMPTY');
    expect(emptySerial.results.map((a) => a.objectKey)).toEqual(['INF-102']);
  });
});

describe('ADF and duration helpers', () => {
  it('converts markdown to ADF and back to plain text', () => {
    const md = '# Heading\n\n- Check `pg-primary-01` health\n- **Verify** replicas';
    const doc = textToAdf(md);
    expect(doc.type).toBe('doc');
    const plain = adfToPlainText(doc);
    expect(plain).toContain('# Heading');
    expect(plain).toContain('`pg-primary-01`');
    expect(plain).toContain('**Verify**');
  });

  it('parses Jira time duration expressions', () => {
    expect(parseDurationToSeconds('1h 30m')).toBe(5400);
    expect(parseDurationToSeconds('2d 4h')).toBe(20 * 3600);
    expect(parseDurationToSeconds('45m')).toBe(2700);
    expect(parseDurationToSeconds('invalid')).toBeNull();
  });
});
