import type {
  AdfNode,
  Issue,
  IssueComment,
  IssueStatus,
  PriorityName,
  UserRef,
} from '../shared/types';
import { formatSlaRemaining } from './formatters';

export type AttentionUrgency = 'critical' | 'high' | 'normal';

export type ActivityItemKind =
  | 'mention'
  | 'needs-reply'
  | 'comment'
  | 'approval'
  | 'sla-risk';

export type IssueRelation =
  | 'assigned'
  | 'approval'
  | 'watching'
  | 'reported'
  | 'workspace';

export interface RecentCommentItem {
  id: string;
  commentId: string;
  issueKey: string;
  issueSummary: string;
  projectKey: string;
  priority: PriorityName;
  issueStatus: IssueStatus;
  author: UserRef;
  bodyText: string;
  created: string;
  isInternal?: boolean;
  isFromMe: boolean;
  mentionedMe: boolean;
  waitingOnMe: boolean;
  answeredAfter: boolean;
  relation: IssueRelation;
  urgencyScore: number;
  urgency: AttentionUrgency;
}

export interface MyWorkNotificationItem {
  id: string;
  kind: ActivityItemKind;
  issueKey: string;
  issueSummary: string;
  projectKey: string;
  priority: PriorityName;
  issueStatus: IssueStatus;
  relation: IssueRelation;
  author?: UserRef;
  title: string;
  snippet: string;
  timestamp: string;
  isInternal?: boolean;
  waitingOnMe: boolean;
  mentionedMe: boolean;
  urgencyScore: number;
  urgency: AttentionUrgency;
  commentId?: string;
  approvalId?: string;
  slaBreached?: boolean;
  slaRemainingMillis?: number;
}

export interface MyWorkActivitySummary {
  notifications: MyWorkNotificationItem[];
  recentComments: RecentCommentItem[];
  waitingOnMeByIssueKey: Record<string, RecentCommentItem>;
  urgencyScoreByIssueKey: Record<string, number>;
  needsReplyCount: number;
  mentionCount: number;
  slaRiskCount: number;
}

const PRIORITY_WEIGHTS: Record<PriorityName, number> = {
  Highest: 40,
  High: 28,
  Medium: 15,
  Low: 8,
  Lowest: 4,
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function adfNodeMentionsAccount(node: AdfNode | undefined, accountId: string): boolean {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'mention' && String(node.attrs?.id ?? '') === accountId) {
    return true;
  }
  if (Array.isArray(node.content)) {
    return node.content.some((child) => adfNodeMentionsAccount(child, accountId));
  }
  return false;
}

function textMentionsToken(text: string, token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  const pattern = new RegExp(`(?:^|[^a-zA-Z0-9_])@${escapeRegExp(trimmed)}(?![a-zA-Z0-9_])`, 'i');
  return pattern.test(text);
}

/** Checks whether a comment mentions the given user via ADF mention nodes or plain-text @name. */
export function commentMentionsUser(comment: IssueComment, user: UserRef): boolean {
  if (!user.accountId && !user.displayName) return false;
  if (user.accountId && comment.bodyAdf && Array.isArray(comment.bodyAdf.content)) {
    const matchedAdf = comment.bodyAdf.content.some((node) =>
      adfNodeMentionsAccount(node, user.accountId)
    );
    if (matchedAdf) return true;
  }

  const text = comment.bodyText ?? '';
  if (!text) return false;

  if (textMentionsToken(text, user.displayName)) {
    return true;
  }

  const firstName = user.displayName.trim().split(/\s+/)[0] ?? '';
  if (firstName.length >= 2 && textMentionsToken(text, firstName)) {
    return true;
  }

  return false;
}

/** Classifies how closely an issue involves the current user. */
export function getIssueRelation(issue: Issue, user: UserRef): IssueRelation {
  if (issue.assignee?.accountId && issue.assignee.accountId === user.accountId) {
    return 'assigned';
  }
  if (
    issue.status.category !== 'done' &&
    issue.approvals?.some((a) => a.finalDecision === 'pending' && a.canAnswerApproval)
  ) {
    return 'approval';
  }
  if (issue.watching) {
    return 'watching';
  }
  if (issue.reporter?.accountId && issue.reporter.accountId === user.accountId) {
    return 'reported';
  }
  return 'workspace';
}

