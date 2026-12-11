import { describe, expect, it } from 'vitest';
import { adfToPlainText, textToAdf } from '../shared/adf';
import type { AssetObject, AssetSchema, Issue, UserRef } from '../shared/types';
import { parseDurationToSeconds } from './formatters';
import { evaluateAql, evaluateJql } from './queryEngine';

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
