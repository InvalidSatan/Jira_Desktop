import {
  buildDeltaPollJql,
  buildPersonalDeltaJql,
  buildProjectDeltaJql,
  buildQueueDeltaJql,
  DEFAULT_LIVE_WATCH,
  normalizeLiveWatch,
  stripOrderBy,
} from '../shared/liveWatchConfig';
import type {
  Issue,
  LiveWatchMinPriority,
  LiveWatchSettings,
  PriorityName,
  ServiceQueue,
  UserRef,
} from '../shared/types';
import { commentMentionsUser, getIssueRelation } from './myWorkActivity';
import { evaluateJql } from './queryEngine';

export {
  buildDeltaPollJql,
  buildPersonalDeltaJql,
  buildProjectDeltaJql,
  buildQueueDeltaJql,
  DEFAULT_LIVE_WATCH,
  normalizeLiveWatch,
  stripOrderBy,
};

export type LiveWatchEventKind =
  | 'new-ticket'
  | 'assigned-to-me'
  | 'mention'
  | 'new-comment';

export interface LiveWatchAlert {
  id: string;
  kind: LiveWatchEventKind;
  issueKey: string;
  projectKey: string;
  priority: PriorityName;
  title: string;
  description: string;
  badge: string;
  queueName?: string;
  timestamp: string;
}

const PRIORITY_RANK: Record<PriorityName, number> = {
  Highest: 5,
  High: 4,
  Medium: 3,
  Low: 2,
  Lowest: 1,
};

const MIN_PRIORITY_RANK: Record<LiveWatchMinPriority, number> = {
  Any: 1,
  Medium: 3,
  High: 4,
  Highest: 5,
};

export function meetsMinPriority(
  priority: PriorityName,
  minPriority: LiveWatchMinPriority
): boolean {
  return (PRIORITY_RANK[priority] ?? 3) >= (MIN_PRIORITY_RANK[minPriority] ?? 1);
}

export function issueMatchesQueue(
  issue: Issue,
  queue: ServiceQueue,
  currentAccountId: string
): boolean {
  if (issue.queueIds?.includes(queue.id)) {
    return true;
  }
  if (queue.id === 'q-approvals') {
    return (
      issue.status.category !== 'done' &&
      Boolean(issue.approvals?.some((a) => a.finalDecision === 'pending'))
    );
  }
  return evaluateJql([issue], queue.jql, currentAccountId).results.length > 0;
}

function findMatchedWatchedQueue(
  issue: Issue,
  orderedWatchedQueues: ServiceQueue[],
  currentAccountId: string
): ServiceQueue | undefined {
  // Prefer authoritative server queueIds first, then evaluate queue JQL locally
  for (const queue of orderedWatchedQueues) {
    if (issue.queueIds?.includes(queue.id)) {
      return queue;
    }
  }
  for (const queue of orderedWatchedQueues) {
    if (issueMatchesQueue(issue, queue, currentAccountId)) {
      return queue;
    }
  }
  return undefined;
}

/**
 * Compares polled issues against the previously known snapshot using scope, queue, and priority rules.
 */
