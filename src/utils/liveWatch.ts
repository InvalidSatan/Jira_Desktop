import {
  buildDeltaPollJql,
  buildPersonalDeltaJql,
  buildProjectDeltaJql,
  buildQueueDeltaJql,
  DEFAULT_LIVE_WATCH,
  isSelectedScopeMode,
  makeDashboardGadgetWatchId,
  normalizeLiveWatch,
  parseDashboardGadgetWatchId,
  stripOrderBy,
} from '../shared/liveWatchConfig';
import type {
  ImportedDashboard,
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
  isSelectedScopeMode,
  makeDashboardGadgetWatchId,
  normalizeLiveWatch,
  parseDashboardGadgetWatchId,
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

export interface WatchableDashboardQueue {
  watchId: string;
  dashboardId: string;
  dashboardName: string;
  gadgetId: string;
  name: string;
  filterName?: string;
  jql: string;
  issueCount: number;
  issueKeys: string[];
  issues: Issue[];
}

export interface DetectLiveWatchAlertsOptions {
  importedDashboards?: ImportedDashboard[];
  serverEvaluatedQueueIds?: string[];
}

const SUPPORTED_LOCAL_JQL_FIELDS = new Set([
  'project',
  'key',
  'issuekey',
  'summary',
  'description',
  'text',
  'status',
  'statuscategory',
  'priority',
  'type',
  'issuetype',
  'assignee',
  'reporter',
  'labels',
  'label',
  'component',
  'components',
  'resolution',
  'requesttype',
  'sprint',
  'epic',
  'updated',
  'created',
  'duedate',
  'due',
  'startdate',
  'resolved',
  'resolutiondate',
  'storypoints',
  'story_points',
  'points',
  'sla',
]);

const SUPPORTED_LOCAL_JQL_FUNCTIONS = new Set([
  'currentuser',
  'now',
  'startofday',
  'endofday',
  'startofweek',
  'endofweek',
  'startofmonth',
  'endofmonth',
]);

const JQL_KEYWORDS_BEFORE_PAREN = new Set(['and', 'or', 'not', 'in']);

/**
 * Extracts watchable JQL-backed gadgets from imported Jira dashboards.
 */
export function getWatchableDashboardQueues(
  importedDashboards: ImportedDashboard[] = []
): WatchableDashboardQueue[] {
  const result: WatchableDashboardQueue[] = [];
  for (const dash of importedDashboards) {
    for (const gadget of dash.gadgets ?? []) {
      const jql = gadget.resolvedJql?.trim();
      if (!jql) continue;
      result.push({
        watchId: makeDashboardGadgetWatchId(dash.id, gadget.id),
        dashboardId: dash.id,
        dashboardName: dash.name,
        gadgetId: gadget.id,
        name: gadget.title || gadget.filterName || 'Dashboard Queue',
        filterName: gadget.filterName,
        jql,
        issueCount: gadget.totalCount,
        issueKeys: (gadget.issues ?? []).map((i) => i.key),
        issues: gadget.issues ?? [],
      });
    }
  }
  return result;
}

/**
 * Guards local JQL evaluation against custom fields or unsupported Jira clauses
 * where `evaluateJql` would return empty field arrays and produce false `!=` hits.
 */
export function isLocallyEvaluableJql(jql: string): boolean {
  const predicate = stripOrderBy(jql);
  if (!predicate) return true;

  if (
    /(?:^|[(]|\b(?:AND|OR|NOT)\s+)\s*(?:"(?:[^"\\]|\\.)+"|'(?:[^'\\]|\\.)+')\s*(?:>=|<=|>|<|!=|!~|=|~|\b(?:NOT\s+)?IN\b|\bIS(?:\s+NOT)?\b|\bWAS\b|\bCHANGED\b)/i.test(
      predicate
    )
  ) {
    return false;
  }

  const unquoted = predicate.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');

  if (
    /\bcf\s*\[\s*\d+\s*\]/i.test(unquoted) ||
    /\bcustomfield_\d+\b/i.test(unquoted) ||
    /\b(?:WAS|CHANGED)\b/i.test(unquoted)
  ) {
    return false;
  }

  const fnRegex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g;
  let fnMatch: RegExpExecArray | null;
  while ((fnMatch = fnRegex.exec(unquoted)) !== null) {
    const fnName = fnMatch[1].toLowerCase();
    if (JQL_KEYWORDS_BEFORE_PAREN.has(fnName)) continue;
    if (!SUPPORTED_LOCAL_JQL_FUNCTIONS.has(fnName)) {
      return false;
    }
  }

  const fieldRegex =
    /(?:^|[(]|\b(?:AND|OR|NOT)\s+)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:>=|<=|>|<|!=|!~|=|~|\b(?:NOT\s+)?IN\b|\bIS(?:\s+NOT)?\b)/gi;
  let fieldMatch: RegExpExecArray | null;
  while ((fieldMatch = fieldRegex.exec(unquoted)) !== null) {
    const fieldName = fieldMatch[1].toLowerCase();
    if (!SUPPORTED_LOCAL_JQL_FIELDS.has(fieldName)) {
      return false;
    }
  }

  return true;
}

