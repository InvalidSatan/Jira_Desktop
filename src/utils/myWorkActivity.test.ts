import { describe, expect, it } from 'vitest';
import type { Issue, IssueComment, UserRef } from '../shared/types';
import { commentMentionsUser, computeMyWorkActivity } from './myWorkActivity';

const NOW = new Date('2026-12-11T12:00:00Z').getTime();
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const alex: UserRef = { accountId: 'u-alex', displayName: 'Alex Rivera' };
const marcus: UserRef = { accountId: 'u-marcus', displayName: 'Marcus Chen' };
const priya: UserRef = { accountId: 'u-priya', displayName: 'Priya Nair' };

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: 'iss-1',
    key: 'PLAT-1',
    projectKey: 'PLAT',
    summary: 'Default summary',
    descriptionText: '',
    status: { id: '2', name: 'In Progress', category: 'indeterminate' },
    priority: 'Medium',
    issueType: 'Task',
    assignee: alex,
    reporter: priya,
    labels: [],
    created: minsAgo(240),
    updated: minsAgo(30),
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
    ...overrides,
  };
}

describe('commentMentionsUser', () => {
  it('matches Jira ADF mention nodes by accountId', () => {
    const comment: IssueComment = {
      id: 'c1',
      author: marcus,
      bodyText: 'Checking status here',
      bodyAdf: {
        version: 1,
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'mention', attrs: { id: 'u-alex', text: '@Alex Rivera' } },
              { type: 'text', text: ' please take a look' },
            ],
          },
        ],
      },
      created: minsAgo(10),
    };

    expect(commentMentionsUser(comment, alex)).toBe(true);
    expect(commentMentionsUser(comment, priya)).toBe(false);
  });

  it('matches plain-text @FullName and @FirstName without false positives on emails', () => {
    const firstOnly: IssueComment = {
      id: 'c2',
      author: marcus,
      bodyText: 'Hey @Alex, can you review?',
      created: minsAgo(15),
    };
    const fullName: IssueComment = {
      id: 'c3',
      author: marcus,
      bodyText: '@Alex Rivera check prod metrics',
      created: minsAgo(20),
    };
    const emailOnly: IssueComment = {
      id: 'c4',
      author: marcus,
      bodyText: 'Send logs to support@alex.example.com',
      created: minsAgo(25),
    };

    expect(commentMentionsUser(firstOnly, alex)).toBe(true);
    expect(commentMentionsUser(fullName, alex)).toBe(true);
    expect(commentMentionsUser(emailOnly, alex)).toBe(false);
  });
});

