import { describe, expect, it } from 'vitest';
import type { Issue, IssueComment, UserRef } from '../shared/types';
import {
  buildDeltaPollJql,
  DEFAULT_LIVE_WATCH,
  detectLiveWatchAlerts,
  normalizeLiveWatch,
} from './liveWatch';

const NOW = new Date('2026-12-11T15:00:00Z').getTime();
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const alex: UserRef = { accountId: 'u-alex', displayName: 'Alex Rivera' };
const marcus: UserRef = { accountId: 'u-marcus', displayName: 'Marcus Chen' };
const priya: UserRef = { accountId: 'u-priya', displayName: 'Priya Nair' };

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

describe('buildDeltaPollJql', () => {
  it('builds compact relative JQL with minimum 2m and max 60m bounds', () => {
    expect(buildDeltaPollJql(new Date(NOW - 30_000).toISOString(), [], NOW)).toBe(
      'updated >= "-2m" ORDER BY updated DESC'
    );
    expect(buildDeltaPollJql(new Date(NOW - 10 * 60_000).toISOString(), [], NOW)).toBe(
      'updated >= "-11m" ORDER BY updated DESC'
    );
    expect(buildDeltaPollJql(new Date(NOW - 240 * 60_000).toISOString(), [], NOW)).toBe(
      'updated >= "-60m" ORDER BY updated DESC'
    );
    expect(buildDeltaPollJql('invalid-date', [], NOW)).toBe(
      'updated >= "-5m" ORDER BY updated DESC'
    );
  });

  it('scopes query to watched project keys while always preserving personal work items', () => {
    const jql = buildDeltaPollJql(
      new Date(NOW - 5 * 60_000).toISOString(),
      ['ITSD', 'PLAT'],
      NOW
    );
    expect(jql).toBe(
      '(project IN ("ITSD", "PLAT") OR assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser()) AND updated >= "-6m" ORDER BY updated DESC'
    );
  });
});

describe('normalizeLiveWatch', () => {
  it('fills defaults and clamps invalid poll intervals', () => {
    expect(normalizeLiveWatch(undefined)).toEqual(DEFAULT_LIVE_WATCH);
    expect(normalizeLiveWatch({ intervalSeconds: 3, muted: true }).intervalSeconds).toBe(
      DEFAULT_LIVE_WATCH.intervalSeconds
    );
    expect(normalizeLiveWatch({ intervalSeconds: 45, muted: true }).muted).toBe(true);
  });
});

describe('detectLiveWatchAlerts', () => {
  it('emits alerts for new incoming tickets and skips self-created tickets', () => {
    const existing = [makeIssue({ key: 'PLAT-1' })];
    const incomingNew = makeIssue({ key: 'ITSD-901', projectKey: 'ITSD', reporter: marcus });
    const incomingSelf = makeIssue({ key: 'PLAT-902', projectKey: 'PLAT', reporter: alex });

    const alerts = detectLiveWatchAlerts(
      existing,
      [incomingNew, incomingSelf],
      alex,
      DEFAULT_LIVE_WATCH
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0].kind).toBe('new-ticket');
    expect(alerts[0].issueKey).toBe('ITSD-901');
  });

  it('respects watchedProjectKeys and disabled notifyNewTickets flag while still alerting assignments', () => {
    const settings = {
      ...DEFAULT_LIVE_WATCH,
      watchedProjectKeys: ['ITSD'],
    };

    const platUnwatched = makeIssue({ key: 'PLAT-99', projectKey: 'PLAT', reporter: marcus });
    const itsdWatched = makeIssue({ key: 'ITSD-99', projectKey: 'ITSD', reporter: marcus });
    const platAssigned = makeIssue({
      key: 'PLAT-100',
      projectKey: 'PLAT',
      reporter: marcus,
      assignee: alex,
    });

    const alerts = detectLiveWatchAlerts(
      [],
      [platUnwatched, itsdWatched, platAssigned],
      alex,
      settings
    );
    expect(alerts.map((a) => `${a.issueKey}:${a.kind}`).sort()).toEqual([
      'ITSD-99:new-ticket',
      'PLAT-100:assigned-to-me',
    ]);

    const onlyAssign = detectLiveWatchAlerts([], [itsdWatched, platAssigned], alex, {
      ...settings,
      notifyNewTickets: false,
    });
    expect(onlyAssign.map((a) => a.issueKey)).toEqual(['PLAT-100']);
  });

  it('detects newly assigned existing tickets, personal comments, and @mentions while ignoring self-comments', () => {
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

    const workspaceBefore = makeIssue({
      key: 'HR-5',
      projectKey: 'HR',
      reporter: priya,
      assignee: marcus,
      comments: [],
    });
    const workspaceWithMention = makeIssue({
      key: 'HR-5',
      projectKey: 'HR',
      reporter: priya,
      assignee: marcus,
      comments: [
        {
          id: 'c-ping',
          author: marcus,
          bodyText: '@Alex please verify SSO redirect URI',
          created: minsAgo(0.5),
        },
      ],
    });
    const workspaceNoMentionBefore = makeIssue({
      key: 'HR-6',
      projectKey: 'HR',
      reporter: priya,
      assignee: marcus,
      comments: [],
    });
    const workspaceNoMentionAfter = makeIssue({
      key: 'HR-6',
      projectKey: 'HR',
      reporter: priya,
      assignee: marcus,
      comments: [
        {
          id: 'c-chatter',
          author: priya,
          bodyText: 'Sounds good',
          created: minsAgo(2),
        },
      ],
    });

    const alerts = detectLiveWatchAlerts(
      [beforeAssign, beforeComment, workspaceBefore, workspaceNoMentionBefore],
      [afterAssign, afterComment, workspaceWithMention, workspaceNoMentionAfter],
      alex,
      DEFAULT_LIVE_WATCH
    );

    expect(alerts.map((a) => `${a.issueKey}:${a.kind}`)).toEqual([
      'HR-5:mention',
      'SEC-10:assigned-to-me',
      'PLAT-22:new-comment',
    ]);
  });
});
