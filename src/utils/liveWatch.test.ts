import { describe, expect, it } from 'vitest';
import type {
  ImportedDashboard,
  Issue,
  IssueComment,
  ServiceQueue,
  UserRef,
} from '../shared/types';
import {
  buildDeltaPollJql,
  buildLiveWatchBaselineIssues,
  buildPersonalDeltaJql,
  buildQueueDeltaJql,
  DEFAULT_LIVE_WATCH,
  detectLiveWatchAlerts,
  formatLiveWatchScopeLabel,
  getWatchableDashboardQueues,
  isLocallyEvaluableJql,
  issueMatchesNotificationSource,
  makeDashboardGadgetWatchId,
  normalizeLiveWatch,
  parseDashboardGadgetWatchId,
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
    expect(stripOrderBy('ORDER BY updated DESC')).toBe('');
    expect(stripOrderBy('(project = ITSD)ORDER BY created DESC')).toBe('(project = ITSD)');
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
    expect(
      normalizeLiveWatch({
        scopeMode: 'selected-queues-only',
        watchedDashboardGadgetIds: ['dash:d1:g1', 'dash:d1:g1', ''],
        watchedQueueIds: ['q-1', 'q-1'],
        watchedProjectKeys: ['ITSD', 'ITSD'],
      })
    ).toEqual({
      ...DEFAULT_LIVE_WATCH,
      scopeMode: 'selected-queues-only',
      watchedDashboardGadgetIds: ['dash:d1:g1'],
      watchedQueueIds: ['q-1'],
      watchedProjectKeys: ['ITSD'],
    });
    expect(
      normalizeLiveWatch({ watchedDashboardGadgetIds: ['dash:d1:g1'] }).scopeMode
    ).toBe('selected-queues');
  });

  it('round-trips dashboard gadget watch IDs and rejects malformed values', () => {
    const watchId = makeDashboardGadgetWatchId('dash:100', 'gadget/1');
    expect(parseDashboardGadgetWatchId(watchId)).toEqual({
      dashboardId: 'dash:100',
      gadgetId: 'gadget/1',
    });
    expect(parseDashboardGadgetWatchId('q-incidents')).toBeNull();
    expect(parseDashboardGadgetWatchId('dash::g1')).toBeNull();
    expect(parseDashboardGadgetWatchId('dash:d1:')).toBeNull();
    expect(parseDashboardGadgetWatchId('dash:%E0%A4%A:g1')).toBeNull();
  });

  it('validates whether JQL can be safely evaluated locally', () => {
    expect(
      isLocallyEvaluableJql(
        'project IN ("ITSD", "PLAT") AND statusCategory != Done AND assignee = currentUser() ORDER BY updated DESC'
      )
    ).toBe(true);
    expect(isLocallyEvaluableJql('summary ~ "customfield_10200 = membersOf(sre)"')).toBe(true);
    expect(isLocallyEvaluableJql('updated >= startOfDay("-2d")')).toBe(true);

    expect(isLocallyEvaluableJql('cf[10200] = "Tier 1"')).toBe(false);
    expect(isLocallyEvaluableJql('customfield_10200 != "Tier 1"')).toBe(false);
    expect(isLocallyEvaluableJql('"Request Type" = "VPN Access"')).toBe(false);
    expect(isLocallyEvaluableJql('assignee in membersOf("sre-oncall")')).toBe(false);
    expect(isLocallyEvaluableJql('status WAS "In Progress"')).toBe(false);
    expect(isLocallyEvaluableJql('assignee CHANGED')).toBe(false);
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

  it('filters strictly to selected imported dashboard queues in selected-queues-only mode (nothing else)', () => {
    const dashId = 'dash-ops';
    const watchIncidents = makeDashboardGadgetWatchId(dashId, 'g-inc');
    const watchAllOps = makeDashboardGadgetWatchId(dashId, 'g-other');

    const importedDashboards: ImportedDashboard[] = [
      {
        id: dashId,
        name: 'Ops Command Dashboard',
        importedAt: minsAgo(30),
        gadgets: [
          {
            id: 'g-inc',
            title: 'Sev-1 Incidents',
            kind: 'filter-results',
            position: { column: 0, row: 0 },
            resolvedJql: 'project = ITSD AND issuetype = Incident ORDER BY updated DESC',
            issues: [],
            totalCount: 0,
          },
          {
            id: 'g-other',
            title: 'Unwatched Backlog',
            kind: 'filter-results',
            position: { column: 1, row: 0 },
            resolvedJql: 'project = PLAT ORDER BY updated DESC',
            issues: [],
            totalCount: 0,
          },
        ],
      },
    ];

    const matchingDashIncident = makeIssue({
      key: 'ITSD-401',
      projectKey: 'ITSD',
      issueType: 'Incident',
      priority: 'High',
      reporter: marcus,
    });
    const otherDashTicket = makeIssue({
      key: 'PLAT-401',
      projectKey: 'PLAT',
      issueType: 'Bug',
      priority: 'Highest',
      reporter: marcus,
    });
    const outsideAssignedToMe = makeIssue({
      key: 'HR-101',
      projectKey: 'HR',
      assignee: alex,
      reporter: priya,
    });
    const outsideMentionBefore = makeIssue({
      key: 'FIN-12',
      projectKey: 'FIN',
      assignee: priya,
    });
    const outsideMentionAfter = makeIssue({
      key: 'FIN-12',
      projectKey: 'FIN',
      assignee: priya,
      comments: [
        {
          id: 'c-out',
          author: marcus,
          bodyText: '@Alex ping outside queue',
          created: minsAgo(0.2),
        },
      ],
    });
    const insideMentionBefore = makeIssue({
      key: 'ITSD-402',
      projectKey: 'ITSD',
      issueType: 'Incident',
      assignee: alex,
    });
    const insideMentionAfter = makeIssue({
      key: 'ITSD-402',
      projectKey: 'ITSD',
      issueType: 'Incident',
      assignee: alex,
      comments: [
        {
          id: 'c-in',
          author: marcus,
          bodyText: '@Alex check Sev-1 incident',
          created: minsAgo(0.1),
        },
      ],
    });

    const alerts = detectLiveWatchAlerts(
      [outsideMentionBefore, insideMentionBefore],
      [
        matchingDashIncident,
        otherDashTicket,
        outsideAssignedToMe,
        outsideMentionAfter,
        insideMentionAfter,
      ],
      alex,
      {
        ...DEFAULT_LIVE_WATCH,
        scopeMode: 'selected-queues-only',
        watchedDashboardGadgetIds: [watchIncidents],
      },
      sampleQueues,
      { importedDashboards }
    );

    expect(watchAllOps).toBe('dash:dash-ops:g-other');
    expect(alerts.map((a) => `${a.issueKey}:${a.kind}`)).toEqual([
      'ITSD-402:mention',
      'ITSD-401:new-ticket',
    ]);
    expect(alerts[1]?.badge).toBe('Dashboard · Sev-1 Incidents');
    expect(alerts[1]?.title).toBe('New in Sev-1 Incidents · ITSD-401');
  });

  it('respects serverEvaluatedQueueIds for custom-field dashboard gadgets and prevents baseline false alerts', () => {
    const dashId = 'dash-cf';
    const watchCf = makeDashboardGadgetWatchId(dashId, 'g-cf');
    const existingInDash = makeIssue({
      key: 'ITSD-500',
      projectKey: 'ITSD',
      priority: 'High',
      reporter: marcus,
    });
    const unrelatedOther = makeIssue({
      key: 'PLAT-501',
      projectKey: 'PLAT',
      priority: 'High',
      reporter: marcus,
    });
    const newlyEnteredCf = makeIssue({
      key: 'ITSD-502',
      projectKey: 'ITSD',
      priority: 'High',
      reporter: marcus,
      queueIds: [watchCf],
      updated: minsAgo(0.3),
    });
    const existingPrevUnmarked = makeIssue({
      key: 'ITSD-502',
      projectKey: 'ITSD',
      priority: 'High',
      reporter: marcus,
      updated: minsAgo(10),
    });

    const importedDashboards: ImportedDashboard[] = [
      {
        id: dashId,
        name: 'Custom Field Dashboard',
        importedAt: minsAgo(10),
        gadgets: [
          {
            id: 'g-cf',
            title: 'Tier-1 Queue',
            kind: 'filter-results',
            position: { column: 0, row: 0 },
            resolvedJql: 'customfield_10200 != "Tier 3"',
            issues: [existingInDash],
            totalCount: 1,
          },
        ],
      },
    ];

    // Baseline seeding adds existingInDash (even if not in stateIssues) so an update on it doesn't fire New/Entered
    const baseline = buildLiveWatchBaselineIssues(
      [existingPrevUnmarked],
      importedDashboards,
      [watchCf]
    );

    const alerts = detectLiveWatchAlerts(
      baseline,
      [
        { ...existingInDash, summary: 'Updated existing item', updated: minsAgo(0.5) },
        unrelatedOther,
        newlyEnteredCf,
      ],
      alex,
      {
        ...DEFAULT_LIVE_WATCH,
        scopeMode: 'selected-queues-only',
        watchedDashboardGadgetIds: [watchCf],
      },
      sampleQueues,
      {
        importedDashboards,
        serverEvaluatedQueueIds: [watchCf],
      }
    );

    expect(alerts.map((a) => `${a.issueKey}:${a.title}`)).toEqual([
      'ITSD-502:Entered Tier-1 Queue · ITSD-502',
    ]);
    expect(alerts[0]?.badge).toBe('Dashboard · Tier-1 Queue');
  });

  it('matches notification sources across watched, queue, and dashboard gadget filters and formats scope labels', () => {
    const importedDashboards: ImportedDashboard[] = [
      {
        id: 'd1',
        name: 'SRE Ops',
        importedAt: minsAgo(5),
        gadgets: [
          {
            id: 'g1',
            title: 'VIP Custom Queue',
            kind: 'filter-results',
            position: { column: 0, row: 0 },
            resolvedJql: 'customfield_10200 = "VIP"',
            issues: [makeIssue({ key: 'ITSD-701', projectKey: 'ITSD' })],
            totalCount: 1,
          },
          {
            id: 'g2',
            title: 'No JQL Text',
            kind: 'text',
            position: { column: 1, row: 0 },
            issues: [],
            totalCount: 0,
          },
        ],
      },
    ];
    const dashQueues = getWatchableDashboardQueues(importedDashboards);
    expect(dashQueues).toHaveLength(1);

    const settings = {
      ...DEFAULT_LIVE_WATCH,
      scopeMode: 'selected-queues-only' as const,
      watchedDashboardGadgetIds: [dashQueues[0]!.watchId],
      watchedQueueIds: ['q-incidents'],
    };

    const vipIssue = makeIssue({ key: 'ITSD-701', projectKey: 'ITSD', issueType: 'Service Request' });
    const incidentIssue = makeIssue({ key: 'ITSD-702', projectKey: 'ITSD', issueType: 'Incident' });
    const platIssue = makeIssue({ key: 'PLAT-703', projectKey: 'PLAT' });

    expect(
      issueMatchesNotificationSource(vipIssue, 'all', settings, sampleQueues, dashQueues, alex.accountId)
    ).toBe(true);
    expect(
      issueMatchesNotificationSource(vipIssue, 'watched', settings, sampleQueues, dashQueues, alex.accountId)
    ).toBe(true);
    expect(
      issueMatchesNotificationSource(
        vipIssue,
        dashQueues[0]!.watchId,
        settings,
        sampleQueues,
        dashQueues,
        alex.accountId
      )
    ).toBe(true);
    expect(
      issueMatchesNotificationSource(
        incidentIssue,
        'queue:q-incidents',
        settings,
        sampleQueues,
        dashQueues,
        alex.accountId
      )
    ).toBe(true);
    expect(
      issueMatchesNotificationSource(
        platIssue,
        'watched',
        settings,
        sampleQueues,
        dashQueues,
        alex.accountId
      )
    ).toBe(false);

    expect(formatLiveWatchScopeLabel(DEFAULT_LIVE_WATCH, sampleQueues, importedDashboards)).toBe(
      'My Work Only'
    );
    expect(
      formatLiveWatchScopeLabel(
        { ...DEFAULT_LIVE_WATCH, scopeMode: 'all-projects' },
        sampleQueues,
        importedDashboards
      )
    ).toBe('All Projects');
    expect(
      formatLiveWatchScopeLabel(
        {
          ...DEFAULT_LIVE_WATCH,
          scopeMode: 'selected-queues-only',
          watchedDashboardGadgetIds: [dashQueues[0]!.watchId],
        },
        sampleQueues,
        importedDashboards
      )
    ).toBe('1 dashboard queue only');
    expect(
      formatLiveWatchScopeLabel(
        {
          ...DEFAULT_LIVE_WATCH,
          scopeMode: 'selected-queues',
          watchedDashboardGadgetIds: [dashQueues[0]!.watchId],
          watchedQueueIds: ['q-incidents'],
        },
        sampleQueues,
        importedDashboards
      )
    ).toBe('1D + 1Q + My Work');
  });
});
