import { describe, expect, it } from 'vitest';
import type { Issue, Sprint, UserRef } from '../shared/types';
import {
  buildSlaAnalytics,
  buildSprintBurndownSeries,
  buildThroughputSeries,
} from './dashboardAnalytics';

const USER_1: UserRef = { accountId: 'u-1', displayName: 'Alice Chen' };

function makeIssue(overrides: Partial<Issue>): Issue {
  return {
    id: overrides.id ?? '1',
    key: overrides.key ?? 'ENG-1',
    projectKey: overrides.projectKey ?? 'ENG',
    summary: overrides.summary ?? 'Sample issue',
    descriptionText: '',
    status: overrides.status ?? { id: '1', name: 'To Do', category: 'todo' },
    priority: overrides.priority ?? 'Medium',
    issueType: overrides.issueType ?? 'Story',
    reporter: USER_1,
    labels: [],
    created: overrides.created ?? '2026-12-01T10:00:00Z',
    updated: overrides.updated ?? '2026-12-02T10:00:00Z',
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
    ...overrides,
  };
}

describe('buildSprintBurndownSeries', () => {
  it('computes real daily ideal and actual burndown points and leaves future days null', () => {
    const sprint: Sprint = {
      id: 'sp-1',
      name: 'Sprint 42',
      state: 'active',
      startDate: '2026-12-01T00:00:00Z',
      endDate: '2026-12-05T00:00:00Z',
      boardId: 'b-1',
    };
    const issues: Issue[] = [
      makeIssue({
        key: 'ENG-1',
        sprintId: 'sp-1',
        storyPoints: 5,
        status: { id: '3', name: 'Done', category: 'done' },
        resolutionDate: '2026-12-02T14:00:00Z',
      }),
      makeIssue({
        key: 'ENG-2',
        sprintId: 'sp-1',
        storyPoints: 3,
        status: { id: '2', name: 'In Progress', category: 'indeterminate' },
      }),
    ];

    const nowMs = Date.parse('2026-12-03T12:00:00Z');
    const result = buildSprintBurndownSeries(sprint, issues, nowMs);

    expect(result.hasRealSchedule).toBe(true);
    expect(result.unit).toBe('pts');
    expect(result.totalPoints).toBe(8);
    expect(result.completedPoints).toBe(5);
    expect(result.remainingPoints).toBe(3);
    expect(result.sprintPct).toBe(63);
    expect(result.points).toHaveLength(5);

    expect(result.points[0]).toMatchObject({ dateKey: '2026-12-01', ideal: 8, actual: 8 });
    expect(result.points[1]).toMatchObject({ dateKey: '2026-12-02', ideal: 6, actual: 3 });
    expect(result.points[2]).toMatchObject({ dateKey: '2026-12-03', ideal: 4, actual: 3 });
    expect(result.points[3].actual).toBeNull();
    expect(result.points[4].actual).toBeNull();
  });

  it('evaluates closed sprint through end date and falls back to issue counts when no story points exist', () => {
    const sprint: Sprint = {
      id: 'sp-2',
      name: 'Sprint 41',
      state: 'closed',
      startDate: '2026-12-01T00:00:00Z',
      endDate: '2026-12-03T00:00:00Z',
      boardId: 'b-1',
    };
    const issues: Issue[] = [
      makeIssue({
        key: 'ENG-10',
        sprintId: 'sp-2',
        status: { id: '3', name: 'Done', category: 'done' },
        resolutionDate: '2026-12-02T09:00:00Z',
      }),
      makeIssue({
        key: 'ENG-11',
        sprintId: 'sp-2',
        status: { id: '3', name: 'Done', category: 'done' },
        updated: '2026-12-03T11:00:00Z',
      }),
    ];

    const result = buildSprintBurndownSeries(
      sprint,
      issues,
      Date.parse('2026-12-01T12:00:00Z')
    );

    expect(result.unit).toBe('issues');
    expect(result.totalPoints).toBe(2);
    expect(result.completedPoints).toBe(2);
    expect(result.points.map((p) => p.actual)).toEqual([2, 1, 0]);
  });
});

describe('buildThroughputSeries', () => {
  it('zero-fills continuous window and buckets resolved issues by resolutionDate or updated rather than created', () => {
    const issues: Issue[] = [
      makeIssue({
        key: 'ENG-1',
        created: '2026-12-01T09:00:00Z',
        updated: '2026-12-10T10:00:00Z',
        resolutionDate: '2026-12-04T16:00:00Z',
        status: { id: '3', name: 'Done', category: 'done' },
      }),
      makeIssue({
        key: 'ENG-2',
        created: '2026-12-04T08:00:00Z',
        updated: '2026-12-05T11:00:00Z',
        status: { id: '2', name: 'In Progress', category: 'indeterminate' },
      }),
    ];

    const series = buildThroughputSeries(issues, 5, Date.parse('2026-12-05T15:00:00Z'));
    expect(series).toHaveLength(5);
    expect(series[0]).toMatchObject({ dateKey: '2026-12-01', created: 1, resolved: 0 });
    expect(series[3]).toMatchObject({ dateKey: '2026-12-04', created: 1, resolved: 1 });
    expect(series[4]).toMatchObject({ dateKey: '2026-12-05', created: 0, resolved: 0 });
  });
});

describe('buildSlaAnalytics', () => {
  it('computes compliance, per-metric attainment, and orders open breached items first', () => {
    const issues: Issue[] = [
      makeIssue({
        key: 'ITSD-1',
        status: { id: '2', name: 'In Progress', category: 'indeterminate' },
        slas: [
          {
            id: 's1',
            name: 'Time to resolution',
            ongoingCycle: {
              breached: false,
              paused: false,
              remainingMillis: 30 * 60000,
              goalMillis: 120 * 60000,
              elapsedMillis: 90 * 60000,
            },
          },
        ],
      }),
      makeIssue({
        key: 'ITSD-2',
        status: { id: '2', name: 'Investigating', category: 'indeterminate' },
        slas: [
          {
            id: 's2',
            name: 'Time to resolution',
            ongoingCycle: {
              breached: true,
              paused: false,
              remainingMillis: -15 * 60000,
              goalMillis: 60 * 60000,
              elapsedMillis: 75 * 60000,
            },
          },
        ],
      }),
    ];

    const summary = buildSlaAnalytics(issues);
    expect(summary.trackedIssueCount).toBe(2);
    expect(summary.breachedIssueCount).toBe(1);
    expect(summary.compliancePct).toBe(50);
    expect(summary.metrics[0]).toMatchObject({
      name: 'Time to resolution',
      met: 1,
      breached: 1,
      compliancePct: 50,
    });
    expect(summary.atRiskIssues.map((i) => i.key)).toEqual(['ITSD-2', 'ITSD-1']);
  });
});
