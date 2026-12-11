import { describe, expect, it } from 'vitest';
import type { Issue, IssueComment, ServiceQueue, UserRef } from '../shared/types';
import {
  buildDeltaPollJql,
  buildPersonalDeltaJql,
  buildQueueDeltaJql,
  DEFAULT_LIVE_WATCH,
  detectLiveWatchAlerts,
  normalizeLiveWatch,
  stripOrderBy,
} from './liveWatch';

const NOW = new Date('2026-12-11T15:00:00Z').getTime();
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const alex: UserRef = { accountId: 'u-alex', displayName: 'Alex Rivera' };
const marcus: UserRef = { accountId: 'u-marcus', displayName: 'Marcus Chen' };
const priya: UserRef = { accountId: 'u-priya', displayName: 'Priya Nair' };

const sampleQueues: ServiceQueue[] = [
  {
    id: 'q-all',
    serviceDeskId: 'sd-1',
    name: 'All Open',
    jql: 'project = ITSD AND statusCategory != Done',
    issueCount: 6,
  },
  {
    id: 'q-unassigned',
    serviceDeskId: 'sd-1',
    name: 'Unassigned Triage',
    jql: 'project = ITSD AND assignee is EMPTY AND statusCategory != Done',
    issueCount: 2,
  },
  {
    id: 'q-incidents',
    serviceDeskId: 'sd-1',
    name: 'Active Incidents',
    jql: 'project = ITSD AND issuetype = Incident AND statusCategory != Done',
    issueCount: 2,
  },
];

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: 'iss-1',
    key: 'PLAT-10',
    projectKey: 'PLAT',
    summary: 'Service timeout check',
    descriptionText: '',
    status: { id: '1', name: 'To Do', category: 'todo' },
    priority: 'Medium',
    issueType: 'Task',
    reporter: marcus,
    labels: [],
    created: minsAgo(20),
    updated: minsAgo(2),
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
    ...overrides,
  };
}

describe('JQL helpers for Live Watch', () => {
  it('strips trailing ORDER BY outside quotes and parentheses', () => {
    expect(stripOrderBy('project = ITSD AND status != Done ORDER BY priority DESC, updated DESC')).toBe(
      'project = ITSD AND status != Done'
    );
    expect(stripOrderBy('summary ~ "Order by priority"')).toBe(
      'summary ~ "Order by priority"'
    );
  });

  it('builds personal, queue, and general delta poll JQL queries accurately', () => {
    const since5m = new Date(NOW - 5 * 60_000).toISOString();
    expect(buildPersonalDeltaJql(since5m, NOW)).toBe(
      '(assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser()) AND updated >= "-6m" ORDER BY updated DESC'
    );
    expect(
      buildQueueDeltaJql(
        'project = ITSD AND assignee is EMPTY ORDER BY created ASC',
        since5m,
        NOW
      )
    ).toBe('(project = ITSD AND assignee is EMPTY) AND updated >= "-6m" ORDER BY updated DESC');

    expect(buildDeltaPollJql(new Date(NOW - 30_000).toISOString(), [], NOW)).toBe(
      'updated >= "-2m" ORDER BY updated DESC'
    );
    expect(buildDeltaPollJql(since5m, ['ITSD', 'PLAT'], NOW)).toBe(
      '(project IN ("ITSD", "PLAT") OR assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser()) AND updated >= "-6m" ORDER BY updated DESC'
    );
    expect(buildDeltaPollJql('invalid-date', [], NOW)).toBe(
      'updated >= "-5m" ORDER BY updated DESC'
    );
  });
});

describe('normalizeLiveWatch', () => {
  it('defaults new configs to my-work-only and infers selected-queues when migrating legacy project filters', () => {
    expect(normalizeLiveWatch(undefined)).toEqual(DEFAULT_LIVE_WATCH);
    expect(normalizeLiveWatch(undefined).scopeMode).toBe('my-work-only');
    expect(normalizeLiveWatch({ watchedProjectKeys: ['ITSD'] }).scopeMode).toBe(
      'selected-queues'
    );
    expect(normalizeLiveWatch({ watchedQueueIds: ['q-incidents'] }).scopeMode).toBe(
      'selected-queues'
    );
    expect(normalizeLiveWatch({ intervalSeconds: 3, muted: true }).intervalSeconds).toBe(
      DEFAULT_LIVE_WATCH.intervalSeconds
    );
  });
});

