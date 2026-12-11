import { describe, expect, it } from 'vitest';
import type {
  AssetObject,
  AssetSchema,
  Issue,
  ServiceDesk,
  ServiceQueue,
} from '../shared/types';
import {
  computeAssetsSidebarBadge,
  computeMyWorkOpenCount,
  computeServiceQueuesBadge,
  formatCompactCount,
  resolveAuthoritativeAssetScopeTotal,
} from './workspaceCounts';

function makeIssue(overrides: Partial<Issue>): Issue {
  return {
    id: '1',
    key: 'SUP-1',
    projectKey: 'SUP',
    issueType: 'Incident',
    summary: 'Sample issue',
    descriptionText: '',
    status: { id: '1', name: 'Open', category: 'todo' },
    priority: 'Medium',
    reporter: { accountId: 'rep-1', displayName: 'Reporter' },
    labels: [],
    created: '2026-12-01T00:00:00Z',
    updated: '2026-12-01T00:00:00Z',
    subtasks: [],
    issueLinks: [],
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    history: [],
    ...overrides,
  };
}

function makeAsset(id: string, status: AssetObject['status'] = 'Operational'): AssetObject {
  return {
    id,
    objectKey: `INF-${id}`,
    label: `Asset ${id}`,
    schemaId: '1',
    objectTypeId: '10',
    objectTypeName: 'Server',
    status,
    criticality: 'Tier 1',
    attributes: [],
    references: [],
    connectedIssueKeys: [],
    updated: '2026-12-01T00:00:00Z',
  };
}

