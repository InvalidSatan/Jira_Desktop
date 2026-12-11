import {
  buildDeltaPollJql,
  DEFAULT_LIVE_WATCH,
  normalizeLiveWatch,
} from '../shared/liveWatchConfig';
import type {
  Issue,
  LiveWatchSettings,
  PriorityName,
  UserRef,
} from '../shared/types';
import { commentMentionsUser, getIssueRelation } from './myWorkActivity';

export { buildDeltaPollJql, DEFAULT_LIVE_WATCH, normalizeLiveWatch };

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
  timestamp: string;
}

/**
 * Compares polled issues against the previously known snapshot to produce actionable alerts.
 */
export function detectLiveWatchAlerts(
  previousIssues: Issue[],
  incomingIssues: Issue[],
  currentUser: UserRef,
  settings: LiveWatchSettings
): LiveWatchAlert[] {
  const prevByKey = new Map(previousIssues.map((i) => [i.key, i]));
  const watchedSet = new Set(settings.watchedProjectKeys);
  const alerts: LiveWatchAlert[] = [];

  for (const incoming of incomingIssues) {
    const prev = prevByKey.get(incoming.key);
    const createdByMe =
      Boolean(currentUser.accountId) &&
      incoming.reporter?.accountId === currentUser.accountId;

    if (!prev) {
      if (createdByMe) continue;

      if (
        settings.notifyAssignedToMe &&
        incoming.assignee?.accountId === currentUser.accountId
      ) {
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
      } else if (
        settings.notifyNewTickets &&
        (watchedSet.size === 0 || watchedSet.has(incoming.projectKey))
      ) {
        alerts.push({
          id: `lw:new:${incoming.key}:${incoming.created}`,
          kind: 'new-ticket',
          issueKey: incoming.key,
          projectKey: incoming.projectKey,
          priority: incoming.priority,
          badge: 'New Ticket',
          title: `New ticket · ${incoming.key}`,
          description: `${incoming.summary} · ${incoming.reporter?.displayName ?? 'Reporter'}`,
          timestamp: incoming.created || incoming.updated,
        });
      }
      continue;
    }

    if (
      settings.notifyAssignedToMe &&
      prev.assignee?.accountId !== currentUser.accountId &&
      incoming.assignee?.accountId === currentUser.accountId
    ) {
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