describe('computeMyWorkActivity', () => {
  it('orders SLA breaches > @mentions > unanswered comments > already-replied comments', () => {
    const slaBreachedIssue = makeIssue({
      key: 'ITSD-10',
      priority: 'Highest',
      slas: [
        {
          id: 'sla-1',
          name: 'Time to First Response',
          ongoingCycle: {
            breached: true,
            paused: false,
            remainingMillis: -300_000,
            goalMillis: 3_600_000,
            elapsedMillis: 3_900_000,
          },
        },
      ],
    });

    const mentionIssue = makeIssue({
      key: 'PLAT-20',
      priority: 'Highest',
      comments: [
        {
          id: 'c-mention',
          author: marcus,
          bodyText: '@Alex Rivera shipping hotfix before noon?',
          created: minsAgo(20),
        },
      ],
    });

    const unansweredAssignedIssue = makeIssue({
      key: 'PLAT-30',
      priority: 'Low',
      updated: minsAgo(180),
      comments: [
        {
          id: 'c-unanswered',
          author: priya,
          bodyText: 'Please verify staging config.',
          created: minsAgo(180),
        },
      ],
    });

    const alreadyRepliedIssue = makeIssue({
      key: 'PLAT-40',
      priority: 'High',
      comments: [
        {
          id: 'c-old',
          author: marcus,
          bodyText: '@Alex status update?',
          created: minsAgo(120),
        },
        {
          id: 'c-reply',
          author: alex,
          bodyText: 'Deployed to canary now.',
          created: minsAgo(15),
        },
      ],
    });

    const summary = computeMyWorkActivity(
      [alreadyRepliedIssue, unansweredAssignedIssue, mentionIssue, slaBreachedIssue],
      alex,
      NOW
    );

    expect(summary.notifications.map((n) => n.id)).toEqual([
      'ITSD-10:sla:sla-1',
      'PLAT-20:comment:c-mention',
      'PLAT-30:comment:c-unanswered',
      'PLAT-40:comment:c-old',
    ]);

    expect(summary.notifications[0].kind).toBe('sla-risk');
    expect(summary.notifications[1].kind).toBe('mention');
    expect(summary.notifications[2].kind).toBe('needs-reply');
    expect(summary.waitingOnMeByIssueKey['PLAT-20']?.commentId).toBe('c-mention');
    expect(summary.waitingOnMeByIssueKey['PLAT-30']?.commentId).toBe('c-unanswered');
    expect(summary.waitingOnMeByIssueKey['PLAT-40']).toBeUndefined();
    expect(summary.slaRiskCount).toBe(1);
    expect(summary.mentionCount).toBe(2);
    expect(summary.needsReplyCount).toBe(2);
  });

  it('clears waitingOnMe once currentUser posts a newer reply', () => {
    const beforeReply = makeIssue({
      key: 'PLAT-103',
      priority: 'Highest',
      comments: [
        {
          id: 'c-1',
          author: marcus,
          bodyText: '@Alex Rivera need hotfix ETA',
          created: minsAgo(30),
        },
      ],
    });

    const summaryBefore = computeMyWorkActivity([beforeReply], alex, NOW);
    expect(summaryBefore.waitingOnMeByIssueKey['PLAT-103']?.waitingOnMe).toBe(true);
    expect(summaryBefore.needsReplyCount).toBe(1);

    const afterReply: Issue = {
      ...beforeReply,
      comments: [
        ...beforeReply.comments,
        {
          id: 'c-2',
          author: alex,
          bodyText: 'Shipping the Lua lock fix in 10 minutes',
          created: minsAgo(1),
        },
      ],
    };

    const summaryAfter = computeMyWorkActivity([afterReply], alex, NOW);
    expect(summaryAfter.waitingOnMeByIssueKey['PLAT-103']).toBeUndefined();
    expect(summaryAfter.needsReplyCount).toBe(0);
    expect(summaryAfter.recentComments[0].isFromMe).toBe(true);
    expect(summaryAfter.recentComments[1].answeredAfter).toBe(true);
  });

  it('includes reported and watched issues in notifications while ignoring unmentioned workspace chatter', () => {
    const reportedIssue = makeIssue({
      key: 'SEC-9',
      assignee: marcus,
      reporter: alex,
      watching: false,
      comments: [
        {
          id: 'c-rep',
          author: marcus,
          bodyText: 'Fixed firewall rule for your request',
          created: minsAgo(15),
        },
      ],
    });

    const watchedIssue = makeIssue({
      key: 'INFRA-8',
      assignee: priya,
      reporter: priya,
      watching: true,
      comments: [
        {
          id: 'c-watch',
          author: priya,
          bodyText: 'Node pool upgrade started',
          created: minsAgo(12),
        },
      ],
    });

    const unrelatedWorkspaceIssue = makeIssue({
      key: 'HR-77',
      assignee: marcus,
      reporter: priya,
      watching: false,
      comments: [
        {
          id: 'c-unrel',
          author: marcus,
          bodyText: 'Updated onboarding docs',
          created: minsAgo(5),
        },
      ],
    });

    const unrelatedMentionIssue = makeIssue({
      key: 'HR-78',
      assignee: marcus,
      reporter: priya,
      watching: false,
      comments: [
        {
          id: 'c-ping',
          author: marcus,
          bodyText: '@Alex can you double-check IAM role names?',
          created: minsAgo(8),
        },
      ],
    });

    const summary = computeMyWorkActivity(
      [reportedIssue, watchedIssue, unrelatedWorkspaceIssue, unrelatedMentionIssue],
      alex,
      NOW
    );

    const notifiedKeys = summary.notifications.map((n) => n.issueKey);
    expect(notifiedKeys).toContain('SEC-9');
    expect(notifiedKeys).toContain('INFRA-8');
    expect(notifiedKeys).toContain('HR-78');
    expect(notifiedKeys).not.toContain('HR-77');
    expect(summary.recentComments.map((c) => c.issueKey)).toContain('HR-77');
  });
});