export function meetsMinPriority(
  priority: PriorityName,
  minPriority: LiveWatchMinPriority
): boolean {
  return (PRIORITY_RANK[priority] ?? 3) >= (MIN_PRIORITY_RANK[minPriority] ?? 1);
}

export function issueMatchesQueue(
  issue: Issue,
  queue: ServiceQueue,
  currentAccountId: string,
  options?: { serverEvaluatedOnly?: boolean }
): boolean {
  if (issue.queueIds?.includes(queue.id)) {
    return true;
  }
  if (options?.serverEvaluatedOnly) {
    return false;
  }
  if (queue.id === 'q-approvals') {
    return (
      issue.status.category !== 'done' &&
      Boolean(issue.approvals?.some((a) => a.finalDecision === 'pending'))
    );
  }
  if (!isLocallyEvaluableJql(queue.jql)) {
    return false;
  }
  return evaluateJql([issue], queue.jql, currentAccountId).results.length > 0;
}

export function issueMatchesDashboardQueue(
  issue: Issue,
  dq: WatchableDashboardQueue,
  currentAccountId: string,
  options?: { includeSnapshotMembership?: boolean; serverEvaluatedOnly?: boolean }
): boolean {
  if (issue.queueIds?.includes(dq.watchId)) {
    return true;
  }
  if (options?.includeSnapshotMembership && dq.issueKeys.includes(issue.key)) {
    return true;
  }
  if (options?.serverEvaluatedOnly) {
    return false;
  }
  if (!isLocallyEvaluableJql(dq.jql)) {
    return false;
  }
  return evaluateJql([issue], dq.jql, currentAccountId).results.length > 0;
}

/**
 * Seeds baseline issues with membership from imported dashboard gadget snapshots
 * so existing dashboard issues don't falsely trigger "New" or "Entered" alerts on poll.
 */
export function buildLiveWatchBaselineIssues(
  stateIssues: Issue[],
  importedDashboards: ImportedDashboard[],
  watchedDashboardGadgetIds?: string[]
): Issue[] {
  const allDashQueues = getWatchableDashboardQueues(importedDashboards);
  const targetDashQueues = watchedDashboardGadgetIds
    ? allDashQueues.filter((dq) => watchedDashboardGadgetIds.includes(dq.watchId))
    : allDashQueues;

  if (targetDashQueues.length === 0) {
    return stateIssues;
  }

  const watchIdsByKey = new Map<string, Set<string>>();
  const fallbackIssueByKey = new Map<string, Issue>();

  for (const dq of targetDashQueues) {
    for (const iss of dq.issues) {
      let set = watchIdsByKey.get(iss.key);
      if (!set) {
        set = new Set<string>();
        watchIdsByKey.set(iss.key, set);
      }
      set.add(dq.watchId);
      if (!fallbackIssueByKey.has(iss.key)) {
        fallbackIssueByKey.set(iss.key, iss);
      }
    }
  }

  const seenKeys = new Set<string>();
  const baseline = stateIssues.map((iss) => {
    seenKeys.add(iss.key);
    const extraIds = watchIdsByKey.get(iss.key);
    if (!extraIds || extraIds.size === 0) {
      return iss;
    }
    const mergedQueueIds = Array.from(new Set([...(iss.queueIds ?? []), ...extraIds]));
    return {
      ...iss,
      queueIds: mergedQueueIds,
    };
  });

  for (const [key, fallbackIssue] of fallbackIssueByKey.entries()) {
    if (seenKeys.has(key)) continue;
    const extraIds = watchIdsByKey.get(key);
    const mergedQueueIds = Array.from(
      new Set([...(fallbackIssue.queueIds ?? []), ...(extraIds ?? [])])
    );
    baseline.push({
      ...fallbackIssue,
      queueIds: mergedQueueIds.length > 0 ? mergedQueueIds : undefined,
    });
  }

  return baseline;
}

interface MatchedWatchedSource {
  kind: 'dashboard-gadget' | 'service-queue' | 'project';
  id: string;
  name: string;
  badge: string;
}