export function detectLiveWatchAlerts(
  previousIssues: Issue[],
  incomingIssues: Issue[],
  currentUser: UserRef,
  settings: LiveWatchSettings,
  queues: ServiceQueue[] = []
): LiveWatchAlert[] {
  const prevByKey = new Map(previousIssues.map((i) => [i.key, i]));
  const watchedSet = new Set(settings.watchedProjectKeys);
  const watchedQueuesRaw = queues.filter((q) => settings.watchedQueueIds.includes(q.id));
  // Prefer specific queues over broad 'All Open' queue in badges when multiple match
  const orderedWatchedQueues = [
    ...watchedQueuesRaw.filter((q) => q.id !== 'q-all'),
    ...watchedQueuesRaw.filter((q) => q.id === 'q-all'),
  ];

  const alerts: LiveWatchAlert[] = [];

  for (const incoming of incomingIssues) {
    const prev = prevByKey.get(incoming.key);
    const createdByMe =
      Boolean(currentUser.accountId) &&
      incoming.reporter?.accountId === currentUser.accountId;
    const passesPriority = meetsMinPriority(incoming.priority, settings.minPriority);
    const matchedQueue =
      settings.scopeMode === 'selected-queues' && orderedWatchedQueues.length > 0
        ? findMatchedWatchedQueue(incoming, orderedWatchedQueues, currentUser.accountId)
        : undefined;

    if (!prev) {
      if (createdByMe) continue;

      if (
        settings.notifyAssignedToMe &&
        incoming.assignee?.accountId === currentUser.accountId
      ) {
        if (passesPriority) {
          alerts.push({
            id: `lw:assigned:${incoming.key}:${incoming.updated}`,
            kind: 'assigned-to-me',
            issueKey: incoming.key,
            projectKey: incoming.projectKey,
            priority: incoming.priority,
            badge: 'Assigned to You',
            title: `${incoming.key} assigned to you`,
            description: `[${incoming.priority}] ${incoming.summary}`,
            timestamp: incoming.updated || incoming.created,
          });
        }
      } else if (settings.notifyNewTickets && passesPriority) {
        if (settings.scopeMode === 'my-work-only') {
          continue;
        }

        const matchesScope =
          settings.scopeMode === 'all-projects' ||
          Boolean(matchedQueue) ||
          watchedSet.has(incoming.projectKey);

        if (matchesScope) {
          alerts.push({
            id: `lw:new:${incoming.key}:${incoming.created}`,
            kind: 'new-ticket',
            issueKey: incoming.key,
            projectKey: incoming.projectKey,
            priority: incoming.priority,
            badge: matchedQueue ? `Queue · ${matchedQueue.name}` : 'New Ticket',
            queueName: matchedQueue?.name,
            title: matchedQueue
              ? `New in ${matchedQueue.name} · ${incoming.key}`
              : `New ticket · ${incoming.key}`,
            description: `${incoming.summary} · ${incoming.reporter?.displayName ?? 'Reporter'}`,
            timestamp: incoming.created || incoming.updated,
          });
        }
      }
      continue;
    }

    const newlyAssignedToMe =
      settings.notifyAssignedToMe &&
      prev.assignee?.accountId !== currentUser.accountId &&
      incoming.assignee?.accountId === currentUser.accountId;

    if (newlyAssignedToMe && passesPriority) {
      alerts.push({
        id: `lw:reassigned:${incoming.key}:${incoming.updated}`,
        kind: 'assigned-to-me',
        issueKey: incoming.key,
        projectKey: incoming.projectKey,
        priority: incoming.priority,
        badge: 'Assigned to You',
        title: `${incoming.key} assigned to you`,
        description: `[${incoming.priority}] ${incoming.summary}`,
        timestamp: incoming.updated,
      });
    } else if (
      settings.scopeMode === 'selected-queues' &&
      settings.notifyNewTickets &&
      passesPriority &&
      incoming.assignee?.accountId !== currentUser.accountId
    ) {
      const newlyEnteredQueue = orderedWatchedQueues.find(
        (q) =>
          issueMatchesQueue(incoming, q, currentUser.accountId) &&
          !issueMatchesQueue(prev, q, currentUser.accountId)
      );
      if (newlyEnteredQueue) {
        alerts.push({
          id: `lw:queue-enter:${newlyEnteredQueue.id}:${incoming.key}:${incoming.updated}`,
          kind: 'new-ticket',
          issueKey: incoming.key,
          projectKey: incoming.projectKey,
          priority: incoming.priority,
          badge: `Queue · ${newlyEnteredQueue.name}`,
          queueName: newlyEnteredQueue.name,
          title: `Entered ${newlyEnteredQueue.name} · ${incoming.key}`,
          description: `${incoming.summary} · ${incoming.priority}`,
          timestamp: incoming.updated,
        });
      }
    }

    if (settings.notifyCommentsAndMentions) {
      const prevCommentIds = new Set(prev.comments.map((c) => c.id));
      const newComments = incoming.comments.filter(
        (c) =>
          !prevCommentIds.has(c.id) && c.author.accountId !== currentUser.accountId
      );
      const relation = getIssueRelation(incoming, currentUser);

      for (const comment of newComments) {
        const isMention = commentMentionsUser(comment, currentUser);
        if (!isMention && relation === 'workspace') continue;
        // Direct @mentions bypass minPriority so urgent pings remain audible
        if (!isMention && !passesPriority) continue;

        alerts.push({
          id: `lw:cmt:${incoming.key}:${comment.id}`,
          kind: isMention ? 'mention' : 'new-comment',
          issueKey: incoming.key,
          projectKey: incoming.projectKey,
          priority: incoming.priority,
          badge: isMention ? '@Mention' : 'New Comment',
          title: `${comment.author.displayName} ${
            isMention ? 'mentioned you on' : 'commented on'
          } ${incoming.key}`,
          description: comment.bodyText,
          timestamp: comment.created,
        });
      }
    }
  }

  alerts.sort(
    (a, b) => (new Date(b.timestamp).getTime() || 0) - (new Date(a.timestamp).getTime() || 0)
  );
  return alerts;
}