describe('workspaceCounts', () => {
  it('formats large and small counts cleanly', () => {
    expect(formatCompactCount(0)).toBe('0');
    expect(formatCompactCount(23)).toBe('23');
    expect(formatCompactCount(1420)).toBe('1,420');
    expect(formatCompactCount(10000)).toBe('10k');
    expect(formatCompactCount(12450)).toBe('12.5k');
  });

  it('computes open assigned issue count for current user', () => {
    const issues = [
      makeIssue({
        key: 'A-1',
        assignee: { accountId: 'me', displayName: 'Me' },
        status: { id: '1', name: 'To Do', category: 'todo' },
      }),
      makeIssue({
        key: 'A-2',
        assignee: { accountId: 'me', displayName: 'Me' },
        status: { id: '2', name: 'In Progress', category: 'indeterminate' },
      }),
      makeIssue({
        key: 'A-3',
        assignee: { accountId: 'me', displayName: 'Me' },
        status: { id: '3', name: 'Done', category: 'done' },
      }),
      makeIssue({
        key: 'A-4',
        assignee: { accountId: 'other', displayName: 'Other' },
        status: { id: '1', name: 'Open', category: 'todo' },
      }),
    ];

    expect(computeMyWorkOpenCount(issues, 'me')).toBe(2);
  });

  it('computes dynamic Service Queues badge for non-ITSD desks without double-counting overlapping queues', () => {
    const desks: ServiceDesk[] = [
      { id: '10', projectKey: 'HD', projectName: 'Help Desk' },
      { id: '20', projectKey: 'SEC', projectName: 'Security Desk' },
    ];
    const queues: ServiceQueue[] = [
      { id: 'q1', serviceDeskId: '10', name: 'All open', jql: 'resolution = Unresolved', issueCount: 19 },
      { id: 'q2', serviceDeskId: '10', name: 'Unassigned', jql: 'assignee is EMPTY', issueCount: 7 },
      { id: 'q3', serviceDeskId: '20', name: 'Triage', jql: 'status = Open', issueCount: 5 },
      { id: 'q4', serviceDeskId: '20', name: 'Waiting', jql: 'status = Waiting', issueCount: 3 },
    ];

    const fallbackOpen = computeServiceQueuesBadge({
      issues: [makeIssue({ key: 'HD-1', projectKey: 'HD', serviceDeskId: '10' })],
      serviceDesks: desks,
      queues,
      workspaceMode: 'live',
    });
    expect(fallbackOpen.tone).toBe('default');
    expect(fallbackOpen.count).toBe(24); // 19 (All open on HD) + 5 (max queue on SEC), not 19+7+5+3

    const withUrgent = computeServiceQueuesBadge({
      issues: [
        makeIssue({
          key: 'HD-1',
          projectKey: 'HD',
          serviceDeskId: '10',
          approvals: [{ id: 'ap-1', name: 'Access', finalDecision: 'pending', approvers: [], canAnswerApproval: true }],
        }),
        makeIssue({
          key: 'SEC-2',
          projectKey: 'SEC',
          serviceDeskId: '20',
          slas: [
            {
              id: 'sla-1',
              name: 'First response',
              ongoingCycle: { breached: true, paused: false, remainingMillis: -1000, goalMillis: 3600000, elapsedMillis: 3601000 },
            },
          ],
        }),
        makeIssue({
          key: 'HD-9',
          projectKey: 'HD',
          serviceDeskId: '10',
          status: { id: '3', name: 'Resolved', category: 'done' },
          approvals: [{ id: 'ap-2', name: 'Old', finalDecision: 'pending', approvers: [], canAnswerApproval: false }],
        }),
      ],
      serviceDesks: desks,
      queues,
      workspaceMode: 'live',
    });
    expect(withUrgent.tone).toBe('alert');
    expect(withUrgent.count).toBe(2);
  });

  it('uses total schema/asset count instead of degraded subset for Assets sidebar badge', () => {
    const schemas: AssetSchema[] = [
      { id: '1', name: 'IT Infra', key: 'INF', objectCount: 185 },
      { id: '2', name: 'Endpoints', key: 'END', objectCount: 415 },
    ];
    const pageObjects = [
      makeAsset('1', 'Degraded'),
      makeAsset('2', 'Degraded'),
      makeAsset('3', 'Operational'),
    ];

    const liveBadge = computeAssetsSidebarBadge({
      assetSchemas: schemas,
      assetObjects: pageObjects,
      assetsTotalCount: 185,
      workspaceMode: 'live',
    });
    expect(liveBadge.count).toBe(600);
    expect(liveBadge.degradedCount).toBe(2);
    expect(liveBadge.tone).toBe('default');

    const demoBadge = computeAssetsSidebarBadge({
      assetSchemas: schemas,
      assetObjects: pageObjects,
      assetsTotalCount: 999,
      workspaceMode: 'demo',
    });
    expect(demoBadge.count).toBe(3);
  });

  it('resolves authoritative asset scope total without ever under-reporting displayed items', () => {
    // All Objects in schema when query total is unavailable -> uses schema objectCount
    expect(
      resolveAuthoritativeAssetScopeTotal({
        workspaceMode: 'live',
        isSearchActive: false,
        assetsTotalCount: 0,
        displayedCount: 42,
        selectedTypeObjectCount: undefined,
        currentSchemaObjectCount: 150,
      })
    ).toBe(150);

    // Selected ObjectType with stale 0 count does not inherit schema total and never drops below displayed
    expect(
      resolveAuthoritativeAssetScopeTotal({
        workspaceMode: 'live',
        isSearchActive: false,
        assetsTotalCount: 0,
        displayedCount: 42,
        selectedTypeObjectCount: 0,
        currentSchemaObjectCount: 150,
      })
    ).toBe(42);

    expect(
      resolveAuthoritativeAssetScopeTotal({
        workspaceMode: 'live',
        isSearchActive: false,
        assetsTotalCount: 120,
        displayedCount: 100,
        selectedTypeObjectCount: 5,
        currentSchemaObjectCount: 500,
      })
    ).toBe(120);

    expect(
      resolveAuthoritativeAssetScopeTotal({
        workspaceMode: 'live',
        isSearchActive: true,
        assetsTotalCount: 0,
        displayedCount: 14,
      })
    ).toBe(14);

    expect(
      resolveAuthoritativeAssetScopeTotal({
        workspaceMode: 'demo',
        isSearchActive: false,
        assetsTotalCount: 999,
        displayedCount: 11,
      })
    ).toBe(11);
  });
});