function findMatchedWatchedSource(
  issue: Issue,
  watchedDashboardQueues: WatchableDashboardQueue[],
  orderedWatchedQueues: ServiceQueue[],
  watchedProjectSet: Set<string>,
  currentAccountId: string,
  serverEvalSet: Set<string>
): MatchedWatchedSource | undefined {
  for (const dq of watchedDashboardQueues) {
    if (issue.queueIds?.includes(dq.watchId)) {
      return {
        kind: 'dashboard-gadget',
        id: dq.watchId,
        name: dq.name,
        badge: `Dashboard · ${dq.name}`,
      };
    }
  }
  for (const queue of orderedWatchedQueues) {
    if (issue.queueIds?.includes(queue.id)) {
      return {
        kind: 'service-queue',
        id: queue.id,
        name: queue.name,
        badge: `Queue · ${queue.name}`,
      };
    }
  }
  for (const dq of watchedDashboardQueues) {
    if (
      issueMatchesDashboardQueue(issue, dq, currentAccountId, {
        serverEvaluatedOnly: serverEvalSet.has(dq.watchId),
      })
    ) {
      return {
        kind: 'dashboard-gadget',
        id: dq.watchId,
        name: dq.name,
        badge: `Dashboard · ${dq.name}`,
      };
    }
  }
  for (const queue of orderedWatchedQueues) {
    if (
      issueMatchesQueue(issue, queue, currentAccountId, {
        serverEvaluatedOnly: serverEvalSet.has(queue.id),
      })
    ) {
      return {
        kind: 'service-queue',
        id: queue.id,
        name: queue.name,
        badge: `Queue · ${queue.name}`,
      };
    }
  }
  if (watchedProjectSet.has(issue.projectKey)) {
    return {
      kind: 'project',
      id: issue.projectKey,
      name: issue.projectKey,
      badge: 'New Ticket',
    };
  }
  return undefined;
}

export function issueMatchesWatchedSources(
  issue: Issue,
  settings: LiveWatchSettings,
  queues: ServiceQueue[],
  dashboardQueues: WatchableDashboardQueue[],
  currentAccountId: string
): boolean {
  for (const dq of dashboardQueues) {
    if (
      settings.watchedDashboardGadgetIds.includes(dq.watchId) &&
      issueMatchesDashboardQueue(issue, dq, currentAccountId, {
        includeSnapshotMembership: true,
      })
    ) {
      return true;
    }
  }
  for (const q of queues) {
    if (
      settings.watchedQueueIds.includes(q.id) &&
      issueMatchesQueue(issue, q, currentAccountId)
    ) {
      return true;
    }
  }
  return settings.watchedProjectKeys.includes(issue.projectKey);
}

export function issueMatchesNotificationSource(
  issue: Issue,
  sourceFilter: string,
  settings: LiveWatchSettings,
  queues: ServiceQueue[],
  dashboardQueues: WatchableDashboardQueue[],
  currentAccountId: string
): boolean {
  if (sourceFilter === 'all') return true;
  if (sourceFilter === 'watched') {
    return issueMatchesWatchedSources(issue, settings, queues, dashboardQueues, currentAccountId);
  }
  if (sourceFilter.startsWith('queue:')) {
    const queueId = sourceFilter.slice('queue:'.length);
    const queue = queues.find((q) => q.id === queueId);
    if (!queue) return false;
    return issueMatchesQueue(issue, queue, currentAccountId);
  }
  if (sourceFilter.startsWith('dash:')) {
    const dq = dashboardQueues.find((item) => item.watchId === sourceFilter);
    if (!dq) return false;
    return issueMatchesDashboardQueue(issue, dq, currentAccountId, {
      includeSnapshotMembership: true,
    });
  }
  return false;
}

export function formatLiveWatchScopeLabel(
  settings: LiveWatchSettings,
  queues: ServiceQueue[] = [],
  importedDashboards: ImportedDashboard[] = []
): string {
  if (settings.scopeMode === 'my-work-only') return 'My Work Only';
  if (settings.scopeMode === 'all-projects') return 'All Projects';

  const dashCount =
    importedDashboards.length > 0
      ? (() => {
          const valid = new Set(getWatchableDashboardQueues(importedDashboards).map((d) => d.watchId));
          return settings.watchedDashboardGadgetIds.filter((id) => valid.has(id)).length;
        })()
      : settings.watchedDashboardGadgetIds.length;

  const queueCount =
    queues.length > 0
      ? (() => {
          const valid = new Set(queues.map((q) => q.id));
          return settings.watchedQueueIds.filter((id) => valid.has(id)).length;
        })()
      : settings.watchedQueueIds.length;

  const projCount = settings.watchedProjectKeys.length;

  if (dashCount === 0 && queueCount === 0 && projCount === 0) {
    return 'None selected';
  }

  const activeCategories = [dashCount > 0, queueCount > 0, projCount > 0].filter(Boolean).length;
  let summary = '';
  if (activeCategories === 1) {
    if (dashCount > 0) {
      summary = `${dashCount} dashboard queue${dashCount === 1 ? '' : 's'}`;
    } else if (queueCount > 0) {
      summary = `${queueCount} queue${queueCount === 1 ? '' : 's'}`;
    } else {
      summary = `${projCount} project${projCount === 1 ? '' : 's'}`;
    }
  } else {
    summary = [
      dashCount > 0 ? `${dashCount}D` : '',
      queueCount > 0 ? `${queueCount}Q` : '',
      projCount > 0 ? `${projCount}P` : '',
    ]
      .filter(Boolean)
      .join(' + ');
  }

  return settings.scopeMode === 'selected-queues-only'
    ? `${summary} only`
    : `${summary} + My Work`;
}

