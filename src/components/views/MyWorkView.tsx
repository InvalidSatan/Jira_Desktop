import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Database,
  Flame,
  Inbox,
  MessageSquare,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { STATUS_CATALOG } from '../../data/demoData';
import { normalizeLiveWatch } from '../../shared/liveWatchConfig';
import type { Issue, IssueStatus } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { classifyAssetStatusTone } from '../../utils/assetUtils';
import { formatDuration, formatRelativeTime } from '../../utils/formatters';
import {
  getWatchableDashboardQueues,
  issueMatchesNotificationSource,
} from '../../utils/liveWatch';
import {
  computeMyWorkActivity,
  type ActivityItemKind,
  type AttentionUrgency,
  type MyWorkNotificationItem,
  type RecentCommentItem,
} from '../../utils/myWorkActivity';
import {
  AssetStatusBadge,
  IssueTypeIcon,
  PriorityBadge,
  SlaCountdownBadge,
  StatusBadge,
  UserAvatar,
} from '../common/Badges';

type WorkTab = 'assigned' | 'activity' | 'watching' | 'mentioned' | 'approvals' | 'recent';
type ActivityFilter = 'all' | 'needs-reply' | 'mention' | 'comments';
type ActivitySort = 'urgency' | 'newest';
type IssueSort = 'urgency' | 'updated';
type RailMode = 'notifications' | 'comments';

const LEGACY_READ_NOTIFS_STORAGE_KEY = 'jira-desktop-read-notifs-v1';

const QUICK_STATUSES: IssueStatus[] = [
  STATUS_CATALOG.todo,
  STATUS_CATALOG.inProgress,
  STATUS_CATALOG.inReview,
  STATUS_CATALOG.done,
];

function getTimeGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function loadReadNotificationIds(storageKey: string): string[] {
  try {
    const raw =
      localStorage.getItem(storageKey) ??
      localStorage.getItem(LEGACY_READ_NOTIFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveReadNotificationIds(storageKey: string, ids: string[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(ids.slice(-300)));
  } catch {
    // ignore storage errors
  }
}

function truncateSnippet(text: string, maxLen = 96): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function getKindMeta(item: {
  kind: ActivityItemKind;
  waitingOnMe: boolean;
  slaBreached?: boolean;
  isInternal?: boolean;
}): { label: string; badgeClass: string } {
  if (item.kind === 'sla-risk') {
    return {
      label: item.slaBreached ? 'SLA Breached' : 'SLA < 1h',
      badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    };
  }
  if (item.kind === 'mention') {
    return {
      label: item.waitingOnMe ? '@Mention · Needs Reply' : '@Mention',
      badgeClass: item.waitingOnMe
        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
        : 'border-sky-500/35 bg-sky-500/15 text-sky-300',
    };
  }
  if (item.kind === 'needs-reply') {
    return {
      label: 'Needs Reply',
      badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    };
  }
  if (item.kind === 'approval') {
    return {
      label: 'Approval',
      badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    };
  }
  if (item.isInternal) {
    return {
      label: 'Internal Note',
      badgeClass: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
    };
  }
  return {
    label: 'Comment',
    badgeClass: 'border-subtle bg-elevated text-txt-secondary',
  };
}

function getUrgencyBorder(urgency: AttentionUrgency, isRead: boolean): string {
  if (isRead) return 'border-subtle opacity-75';
  if (urgency === 'critical') return 'border-l-2 border-l-rose-500 border-subtle';
  if (urgency === 'high') return 'border-l-2 border-l-amber-400 border-subtle';
  return 'border-subtle';
}

interface QuickReplyComposerProps {
  issueKey: string;
  draft: string;
  isInternal: boolean;
  allowInternal: boolean;
  submitting: boolean;
  onDraftChange: (value: string) => void;
  onInternalChange: (value: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  compact?: boolean;
}

const QuickReplyComposer: React.FC<QuickReplyComposerProps> = ({
  issueKey,
  draft,
  isInternal,
  allowInternal,
  submitting,
  onDraftChange,
  onInternalChange,
  onSubmit,
  onCancel,
  compact = false,
}) => (
  <form
    onSubmit={onSubmit}
    className={`mt-2 rounded-xl border border-accent/35 bg-canvas/80 ${
      compact ? 'p-2 space-y-1.5' : 'p-2.5 space-y-2'
    }`}
  >
    <div className="flex items-center gap-1.5">
      <input
        type="text"
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        placeholder={`Reply on ${issueKey}...`}
        autoFocus
        className="flex-1 min-w-0 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
      />
      <button
        type="submit"
        disabled={!draft.trim() || submitting}
        className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
      >
        <Send className="h-3 w-3" />
        Send
      </button>
      <button
        type="button"
        onClick={onCancel}
        title="Cancel reply"
        className="rounded-lg border border-subtle bg-elevated p-1 text-txt-muted hover:text-txt-primary"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
    {allowInternal && (
      <label className="inline-flex items-center gap-1.5 text-[11px] text-txt-muted cursor-pointer select-none">
        <input
          type="checkbox"
          checked={isInternal}
          onChange={(e) => onInternalChange(e.target.checked)}
          className="rounded border-subtle bg-surface accent-amber-500"
        />
        Internal agent note
      </label>
    )}
  </form>
);

export const MyWorkView: React.FC = () => {
  const {
    currentUser,
    issues,
    projects,
    queues,
    importedDashboards,
    preferences,
    assetObjects,
    workspaceMode,
    connection,
    openIssue,
    transitionIssueStatus,
    startTimer,
    createIssue,
    addComment,
    answerApproval,
    setActiveView,
  } = useAppStore();

  const readNotifStorageKey =
    workspaceMode === 'live'
      ? `jira-desktop-read-notifs-v2:live:${connection?.siteUrl || 'default'}`
      : 'jira-desktop-read-notifs-v2:demo';

  const [tab, setTab] = useState<WorkTab>('assigned');
  const [search, setSearch] = useState('');
  const [issueSort, setIssueSort] = useState<IssueSort>('urgency');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [activitySort, setActivitySort] = useState<ActivitySort>('urgency');
  const [notifSourceFilter, setNotifSourceFilter] = useState<string>('auto');
  const [hideRead, setHideRead] = useState(false);
  const [railMode, setRailMode] = useState<RailMode>('notifications');
  const [railSort, setRailSort] = useState<ActivitySort>('urgency');

  const [readNotifIds, setReadNotifIds] = useState<string[]>(() =>
    loadReadNotificationIds(readNotifStorageKey)
  );
  const [activeReplySlot, setActiveReplySlot] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyInternal, setReplyInternal] = useState(false);
  const [replySubmitting, setReplySubmitting] = useState(false);

  const [quickTitle, setQuickTitle] = useState('');
  const [quickProject, setQuickProject] = useState(projects[0]?.key ?? 'PLAT');

  useEffect(() => {
    setReadNotifIds(loadReadNotificationIds(readNotifStorageKey));
  }, [readNotifStorageKey]);

  useEffect(() => {
    if (projects.length === 0) return;
    if (!projects.some((p) => p.key === quickProject)) {
      setQuickProject(projects[0].key);
    }
  }, [projects, quickProject]);

  const activity = useMemo(
    () => computeMyWorkActivity(issues, currentUser),
    [issues, currentUser]
  );

  const liveWatch = normalizeLiveWatch(preferences.liveWatch);
  const watchableDashboardQueues = useMemo(
    () => getWatchableDashboardQueues(importedDashboards),
    [importedDashboards]
  );
  const hasAnyWatchedSources =
    liveWatch.watchedDashboardGadgetIds.length > 0 ||
    liveWatch.watchedQueueIds.length > 0 ||
    liveWatch.watchedProjectKeys.length > 0;

  const effectiveNotifSource = useMemo(() => {
    if (notifSourceFilter === 'auto') {
      return liveWatch.scopeMode === 'selected-queues-only' && hasAnyWatchedSources
        ? 'watched'
        : 'all';
    }
    if (notifSourceFilter === 'all') return 'all';
    if (notifSourceFilter === 'watched') {
      return hasAnyWatchedSources ? 'watched' : 'all';
    }
    if (notifSourceFilter.startsWith('queue:')) {
      const qId = notifSourceFilter.slice('queue:'.length);
      return queues.some((q) => q.id === qId) ? notifSourceFilter : 'all';
    }
    if (notifSourceFilter.startsWith('dash:')) {
      return watchableDashboardQueues.some((dq) => dq.watchId === notifSourceFilter)
        ? notifSourceFilter
        : 'all';
    }
    return 'all';
  }, [
    notifSourceFilter,
    liveWatch.scopeMode,
    hasAnyWatchedSources,
    queues,
    watchableDashboardQueues,
  ]);

  const effectiveSourceLabel = useMemo(() => {
    if (effectiveNotifSource === 'all') return null;
    if (effectiveNotifSource === 'watched') return 'Watched Queues Only';
    if (effectiveNotifSource.startsWith('dash:')) {
      const dq = watchableDashboardQueues.find((d) => d.watchId === effectiveNotifSource);
      return dq ? `Dashboard: ${dq.name}` : 'Dashboard Queue';
    }
    if (effectiveNotifSource.startsWith('queue:')) {
      const qId = effectiveNotifSource.slice('queue:'.length);
      const q = queues.find((item) => item.id === qId);
      return q ? `Queue: ${q.name}` : 'Service Queue';
    }
    return null;
  }, [effectiveNotifSource, watchableDashboardQueues, queues]);

  const issueByKey = useMemo(() => new Map(issues.map((i) => [i.key, i])), [issues]);
  const notifIssueByKey = useMemo(() => {
    const map = new Map<string, Issue>();
    const watchIdsByKey = new Map<string, string[]>();
    for (const dq of watchableDashboardQueues) {
      for (const k of dq.issueKeys) {
        const list = watchIdsByKey.get(k);
        if (list) list.push(dq.watchId);
        else watchIdsByKey.set(k, [dq.watchId]);
      }
    }
    for (const iss of issues) {
      const extra = watchIdsByKey.get(iss.key);
      if (extra && extra.length > 0) {
        map.set(iss.key, {
          ...iss,
          queueIds: Array.from(new Set([...(iss.queueIds ?? []), ...extra])),
        });
      } else {
        map.set(iss.key, iss);
      }
    }
    return map;
  }, [issues, watchableDashboardQueues]);
  const readSet = useMemo(() => new Set(readNotifIds), [readNotifIds]);

  const scopedNotifications = useMemo(() => {
    if (effectiveNotifSource === 'all') return activity.notifications;
    return activity.notifications.filter((n) => {
      const iss = notifIssueByKey.get(n.issueKey);
      if (!iss) return false;
      return issueMatchesNotificationSource(
        iss,
        effectiveNotifSource,
        liveWatch,
        queues,
        watchableDashboardQueues,
        currentUser.accountId
      );
    });
  }, [
    activity.notifications,
    effectiveNotifSource,
    notifIssueByKey,
    liveWatch,
    queues,
    watchableDashboardQueues,
    currentUser.accountId,
  ]);

  const scopedRecentComments = useMemo(() => {
    if (effectiveNotifSource === 'all') return activity.recentComments;
    return activity.recentComments.filter((c) => {
      const iss = notifIssueByKey.get(c.issueKey);
      if (!iss) return false;
      return issueMatchesNotificationSource(
        iss,
        effectiveNotifSource,
        liveWatch,
        queues,
        watchableDashboardQueues,
        currentUser.accountId
      );
    });
  }, [
    activity.recentComments,
    effectiveNotifSource,
    notifIssueByKey,
    liveWatch,
    queues,
    watchableDashboardQueues,
    currentUser.accountId,
  ]);

  const scopedNeedsReplyCount = useMemo(
    () => scopedNotifications.filter((n) => n.waitingOnMe).length,
    [scopedNotifications]
  );
  const scopedMentionCount = useMemo(
    () => scopedNotifications.filter((n) => n.kind === 'mention').length,
    [scopedNotifications]
  );
  const scopedSlaRiskCount = useMemo(
    () => scopedNotifications.filter((n) => n.kind === 'sla-risk').length,
    [scopedNotifications]
  );

  const unreadNotifications = useMemo(
    () => scopedNotifications.filter((n) => !readSet.has(n.id)),
    [scopedNotifications, readSet]
  );

  const markRead = (id: string) => {
    setReadNotifIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveReadNotificationIds(readNotifStorageKey, next);
      return next;
    });
  };

  const toggleRead = (id: string) => {
    setReadNotifIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      saveReadNotificationIds(readNotifStorageKey, next);
      return next;
    });
  };

  const markAllRead = () => {
    const merged = Array.from(
      new Set([...readNotifIds, ...scopedNotifications.map((n) => n.id)])
    );
    setReadNotifIds(merged);
    saveReadNotificationIds(readNotifStorageKey, merged);
  };

  const openReplyBox = (slotId: string) => {
    if (activeReplySlot === slotId) {
      setActiveReplySlot(null);
      setReplyDraft('');
      return;
    }
    setActiveReplySlot(slotId);
    setReplyDraft('');
    setReplyInternal(false);
  };

  const submitQuickReply = async (e: React.FormEvent, issueKey: string, notifId?: string) => {
    e.preventDefault();
    if (!replyDraft.trim() || replySubmitting) return;
    setReplySubmitting(true);
    try {
      await addComment(issueKey, replyDraft.trim(), replyInternal);
      if (notifId) markRead(notifId);
      setActiveReplySlot(null);
      setReplyDraft('');
      setReplyInternal(false);
    } finally {
      setReplySubmitting(false);
    }
  };

  const myAssignedOpen = useMemo(
    () =>
      issues.filter(
        (i) => i.assignee?.accountId === currentUser.accountId && i.status.category !== 'done'
      ),
    [issues, currentUser.accountId]
  );

  const highPriorityCount = myAssignedOpen.filter(
    (i) => i.priority === 'Highest' || i.priority === 'High'
  ).length;

  const myWorklogs = useMemo(() => {
    const entries: Array<{
      id: string;
      issueKey: string;
      summary: string;
      seconds: number;
      label: string;
      comment: string;
      started: string;
    }> = [];
    for (const iss of issues) {
      for (const wl of iss.worklogs) {
        if (wl.author.accountId === currentUser.accountId) {
          entries.push({
            id: wl.id,
            issueKey: iss.key,
            summary: iss.summary,
            seconds: wl.timeSpentSeconds,
            label: wl.timeSpentLabel,
            comment: wl.comment,
            started: wl.started,
          });
        }
      }
    }
    return entries.sort((a, b) => new Date(b.started).getTime() - new Date(a.started).getTime());
  }, [issues, currentUser.accountId]);

  const totalLoggedSeconds = myWorklogs.reduce((acc, w) => acc + w.seconds, 0);

  const pendingApprovals = useMemo(
    () =>
      issues.filter(
        (i) =>
          i.status.category !== 'done' &&
          i.approvals?.some((a) => a.finalDecision === 'pending' && a.canAnswerApproval)
      ),
    [issues]
  );

  const tabIssues = useMemo(() => {
    let base = issues;
    if (tab === 'assigned') {
      base = myAssignedOpen;
    } else if (tab === 'watching') {
      base = issues.filter((i) => i.watching && i.status.category !== 'done');
    } else if (tab === 'mentioned') {
      base = issues.filter((i) => i.mentionedMe);
    } else if (tab === 'approvals') {
      base = pendingApprovals;
    }

    const q = search.trim().toLowerCase();
    const filtered = q
      ? base.filter(
          (i) =>
            i.key.toLowerCase().includes(q) ||
            i.summary.toLowerCase().includes(q) ||
            i.labels.some((l) => l.toLowerCase().includes(q))
        )
      : base;

    const useUrgencySort = tab !== 'recent' && issueSort === 'urgency';
    return [...filtered].sort((a, b) => {
      if (useUrgencySort) {
        const diff =
          (activity.urgencyScoreByIssueKey[b.key] ?? 0) -
          (activity.urgencyScoreByIssueKey[a.key] ?? 0);
        if (diff !== 0) return diff;
      }
      return new Date(b.updated).getTime() - new Date(a.updated).getTime();
    });
  }, [tab, issues, myAssignedOpen, pendingApprovals, search, issueSort, activity.urgencyScoreByIssueKey]);

  const filteredActivityItems = useMemo(() => {
    const q = search.trim().toLowerCase();

    if (activityFilter === 'comments') {
      const base = q
        ? scopedRecentComments.filter(
            (c) =>
              c.issueKey.toLowerCase().includes(q) ||
              c.issueSummary.toLowerCase().includes(q) ||
              c.bodyText.toLowerCase().includes(q) ||
              c.author.displayName.toLowerCase().includes(q)
          )
        : scopedRecentComments;

      return [...base].sort((a, b) => {
        if (activitySort === 'urgency' && b.urgencyScore !== a.urgencyScore) {
          return b.urgencyScore - a.urgencyScore;
        }
        return new Date(b.created).getTime() - new Date(a.created).getTime();
      });
    }

    let list = scopedNotifications;
    if (activityFilter === 'needs-reply') {
      list = list.filter((n) => n.waitingOnMe);
    } else if (activityFilter === 'mention') {
      list = list.filter((n) => n.kind === 'mention');
    }
    if (hideRead) {
      list = list.filter((n) => !readSet.has(n.id));
    }
    if (q) {
      list = list.filter(
        (n) =>
          n.issueKey.toLowerCase().includes(q) ||
          n.issueSummary.toLowerCase().includes(q) ||
          n.snippet.toLowerCase().includes(q) ||
          (n.author?.displayName.toLowerCase().includes(q) ?? false)
      );
    }

    return [...list].sort((a, b) => {
      if (activitySort === 'urgency' && b.urgencyScore !== a.urgencyScore) {
        return b.urgencyScore - a.urgencyScore;
      }
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
  }, [scopedNotifications, scopedRecentComments, activityFilter, activitySort, hideRead, readSet, search]);

  const railNotifications = useMemo(() => {
    const ordered = [...scopedNotifications].sort((a, b) => {
      const aRead = readSet.has(a.id) ? 1 : 0;
      const bRead = readSet.has(b.id) ? 1 : 0;
      if (aRead !== bRead) return aRead - bRead;
      if (railSort === 'urgency' && b.urgencyScore !== a.urgencyScore) {
        return b.urgencyScore - a.urgencyScore;
      }
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
    return ordered.slice(0, 6);
  }, [scopedNotifications, readSet, railSort]);

  const railComments = useMemo(() => {
    const ordered = [...scopedRecentComments].sort((a, b) => {
      if (railSort === 'urgency' && b.urgencyScore !== a.urgencyScore) {
        return b.urgencyScore - a.urgencyScore;
      }
      return new Date(b.created).getTime() - new Date(a.created).getTime();
    });
    return ordered.slice(0, 6);
  }, [scopedRecentComments, railSort]);

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    await createIssue({
      projectKey: quickProject,
      issueType: 'Task',
      summary: quickTitle.trim(),
      descriptionText: '',
      priority: 'Medium',
      assigneeAccountId: currentUser.accountId,
      labels: [],
      linkedAssetIds: [],
    });
    setQuickTitle('');
  };

  const renderCommentCard = (comment: RecentCommentItem) => {
    const replySlotId = `feed:${comment.id}`;
    const isReplying = activeReplySlot === replySlotId;
    const isRead = readSet.has(comment.id);
    const parentIssue = issueByKey.get(comment.issueKey);
    const kindMeta = getKindMeta({
      kind: comment.mentionedMe ? 'mention' : comment.waitingOnMe ? 'needs-reply' : 'comment',
      waitingOnMe: comment.waitingOnMe,
      isInternal: comment.isInternal,
    });

    return (
      <div
        key={comment.id}
        className={`p-4 transition-colors hover:bg-hover/40 ${
          !comment.isFromMe ? getUrgencyBorder(comment.urgency, isRead) : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                comment.isFromMe
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : kindMeta.badgeClass
              }`}
            >
              {comment.isFromMe
                ? 'You Replied'
                : comment.answeredAfter
                ? 'Replied'
                : kindMeta.label}
            </span>
            <button
              type="button"
              onClick={() => openIssue(comment.issueKey)}
              className="font-mono text-xs font-semibold text-accent hover:underline"
            >
              {comment.issueKey}
            </button>
            <PriorityBadge priority={comment.priority} showLabel={false} />
            <StatusBadge status={comment.issueStatus} compact />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-txt-muted">
            <UserAvatar user={comment.author} size="xs" showName />
            <span>· {formatRelativeTime(comment.created)}</span>
            {!comment.isFromMe && (
              <button
                type="button"
                onClick={() => toggleRead(comment.id)}
                title={isRead ? 'Mark unread' : 'Mark read'}
                className="rounded border border-subtle bg-elevated p-1 text-txt-muted hover:text-txt-primary"
              >
                <Check className={`h-3 w-3 ${isRead ? 'text-emerald-400' : ''}`} />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => openIssue(comment.issueKey)}
          className="mt-1.5 block text-left text-xs font-medium text-txt-secondary hover:text-accent truncate max-w-full"
        >
          {comment.issueSummary}
        </button>

        <p className="mt-1.5 text-xs text-txt-primary leading-relaxed">{comment.bodyText}</p>

        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => openReplyBox(replySlotId)}
            className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-primary hover:border-accent/40 hover:text-accent"
          >
            <Reply className="h-3 w-3" />
            Reply
          </button>
          <button
            type="button"
            onClick={() => openIssue(comment.issueKey)}
            className="rounded-md px-2 py-1 text-[11px] text-txt-secondary hover:bg-hover hover:text-txt-primary"
          >
            Open ticket
          </button>
        </div>

        {isReplying && (
          <QuickReplyComposer
            issueKey={comment.issueKey}
            draft={replyDraft}
            isInternal={replyInternal}
            allowInternal={Boolean(parentIssue?.serviceDeskId)}
            submitting={replySubmitting}
            onDraftChange={setReplyDraft}
            onInternalChange={setReplyInternal}
            onSubmit={(e) => void submitQuickReply(e, comment.issueKey, comment.id)}
            onCancel={() => {
              setActiveReplySlot(null);
              setReplyDraft('');
            }}
          />
        )}
      </div>
    );
  };

  const renderNotificationCard = (notif: MyWorkNotificationItem) => {
    const replySlotId = `feed:${notif.id}`;
    const isReplying = activeReplySlot === replySlotId;
    const isRead = readSet.has(notif.id);
    const parentIssue = issueByKey.get(notif.issueKey);
    const kindMeta = getKindMeta(notif);
    const canReply =
      notif.kind === 'mention' || notif.kind === 'needs-reply' || notif.kind === 'comment';

    return (
      <div
        key={notif.id}
        className={`p-4 transition-colors hover:bg-hover/40 ${getUrgencyBorder(
          notif.urgency,
          isRead
        )}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${kindMeta.badgeClass}`}
            >
              {kindMeta.label}
            </span>
            <button
              type="button"
              onClick={() => openIssue(notif.issueKey)}
              className="font-mono text-xs font-semibold text-accent hover:underline"
            >
              {notif.issueKey}
            </button>
            <PriorityBadge priority={notif.priority} showLabel={false} />
            <StatusBadge status={notif.issueStatus} compact />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-txt-muted">
            {notif.author && <UserAvatar user={notif.author} size="xs" showName />}
            <span>· {formatRelativeTime(notif.timestamp)}</span>
            <button
              type="button"
              onClick={() => toggleRead(notif.id)}
              title={isRead ? 'Mark unread' : 'Mark read'}
              className="rounded border border-subtle bg-elevated p-1 text-txt-muted hover:text-txt-primary"
            >
              <Check className={`h-3 w-3 ${isRead ? 'text-emerald-400' : ''}`} />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openIssue(notif.issueKey)}
          className="mt-1.5 block text-left text-xs font-medium text-txt-secondary hover:text-accent truncate max-w-full"
        >
          {notif.issueSummary}
        </button>

        <p className="mt-1 text-xs text-txt-primary leading-relaxed">{notif.snippet}</p>

        <div className="mt-2.5 flex items-center gap-2">
          {canReply && (
            <button
              type="button"
              onClick={() => openReplyBox(replySlotId)}
              className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-primary hover:border-accent/40 hover:text-accent"
            >
              <Reply className="h-3 w-3" />
              Reply
            </button>
          )}
          <button
            type="button"
            onClick={() => openIssue(notif.issueKey)}
            className="rounded-md px-2 py-1 text-[11px] text-txt-secondary hover:bg-hover hover:text-txt-primary"
          >
            Open ticket
          </button>
        </div>

        {isReplying && (
          <QuickReplyComposer
            issueKey={notif.issueKey}
            draft={replyDraft}
            isInternal={replyInternal}
            allowInternal={Boolean(parentIssue?.serviceDeskId)}
            submitting={replySubmitting}
            onDraftChange={setReplyDraft}
            onInternalChange={setReplyInternal}
            onSubmit={(e) => void submitQuickReply(e, notif.issueKey, notif.id)}
            onCancel={() => {
              setActiveReplySlot(null);
              setReplyDraft('');
            }}
          />
        )}
      </div>
    );
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      {/* Header + Quick Capture */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
            {getTimeGreeting()}, {currentUser.displayName.split(' ')[0]}
          </h1>
          <p className="mt-0.5 text-xs text-txt-secondary">
            {currentUser.roleTitle ?? 'Engineering Workspace'} · {myAssignedOpen.length} open
            issues requiring focus
          </p>
        </div>

        <form
          onSubmit={(e) => void handleQuickCreate(e)}
          className="flex items-center gap-2 rounded-xl border border-subtle bg-surface p-1.5 shadow-sm"
        >
          <select
            value={quickProject}
            onChange={(e) => setQuickProject(e.target.value)}
            className="rounded-lg bg-elevated px-2.5 py-1.5 text-xs font-mono font-semibold text-txt-primary focus:outline-none"
          >
            {projects.map((p) => (
              <option key={p.key} value={p.key}>
                {p.key}
              </option>
            ))}
          </select>
          <input
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Quick-capture a task assigned to you..."
            className="w-64 sm:w-72 bg-transparent px-2 text-xs text-txt-primary placeholder:text-txt-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickTitle.trim()}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Capture
          </button>
        </form>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="rounded-xl border border-subtle bg-surface density-card">
          <div className="flex items-center justify-between text-xs text-txt-muted">
            <span>Assigned Open</span>
            <Inbox className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-txt-primary">
            {myAssignedOpen.length}
          </div>
          <div className="mt-1 text-[11px] text-txt-muted">Across {projects.length} projects</div>
        </div>

        <button
          type="button"
          onClick={() => {
            setActivityFilter('all');
            setTab('activity');
          }}
          className="rounded-xl border border-subtle bg-surface density-card text-left hover:border-amber-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-txt-muted">
            <span>Needs Attention</span>
            <Bell className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-amber-400">
            {unreadNotifications.length}
          </div>
          <div className="mt-1 text-[11px] text-txt-muted truncate">
            {scopedNeedsReplyCount} waiting on reply ·{' '}
            {scopedMentionCount + scopedSlaRiskCount} mentions/alerts
          </div>
        </button>

        <div className="rounded-xl border border-subtle bg-surface density-card">
          <div className="flex items-center justify-between text-xs text-txt-muted">
            <span>High / Blocker</span>
            <Flame className="h-4 w-4 text-rose-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-rose-400">
            {highPriorityCount}
          </div>
          <div className="mt-1 text-[11px] text-txt-muted">Priority escalation focus</div>
        </div>

        <div className="rounded-xl border border-subtle bg-surface density-card">
          <div className="flex items-center justify-between text-xs text-txt-muted">
            <span>Logged Time</span>
            <Clock className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-txt-primary">
            {totalLoggedSeconds > 0 ? formatDuration(totalLoggedSeconds) : '0m'}
          </div>
          <div className="mt-1 text-[11px] text-txt-muted">{myWorklogs.length} worklog entries</div>
        </div>

        <button
          type="button"
          onClick={() => setTab('approvals')}
          className="rounded-xl border border-subtle bg-surface density-card text-left hover:border-amber-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-txt-muted">
            <span>Pending Approvals</span>
            <ShieldCheck className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-amber-400">
            {pendingApprovals.length}
          </div>
          <div className="mt-1 text-[11px] text-txt-muted">JSM CAB & access sign-off</div>
        </button>
      </div>

      {/* Main Split: Inbox List + Side Notifications/Comments/Time/Assets Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 rounded-2xl border border-subtle bg-surface overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-4 py-3">
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  ['assigned', `Assigned (${myAssignedOpen.length})`],
                  ['activity', `Notifications & Comments (${unreadNotifications.length})`],
                  ['watching', 'Watching'],
                  ['mentioned', 'Mentioned'],
                  ['approvals', `Approvals (${pendingApprovals.length})`],
                  ['recent', 'Recently Updated'],
                ] as Array<[WorkTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    tab === id
                      ? 'bg-accent-subtle text-accent'
                      : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {tab !== 'activity' && tab !== 'recent' && (
                <select
                  value={issueSort}
                  onChange={(e) => setIssueSort(e.target.value as IssueSort)}
                  aria-label="Sort issues"
                  className="rounded-lg border border-subtle bg-elevated px-2 py-1 text-[11px] text-txt-primary focus:border-accent focus:outline-none"
                >
                  <option value="urgency">Sort: Urgency (Needs Reply)</option>
                  <option value="updated">Sort: Recently Updated</option>
                </select>
              )}

              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-txt-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter list..."
                  className="w-40 rounded-lg border border-subtle bg-canvas pl-8 pr-3 py-1 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>

          {tab === 'activity' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle bg-canvas/40 px-4 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['all', `All Alerts (${scopedNotifications.length})`],
                      ['needs-reply', `Needs Reply (${scopedNeedsReplyCount})`],
                      ['mention', `@Mentions (${scopedMentionCount})`],
                      ['comments', `All Comments (${scopedRecentComments.length})`],
                    ] as Array<[ActivityFilter, string]>
                  ).map(([filterId, label]) => (
                    <button
                      key={filterId}
                      type="button"
                      onClick={() => setActivityFilter(filterId)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        activityFilter === filterId
                          ? 'bg-elevated text-txt-primary border border-strong'
                          : 'text-txt-muted hover:text-txt-primary'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <select
                    value={effectiveNotifSource}
                    onChange={(e) => setNotifSourceFilter(e.target.value)}
                    aria-label="Filter notifications by queue"
                    className="max-w-[190px] rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] text-txt-primary focus:border-accent focus:outline-none"
                  >
                    <option value="all">All Sources</option>
                    {hasAnyWatchedSources && (
                      <option value="watched">
                        Watched Queues Only (
                        {liveWatch.watchedDashboardGadgetIds.length +
                          liveWatch.watchedQueueIds.length +
                          liveWatch.watchedProjectKeys.length}
                        )
                      </option>
                    )}
                    {watchableDashboardQueues.length > 0 && (
                      <optgroup label="Imported Dashboard Queues">
                        {watchableDashboardQueues.map((dq) => (
                          <option key={dq.watchId} value={dq.watchId}>
                            {dq.name} ({dq.dashboardName})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {queues.length > 0 && (
                      <optgroup label="Service Queues">
                        {queues.map((q) => (
                          <option key={q.id} value={`queue:${q.id}`}>
                            {q.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  <select
                    value={activitySort}
                    onChange={(e) => setActivitySort(e.target.value as ActivitySort)}
                    aria-label="Sort notifications"
                    className="rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] text-txt-primary focus:border-accent focus:outline-none"
                  >
                    <option value="urgency">Urgency First</option>
                    <option value="newest">Newest First</option>
                  </select>

                  {activityFilter !== 'comments' && (
                    <label className="inline-flex items-center gap-1 text-txt-muted cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hideRead}
                        onChange={(e) => setHideRead(e.target.checked)}
                        className="rounded border-subtle bg-canvas accent-accent"
                      />
                      Hide read
                    </label>
                  )}

                  <button
                    type="button"
                    onClick={markAllRead}
                    disabled={unreadNotifications.length === 0}
                    className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-secondary hover:text-txt-primary disabled:opacity-40"
                  >
                    <CheckCheck className="h-3 w-3" />
                    Mark all read
                  </button>
                </div>
              </div>

              <div className="divide-y divide-subtle">
                {filteredActivityItems.length === 0 ? (
                  <div className="py-14 text-center text-xs text-txt-muted">
                    No matching notifications or comments. You are all caught up!
                  </div>
                ) : activityFilter === 'comments' ? (
                  (filteredActivityItems as RecentCommentItem[]).map(renderCommentCard)
                ) : (
                  (filteredActivityItems as MyWorkNotificationItem[]).map(renderNotificationCard)
                )}
              </div>
            </>
          ) : (
            <div className="divide-y divide-subtle">
              {tabIssues.length === 0 ? (
                <div className="py-14 text-center text-xs text-txt-muted">
                  No issues in this view. You are all caught up!
                </div>
              ) : (
                tabIssues.map((issue) => {
                  const pendingApproval = issue.approvals?.find(
                    (a) => a.finalDecision === 'pending' && a.canAnswerApproval
                  );
                  const firstSla = issue.slas?.[0];
                  const waitingComment = activity.waitingOnMeByIssueKey[issue.key];
                  const latestComment =
                    issue.comments.length > 0
                      ? issue.comments[issue.comments.length - 1]
                      : undefined;

                  return (
                    <div
                      key={issue.key}
                      className="group flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 density-row hover:bg-hover/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openIssue(issue.key)}
                        className="flex flex-1 items-center gap-3 min-w-0 text-left"
                      >
                        <IssueTypeIcon type={issue.issueType} className="h-4 w-4 shrink-0" />
                        <span className="font-mono text-xs font-semibold text-accent shrink-0 w-20">
                          {issue.key}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium text-txt-primary group-hover:text-accent transition-colors">
                            {issue.summary}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-txt-muted">
                            <span>{issue.projectKey}</span>
                            {issue.linkedAssetIds.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-amber-400">
                                <Database className="h-2.5 w-2.5" />
                                {issue.linkedAssetIds.length} asset
                                {issue.linkedAssetIds.length > 1 ? 's' : ''}
                              </span>
                            )}
                            <span>· Updated {formatRelativeTime(issue.updated)}</span>
                            {!waitingComment && issue.comments.length > 0 && latestComment && (
                              <span className="inline-flex items-center gap-1 text-txt-secondary">
                                <MessageSquare className="h-2.5 w-2.5" />
                                {latestComment.author.accountId === currentUser.accountId
                                  ? `You replied ${formatRelativeTime(latestComment.created)}`
                                  : `${issue.comments.length} comment${
                                      issue.comments.length === 1 ? '' : 's'
                                    }`}
                              </span>
                            )}
                          </div>

                          {waitingComment && (
                            <div className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                              <MessageSquare className="h-3 w-3 shrink-0 text-amber-400" />
                              <span className="truncate">
                                Needs reply · {waitingComment.author.displayName.split(' ')[0]}{' '}
                                {formatRelativeTime(waitingComment.created)}: &ldquo;
                                {truncateSnippet(waitingComment.bodyText, 85)}&rdquo;
                              </span>
                            </div>
                          )}
                        </div>
                      </button>

                      {issue.epicKey && (
                        <button
                          type="button"
                          onClick={() => openIssue(issue.epicKey!)}
                          title={`Open Epic ${issue.epicKey}`}
                          className="hidden sm:inline-block rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-violet-300 border border-violet-500/25 hover:bg-violet-500/30 hover:border-violet-400/50 transition-colors shrink-0"
                        >
                          {issue.epicKey}
                        </button>
                      )}

                      <div className="flex items-center gap-2 shrink-0">
                        {firstSla && <SlaCountdownBadge sla={firstSla} compact />}
                        <PriorityBadge priority={issue.priority} showLabel={false} />

                        {pendingApproval ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void answerApproval(issue.key, pendingApproval.id, 'approve')
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void answerApproval(issue.key, pendingApproval.id, 'decline')
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25"
                            >
                              <XCircle className="h-3 w-3" />
                              Decline
                            </button>
                          </div>
                        ) : (
                          <select
                            value={issue.status.name}
                            onChange={(e) => {
                              const found = QUICK_STATUSES.find((s) => s.name === e.target.value);
                              if (found) void transitionIssueStatus(issue.key, found);
                            }}
                            className="rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] text-txt-primary focus:border-accent focus:outline-none"
                          >
                            {!QUICK_STATUSES.some((s) => s.name === issue.status.name) && (
                              <option value={issue.status.name}>{issue.status.name}</option>
                            )}
                            {QUICK_STATUSES.map((s) => (
                              <option key={s.id} value={s.name}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        )}

                        <button
                          type="button"
                          onClick={() => startTimer(issue.key)}
                          title={`Start timer for ${issue.key}`}
                          className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-muted opacity-0 group-hover:opacity-100 hover:border-accent/40 hover:text-accent transition-all"
                        >
                          <Play className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Right Column: Recent Notifications & Comments, Time Logs, CMDB Watchlist */}
        <div className="space-y-5">
          <div className="rounded-2xl border border-subtle bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-txt-muted">
                <Bell className="h-3.5 w-3.5 text-amber-400" />
                Recent Notifications & Comments
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActivityFilter(railMode === 'comments' ? 'comments' : 'all');
                  setTab('activity');
                }}
                className="text-[11px] text-accent hover:underline whitespace-nowrap"
              >
                View all →
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-subtle bg-canvas p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRailMode('notifications')}
                  className={`rounded-md px-2 py-1 font-medium transition-colors ${
                    railMode === 'notifications'
                      ? 'bg-accent-subtle text-accent'
                      : 'text-txt-secondary hover:text-txt-primary'
                  }`}
                >
                  Notifications ({unreadNotifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRailMode('comments')}
                  className={`rounded-md px-2 py-1 font-medium transition-colors ${
                    railMode === 'comments'
                      ? 'bg-accent-subtle text-accent'
                      : 'text-txt-secondary hover:text-txt-primary'
                  }`}
                >
                  Comments ({scopedRecentComments.length})
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRailSort((prev) => (prev === 'urgency' ? 'newest' : 'urgency'))}
                className="rounded-md border border-subtle bg-elevated px-2 py-1 text-[10px] font-medium text-txt-secondary hover:text-txt-primary"
              >
                {railSort === 'urgency' ? 'Urgency' : 'Newest'}
              </button>
            </div>

            {effectiveSourceLabel && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                <span className="truncate font-medium">Filtered: {effectiveSourceLabel}</span>
                <button
                  type="button"
                  onClick={() => setNotifSourceFilter('all')}
                  title="Show all notification sources"
                  aria-label="Clear queue notification filter"
                  className="rounded p-0.5 hover:bg-emerald-500/20 shrink-0"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {railMode === 'notifications' ? (
              railNotifications.length === 0 ? (
                <p className="py-4 text-center text-xs text-txt-muted">
                  No recent notifications requiring attention.
                </p>
              ) : (
                <div className="space-y-2">
                  {railNotifications.map((notif) => {
                    const slotId = `rail:${notif.id}`;
                    const isReplying = activeReplySlot === slotId;
                    const isRead = readSet.has(notif.id);
                    const kindMeta = getKindMeta(notif);
                    const parentIssue = issueByKey.get(notif.issueKey);
                    const canReply =
                      notif.kind === 'mention' ||
                      notif.kind === 'needs-reply' ||
                      notif.kind === 'comment';

                    return (
                      <div
                        key={notif.id}
                        className={`rounded-xl border bg-canvas/50 p-2.5 transition-colors ${getUrgencyBorder(
                          notif.urgency,
                          isRead
                        )}`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold border ${kindMeta.badgeClass}`}
                            >
                              {notif.kind === 'sla-risk' ? (
                                <ShieldAlert className="h-2.5 w-2.5 mr-1" />
                              ) : null}
                              {kindMeta.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => openIssue(notif.issueKey)}
                              className="font-mono text-[11px] font-semibold text-accent hover:underline"
                            >
                              {notif.issueKey}
                            </button>
                            <PriorityBadge priority={notif.priority} showLabel={false} />
                          </div>

                          <div className="flex items-center gap-1 shrink-0 text-[10px] text-txt-muted">
                            <span>{formatRelativeTime(notif.timestamp)}</span>
                            <button
                              type="button"
                              onClick={() => toggleRead(notif.id)}
                              title={isRead ? 'Mark unread' : 'Mark read'}
                              className="rounded p-0.5 hover:bg-hover text-txt-muted hover:text-txt-primary"
                            >
                              <Check className={`h-3 w-3 ${isRead ? 'text-emerald-400' : ''}`} />
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => openIssue(notif.issueKey)}
                          className="mt-1 block w-full text-left"
                        >
                          <div className="truncate text-[11px] font-medium text-txt-secondary hover:text-accent">
                            {notif.issueSummary}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs text-txt-primary">
                            {notif.snippet}
                          </p>
                        </button>

                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-txt-muted">
                          <span className="truncate">
                            {notif.author ? notif.author.displayName : 'Jira SLA Monitor'}
                          </span>
                          {canReply && (
                            <button
                              type="button"
                              onClick={() => openReplyBox(slotId)}
                              className="inline-flex items-center gap-1 rounded border border-subtle bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-txt-primary hover:border-accent/40 hover:text-accent"
                            >
                              <Reply className="h-2.5 w-2.5" />
                              Reply
                            </button>
                          )}
                        </div>

                        {isReplying && (
                          <QuickReplyComposer
                            issueKey={notif.issueKey}
                            draft={replyDraft}
                            isInternal={replyInternal}
                            allowInternal={Boolean(parentIssue?.serviceDeskId)}
                            submitting={replySubmitting}
                            onDraftChange={setReplyDraft}
                            onInternalChange={setReplyInternal}
                            onSubmit={(e) => void submitQuickReply(e, notif.issueKey, notif.id)}
                            onCancel={() => {
                              setActiveReplySlot(null);
                              setReplyDraft('');
                            }}
                            compact
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            ) : railComments.length === 0 ? (
              <p className="py-4 text-center text-xs text-txt-muted">No comments synced yet.</p>
            ) : (
              <div className="space-y-2">
                {railComments.map((cmt) => {
                  const slotId = `rail:${cmt.id}`;
                  const isReplying = activeReplySlot === slotId;
                  const parentIssue = issueByKey.get(cmt.issueKey);

                  return (
                    <div
                      key={cmt.id}
                      className={`rounded-xl border bg-canvas/50 p-2.5 transition-colors ${
                        cmt.waitingOnMe
                          ? getUrgencyBorder(cmt.urgency, false)
                          : 'border-subtle'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => openIssue(cmt.issueKey)}
                            className="font-mono text-[11px] font-semibold text-accent hover:underline"
                          >
                            {cmt.issueKey}
                          </button>
                          <PriorityBadge priority={cmt.priority} showLabel={false} />
                          {cmt.waitingOnMe && (
                            <span className="rounded border border-amber-500/35 bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-300">
                              Needs Reply
                            </span>
                          )}
                          {cmt.isFromMe && (
                            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1 py-0.5 text-[9px] font-semibold text-emerald-300">
                              You
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-txt-muted shrink-0">
                          {formatRelativeTime(cmt.created)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openIssue(cmt.issueKey)}
                        className="mt-1 block w-full text-left"
                      >
                        <div className="truncate text-[11px] font-medium text-txt-secondary hover:text-accent">
                          {cmt.issueSummary}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-txt-primary">
                          {cmt.bodyText}
                        </p>
                      </button>

                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-txt-muted">
                        <span className="truncate">{cmt.author.displayName}</span>
                        <button
                          type="button"
                          onClick={() => openReplyBox(slotId)}
                          className="inline-flex items-center gap-1 rounded border border-subtle bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-txt-primary hover:border-accent/40 hover:text-accent"
                        >
                          <Reply className="h-2.5 w-2.5" />
                          Reply
                        </button>
                      </div>

                      {isReplying && (
                        <QuickReplyComposer
                          issueKey={cmt.issueKey}
                          draft={replyDraft}
                          isInternal={replyInternal}
                          allowInternal={Boolean(parentIssue?.serviceDeskId)}
                          submitting={replySubmitting}
                          onDraftChange={setReplyDraft}
                          onInternalChange={setReplyInternal}
                          onSubmit={(e) => void submitQuickReply(e, cmt.issueKey, cmt.id)}
                          onCancel={() => {
                            setActiveReplySlot(null);
                            setReplyDraft('');
                          }}
                          compact
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-subtle bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                Recent Time Logs
              </h3>
              <span className="font-mono text-xs font-semibold text-accent">
                {formatDuration(totalLoggedSeconds)}
              </span>
            </div>
            {myWorklogs.length === 0 ? (
              <p className="text-xs text-txt-muted">Start a timer on any issue to track time.</p>
            ) : (
              <div className="space-y-2">
                {myWorklogs.slice(0, 5).map((wl) => (
                  <button
                    key={wl.id}
                    type="button"
                    onClick={() => openIssue(wl.issueKey)}
                    className="w-full rounded-xl border border-subtle bg-canvas/50 p-2.5 text-left hover:border-accent/40 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-accent">
                        {wl.issueKey}
                      </span>
                      <span className="rounded bg-accent-subtle px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent">
                        {wl.label}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-xs text-txt-primary">{wl.comment}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-subtle bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                Degraded CMDB Watchlist
              </h3>
              <button
                type="button"
                onClick={() => setActiveView('assets')}
                className="text-[11px] text-accent hover:underline"
              >
                Open Graph →
              </button>
            </div>
            <div className="space-y-2">
              {assetObjects
                .filter((a) => {
                  const tone = classifyAssetStatusTone(a.status, a.statusCategory);
                  return tone === 'degraded' || tone === 'maintenance';
                })
                .map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => useAppStore.getState().openAsset(asset.id, true)}
                    className="flex w-full items-center justify-between rounded-xl border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-left hover:bg-rose-500/10 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-rose-400">
                          {asset.objectKey}
                        </span>
                        <span className="truncate text-xs font-medium text-txt-primary">
                          {asset.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-txt-muted">
                        {asset.objectTypeName} · {asset.connectedIssueKeys.length} linked issue
                        {asset.connectedIssueKeys.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <AssetStatusBadge status={asset.status} category={asset.statusCategory} />
                  </button>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