function scoreToUrgency(score: number): AttentionUrgency {
  if (score >= 100) return 'critical';
  if (score >= 65) return 'high';
  return 'normal';
}

function getRecencyBonus(timestampIso: string, nowMs: number): number {
  const ts = new Date(timestampIso).getTime();
  if (Number.isNaN(ts)) return 0;
  const ageMs = Math.max(0, nowMs - ts);
  if (ageMs <= 2 * 60 * 60 * 1000) return 20;
  if (ageMs <= 12 * 60 * 60 * 1000) return 12;
  if (ageMs <= 24 * 60 * 60 * 1000) return 6;
  return 0;
}

/** Builds prioritized notifications, comment streams, and per-issue reply urgency scores for My Work. */
export function computeMyWorkActivity(
  issues: Issue[],
  currentUser: UserRef,
  nowMs = Date.now()
): MyWorkActivitySummary {
  const notifications: MyWorkNotificationItem[] = [];
  const recentComments: RecentCommentItem[] = [];
  const waitingOnMeByIssueKey: Record<string, RecentCommentItem> = {};
  const urgencyScoreByIssueKey: Record<string, number> = {};

  const bumpIssueScore = (key: string, score: number) => {
    urgencyScoreByIssueKey[key] = Math.max(urgencyScoreByIssueKey[key] ?? 0, score);
  };

  for (const issue of issues) {
    const relation = getIssueRelation(issue, currentUser);
    const issueIsDone = issue.status.category === 'done';
    const priorityWeight = PRIORITY_WEIGHTS[issue.priority] ?? 15;
    bumpIssueScore(issue.key, priorityWeight);

    // 1. SLA Risk notifications (open issues closely involving currentUser)
    if (!issueIsDone && relation !== 'workspace' && issue.slas && issue.slas.length > 0) {
      let topSla: { id: string; name: string; breached: boolean; remainingMillis: number; score: number } | null =
        null;

      for (const sla of issue.slas) {
        const cycle = sla.ongoingCycle;
        if (!cycle || cycle.paused) continue;
        const breached = Boolean(cycle.breached || cycle.remainingMillis < 0);
        const atRisk = breached || cycle.remainingMillis <= 60 * 60 * 1000;
        if (!atRisk) continue;
        const score = priorityWeight + (breached ? 120 : 95);
        if (!topSla || score > topSla.score) {
          topSla = {
            id: sla.id,
            name: sla.name,
            breached,
            remainingMillis: cycle.remainingMillis,
            score,
          };
        }
      }

      if (topSla) {
        bumpIssueScore(issue.key, topSla.score);
        notifications.push({
          id: `${issue.key}:sla:${topSla.id}`,
          kind: 'sla-risk',
          issueKey: issue.key,
          issueSummary: issue.summary,
          projectKey: issue.projectKey,
          priority: issue.priority,
          issueStatus: issue.status,
          relation,
          title: topSla.breached ? `SLA Breached · ${topSla.name}` : `SLA Due Soon · ${topSla.name}`,
          snippet: `${formatSlaRemaining(topSla.remainingMillis)} · ${issue.summary}`,
          timestamp: issue.updated,
          waitingOnMe: false,
          mentionedMe: false,
          urgencyScore: topSla.score,
          urgency: scoreToUrgency(topSla.score),
          slaBreached: topSla.breached,
          slaRemainingMillis: topSla.remainingMillis,
        });
      }
    }

    // 2. Pending JSM Approval notifications
    if (!issueIsDone && issue.approvals && issue.approvals.length > 0) {
      for (const approval of issue.approvals) {
        if (approval.finalDecision !== 'pending' || !approval.canAnswerApproval) continue;
        const score = priorityWeight + 85;
        bumpIssueScore(issue.key, score);
        notifications.push({
          id: `${issue.key}:approval:${approval.id}`,
          kind: 'approval',
          issueKey: issue.key,
          issueSummary: issue.summary,
          projectKey: issue.projectKey,
          priority: issue.priority,
          issueStatus: issue.status,
          relation: 'approval',
          author: issue.reporter,
          title: 'Approval Sign-Off Needed',
          snippet: `${approval.name} · Requested by ${issue.reporter.displayName}`,
          timestamp: issue.updated,
          waitingOnMe: true,
          mentionedMe: false,
          urgencyScore: score,
          urgency: scoreToUrgency(score),
          approvalId: approval.id,
        });
      }
    }

    // 3. Comments & Mentions
    const sortedComments = [...issue.comments].sort(
      (a, b) => (new Date(a.created).getTime() || 0) - (new Date(b.created).getTime() || 0)
    );

    let lastMyCommentTs = -Infinity;
    for (const c of sortedComments) {
      if (c.author.accountId === currentUser.accountId) {
        const ts = new Date(c.created).getTime() || 0;
        if (ts > lastMyCommentTs) lastMyCommentTs = ts;
      }
    }

    sortedComments.forEach((comment, idx) => {
      const commentTs = new Date(comment.created).getTime() || 0;
      const isFromMe = comment.author.accountId === currentUser.accountId;
      const isLatestOnIssue = idx === sortedComments.length - 1;
      const mentionedMe = !isFromMe && commentMentionsUser(comment, currentUser);
      const answeredAfter = lastMyCommentTs > commentTs;
      const waitingOnMe =
        !issueIsDone &&
        !isFromMe &&
        ((relation !== 'workspace' && isLatestOnIssue) || (mentionedMe && !answeredAfter));

      const recencyBonus = getRecencyBonus(comment.created, nowMs);
      const urgencyScore =
        priorityWeight +
        (mentionedMe && waitingOnMe
          ? 80
          : waitingOnMe
          ? 65 + (relation === 'assigned' ? 15 : 0) + (!comment.isInternal ? 10 : 0)
          : 15) +
        recencyBonus;

      const urgency = scoreToUrgency(urgencyScore);
      const commentEntry: RecentCommentItem = {
        id: `${issue.key}:comment:${comment.id}`,
        commentId: comment.id,
        issueKey: issue.key,
        issueSummary: issue.summary,
        projectKey: issue.projectKey,
        priority: issue.priority,
        issueStatus: issue.status,
        author: comment.author,
        bodyText: comment.bodyText,
        created: comment.created,
        isInternal: comment.isInternal,
        isFromMe,
        mentionedMe,
        waitingOnMe,
        answeredAfter,
        relation,
        urgencyScore,
        urgency,
      };

      recentComments.push(commentEntry);

      if (waitingOnMe) {
        waitingOnMeByIssueKey[issue.key] = commentEntry;
      }

      if (!isFromMe && (relation !== 'workspace' || mentionedMe)) {
        bumpIssueScore(issue.key, urgencyScore);
        const kind: ActivityItemKind = mentionedMe
          ? 'mention'
          : waitingOnMe
          ? 'needs-reply'
          : 'comment';

        const title = mentionedMe
          ? answeredAfter
            ? `${comment.author.displayName} @mentioned you (replied)`
            : `${comment.author.displayName} @mentioned you`
          : waitingOnMe
          ? `${comment.author.displayName} commented · Needs reply`
          : `${comment.author.displayName} commented`;

        notifications.push({
          id: commentEntry.id,
          kind,
          issueKey: issue.key,
          issueSummary: issue.summary,
          projectKey: issue.projectKey,
          priority: issue.priority,
          issueStatus: issue.status,
          relation,
          author: comment.author,
          title,
          snippet: comment.bodyText,
          timestamp: comment.created,
          isInternal: comment.isInternal,
          waitingOnMe,
          mentionedMe,
          urgencyScore,
          urgency,
          commentId: comment.id,
        });
      }
    });
  }

  recentComments.sort(
    (a, b) => (new Date(b.created).getTime() || 0) - (new Date(a.created).getTime() || 0)
  );

  notifications.sort((a, b) => {
    if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;
    return (new Date(b.timestamp).getTime() || 0) - (new Date(a.timestamp).getTime() || 0);
  });

  const needsReplyCount = notifications.filter((n) => n.waitingOnMe).length;
  const mentionCount = notifications.filter((n) => n.kind === 'mention').length;
  const slaRiskCount = notifications.filter((n) => n.kind === 'sla-risk').length;

  return {
    notifications,
    recentComments,
    waitingOnMeByIssueKey,
    urgencyScoreByIssueKey,
    needsReplyCount,
    mentionCount,
    slaRiskCount,
  };
}