/**
 * Compares polled issues against the previously known snapshot using scope, queue, and priority rules.
 */
export function detectLiveWatchAlerts(
  previousIssues: Issue[],
  incomingIssues: Issue[],
  currentUser: UserRef,
  settings: LiveWatchSettings,
  queues: ServiceQueue[] = [],
  options: DetectLiveWatchAlertsOptions = {}
): LiveWatchAlert[] {
  const prevByKey = new Map(previousIssues.map((i) => [i.key, i]));
  const watchedSet = new Set(settings.watchedProjectKeys);
  const watchedQueuesRaw = queues.filter((q) => settings.watchedQueueIds.includes(q.id));
  // Prefer specific queues over broad 'All Open' queue in badges when multiple match
  const orderedWatchedQueues = [
    ...watchedQueuesRaw.filter((q) => q.id !== 'q-all'),
    ...watchedQueuesRaw.filter((q) => q.id === 'q-all'),
  ];
  const watchedDashboardQueues = getWatchableDashboardQueues(
    options.importedDashboards ?? []
  ).filter((dq) => settings.watchedDashboardGadgetIds.includes(dq.watchId));
  const isSelectedMode = isSelectedScopeMode(settings.scopeMode);
  const isStrictSelectedOnly = settings.scopeMode === 'selected-queues-only';
  const serverEvalSet = new Set(options.serverEvaluatedQueueIds ?? []);

  const alerts: LiveWatchAlert[] = [];

  for (const incoming of incomingIssues) {
    const prev = prevByKey.get(incoming.key);
    const createdByMe =
      Boolean(currentUser.accountId) &&
      incoming.reporter?.accountId === currentUser.accountId;
    const passesPriority = meetsMinPriority(incoming.priority, settings.minPriority);
    const matchedSource = isSelectedMode
      ? findMatchedWatchedSource(
          incoming,
          watchedDashboardQueues,
          orderedWatchedQueues,
          watchedSet,
          currentUser.accountId,
          serverEvalSet
        )
      : undefined;

    if (isStrictSelectedOnly && !matchedSource) {
      continue;
    }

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
          settings.scopeMode === 'all-projects' || Boolean(matchedSource);

        if (matchesScope) {
          const isQueueSource = matchedSource && matchedSource.kind !== 'project';
          alerts.push({
            id: `lw:new:${incoming.key}:${incoming.created}`,
            kind: 'new-ticket',
            issueKey: incoming.key,
            projectKey: incoming.projectKey,
            priority: incoming.priority,
            badge: isQueueSource ? matchedSource.badge : 'New Ticket',
            queueName: isQueueSource ? matchedSource.name : undefined,
            title: isQueueSource
              ? `New in ${matchedSource.name} · ${incoming.key}`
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
      isSelectedMode &&
      settings.notifyNewTickets &&
      passesPriority &&
      incoming.assignee?.accountId !== currentUser.accountId
    ) {
      const newlyEnteredDashboardQueue = watchedDashboardQueues.find(
        (dq) =>
          issueMatchesDashboardQueue(incoming, dq, currentUser.accountId, {
            serverEvaluatedOnly: serverEvalSet.has(dq.watchId),
          }) &&
          !issueMatchesDashboardQueue(prev, dq, currentUser.accountId, {
            includeSnapshotMembership: true,
          })
      );

      if (newlyEnteredDashboardQueue) {
        alerts.push({
          id: `lw:dash-enter:${newlyEnteredDashboardQueue.watchId}:${incoming.key}:${incoming.updated}`,
          kind: 'new-ticket',
          issueKey: incoming.key,
          projectKey: incoming.projectKey,
          priority: incoming.priority,
          badge: `Dashboard · ${newlyEnteredDashboardQueue.name}`,
          queueName: newlyEnteredDashboardQueue.name,
          title: `Entered ${newlyEnteredDashboardQueue.name} · ${incoming.key}`,
          description: `${incoming.summary} · ${incoming.priority}`,
          timestamp: incoming.updated,
        });
      } else {
        const newlyEnteredQueue = orderedWatchedQueues.find(
          (q) =>
            issueMatchesQueue(incoming, q, currentUser.accountId, {
              serverEvaluatedOnly: serverEvalSet.has(q.id),
            }) && !issueMatchesQueue(prev, q, currentUser.accountId)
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