describe('detectLiveWatchAlerts', () => {
  it('silences other-queue unassigned new tickets in my-work-only mode while alerting assigned tickets and @mentions', () => {
    const unassignedOther = makeIssue({
      key: 'ITSD-901',
      projectKey: 'ITSD',
      reporter: marcus,
      assignee: undefined,
    });
    const assignedToMe = makeIssue({
      key: 'ITSD-902',
      projectKey: 'ITSD',
      reporter: marcus,
      assignee: alex,
    });
    const selfCreated = makeIssue({
      key: 'ITSD-903',
      projectKey: 'ITSD',
      reporter: alex,
    });

    const beforeMention = makeIssue({ key: 'HR-5', projectKey: 'HR', reporter: priya });
    const afterMention = makeIssue({
      key: 'HR-5',
      projectKey: 'HR',
      reporter: priya,
      comments: [
        {
          id: 'cmt-m',
          author: marcus,
          bodyText: '@Alex please check this',
          created: minsAgo(0.5),
        },
      ],
    });

    const alerts = detectLiveWatchAlerts(
      [beforeMention],
      [unassignedOther, assignedToMe, selfCreated, afterMention],
      alex,
      { ...DEFAULT_LIVE_WATCH, scopeMode: 'my-work-only' },
      sampleQueues
    );

    expect(alerts.map((a) => `${a.issueKey}:${a.kind}`)).toEqual([
      'HR-5:mention',
      'ITSD-902:assigned-to-me',
    ]);
  });

  it('alerts only for tickets matching selected queues (by queueIds or JQL) or watched projects in selected-queues mode', () => {
    const settings = {
      ...DEFAULT_LIVE_WATCH,
      scopeMode: 'selected-queues' as const,
      watchedQueueIds: ['q-incidents'],
      watchedProjectKeys: ['SEC'],
    };

    const incidentByQueueId = makeIssue({
      key: 'ITSD-101',
      projectKey: 'ITSD',
      issueType: 'Incident',
      queueIds: ['q-all', 'q-incidents'],
    });
    const incidentByJql = makeIssue({
      key: 'ITSD-102',
      projectKey: 'ITSD',
      issueType: 'Incident',
      queueIds: undefined,
    });
    const serviceReqOtherQueue = makeIssue({
      key: 'ITSD-103',
      projectKey: 'ITSD',
      issueType: 'Service Request',
      queueIds: ['q-all', 'q-unassigned'],
    });
    const platUnwatched = makeIssue({
      key: 'PLAT-99',
      projectKey: 'PLAT',
    });
    const secWatchedProject = makeIssue({
      key: 'SEC-50',
      projectKey: 'SEC',
    });

    const alerts = detectLiveWatchAlerts(
      [],
      [incidentByQueueId, incidentByJql, serviceReqOtherQueue, platUnwatched, secWatchedProject],
      alex,
      settings,
      sampleQueues
    );

    expect(alerts.map((a) => a.issueKey)).toEqual(['ITSD-101', 'ITSD-102', 'SEC-50']);
    expect(alerts[0].badge).toBe('Queue · Active Incidents');
    expect(alerts[1].badge).toBe('Queue · Active Incidents');
    expect(alerts[2].badge).toBe('New Ticket');
  });

  it('alerts across all projects only when scopeMode is all-projects', () => {
    const incomingA = makeIssue({ key: 'PLAT-1', projectKey: 'PLAT' });
    const incomingB = makeIssue({ key: 'ITSD-1', projectKey: 'ITSD' });
    const selfCreated = makeIssue({ key: 'PLAT-2', projectKey: 'PLAT', reporter: alex });

    const alerts = detectLiveWatchAlerts(
      [],
      [incomingA, incomingB, selfCreated],
      alex,
      { ...DEFAULT_LIVE_WATCH, scopeMode: 'all-projects' },
      sampleQueues
    );

    expect(alerts.map((a) => a.issueKey)).toEqual(['PLAT-1', 'ITSD-1']);
  });

  it('filters low-priority queue/ticket noise via minPriority while keeping direct @mentions audible', () => {
    const lowTicket = makeIssue({
      key: 'ITSD-201',
      projectKey: 'ITSD',
      priority: 'Low',
      issueType: 'Incident',
      queueIds: ['q-incidents'],
    });
    const highTicket = makeIssue({
      key: 'ITSD-202',
      projectKey: 'ITSD',
      priority: 'High',
      issueType: 'Incident',
      queueIds: ['q-incidents'],
    });
    const lowMentionBefore = makeIssue({
      key: 'PLAT-5',
      priority: 'Low',
      assignee: marcus,
    });
    const lowMentionAfter = makeIssue({
      key: 'PLAT-5',
      priority: 'Low',
      assignee: marcus,
      comments: [
        {
          id: 'cmt-low-ping',
          author: marcus,
          bodyText: '@Alex quick question here',
          created: minsAgo(0.2),
        },
      ],
    });

    const alerts = detectLiveWatchAlerts(
      [lowMentionBefore],
      [lowTicket, highTicket, lowMentionAfter],
      alex,
      {
        ...DEFAULT_LIVE_WATCH,
        scopeMode: 'selected-queues',
        watchedQueueIds: ['q-incidents'],
        minPriority: 'High',
      },
      sampleQueues
    );

    expect(alerts.map((a) => `${a.issueKey}:${a.kind}`)).toEqual([
      'PLAT-5:mention',
      'ITSD-202:new-ticket',
    ]);
  });

  it('alerts when an existing ticket newly enters a watched queue', () => {
    const beforeEnter = makeIssue({
      key: 'ITSD-300',
      projectKey: 'ITSD',
      priority: 'High',
      issueType: 'Service Request',
      assignee: priya,
      queueIds: ['q-all'],
    });
    const afterEnter = makeIssue({
      key: 'ITSD-300',
      projectKey: 'ITSD',
      priority: 'High',
      issueType: 'Incident',
      assignee: priya,
      queueIds: ['q-all', 'q-incidents'],
      updated: minsAgo(0.5),
    });

    const alerts = detectLiveWatchAlerts(
      [beforeEnter],
      [afterEnter],
      alex,
      {
        ...DEFAULT_LIVE_WATCH,
        scopeMode: 'selected-queues',
        watchedQueueIds: ['q-incidents'],
      },
      sampleQueues
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0].badge).toBe('Queue · Active Incidents');
    expect(alerts[0].title).toBe('Entered Active Incidents · ITSD-300');
  });

  it('detects reassignments and personal comments while ignoring self-authored comments', () => {
    const beforeAssign = makeIssue({ key: 'SEC-10', assignee: priya });
    const afterAssign = makeIssue({ key: 'SEC-10', assignee: alex, updated: minsAgo(1) });

    const cExisting: IssueComment = {
      id: 'c1',
      author: priya,
      bodyText: 'Initial check',
      created: minsAgo(15),
    };
    const cMine: IssueComment = {
      id: 'c2',
      author: alex,
      bodyText: 'Looking now',
      created: minsAgo(3),
    };
    const cTeamReply: IssueComment = {
      id: 'c3',
      author: marcus,
      bodyText: 'Attached heap dump logs',
      created: minsAgo(1),
    };
    const beforeComment = makeIssue({
      key: 'PLAT-22',
      assignee: alex,
      comments: [cExisting],
    });
    const afterComment = makeIssue({
      key: 'PLAT-22',
      assignee: alex,
      comments: [cExisting, cMine, cTeamReply],
    });

    const alerts = detectLiveWatchAlerts(
      [beforeAssign, beforeComment],
      [afterAssign, afterComment],
      alex,
      DEFAULT_LIVE_WATCH,
      sampleQueues
    );

    expect(alerts.map((a) => `${a.issueKey}:${a.kind}`)).toEqual([
      'SEC-10:assigned-to-me',
      'PLAT-22:new-comment',
    ]);
  });
});
