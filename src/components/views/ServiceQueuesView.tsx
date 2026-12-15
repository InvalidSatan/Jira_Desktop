import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bell,
  CheckCircle2,
  ChevronDown,
  Database,
  Headphones,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { STATUS_CATALOG } from '../../data/demoData';
import { dataService } from '../../services/dataService';
import type { Issue, IssueStatus, IssueTransitionOption, PriorityName } from '../../shared/types';
import { isSelectedScopeMode, normalizeLiveWatch } from '../../shared/liveWatchConfig';
import { useAppStore } from '../../store/useAppStore';
import { formatRelativeTime } from '../../utils/formatters';
import { evaluateJql } from '../../utils/queryEngine';
import {
  IssueTypeIcon,
  PriorityBadge,
  SlaCountdownBadge,
  StatusBadge,
  UserAvatar,
} from '../common/Badges';
import { TransitionFieldsModal } from '../common/TransitionFieldsModal';

type TriageChip = 'unassigned' | 'breached' | 'needsReply' | 'mine';
type QueueSortMode = 'queue' | 'sla' | 'priority' | 'updated';

const PRIORITY_RANK: Record<PriorityName, number> = {
  Highest: 5,
  High: 4,
  Medium: 3,
  Low: 2,
  Lowest: 1,
};

const DEMO_QUEUE_STATUSES: IssueStatus[] = [
  STATUS_CATALOG.waitingSupport,
  STATUS_CATALOG.investigating,
  STATUS_CATALOG.inProgress,
  { id: 'st-wait-customer', name: 'Waiting for Customer', category: 'todo' },
  STATUS_CATALOG.waitingApproval,
  { id: 'st-escalated', name: 'Escalated', category: 'indeterminate' },
  STATUS_CATALOG.resolved,
  STATUS_CATALOG.done,
];

function issueNeedsReply(issue: Issue, currentAccountId: string): boolean {
  if (issue.status.category === 'done') return false;
  if (issue.mentionedMe) return true;
  const publicComments = issue.comments.filter((c) => !c.isInternal);
  if (publicComments.length > 0) {
    const latest = publicComments.reduce((a, b) =>
      new Date(b.created).getTime() > new Date(a.created).getTime() ? b : a
    );
    if (latest.author.accountId !== currentAccountId) return true;
  }
  return issue.status.name.toLowerCase().includes('waiting for support');
}

function getSlaUrgencySortValue(issue: Issue): number {
  const ongoing = (issue.slas ?? [])
    .map((s) => s.ongoingCycle)
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  if (ongoing.length === 0) return Number.POSITIVE_INFINITY;
  let minVal = Number.POSITIVE_INFINITY;
  for (const cycle of ongoing) {
    if (cycle.breached) {
      // Breached SLAs sort first, ordered by most overdue (negative remainingMillis or elapsed excess)
      const rank = -1e15 + cycle.remainingMillis;
      if (rank < minVal) minVal = rank;
    } else if (cycle.remainingMillis < minVal) {
      minVal = cycle.remainingMillis;
    }
  }
  return minVal;
}

export const ServiceQueuesView: React.FC = () => {
  const {
    workspaceMode,
    serviceDesks,
    queues,
    queueIssuesByQueueId,
    queueIssuesLoading,
    queueIssuesLoadingMore,
    queuesRefreshing,
    issues,
    assetObjects,
    users,
    currentUser,
    preferences,
    openIssue,
    openAsset,
    openCreateIssueModal,
    answerApproval,
    updateIssue,
    transitionIssueStatus,
    toggleWatchQueue,
    loadLiveQueueIssues,
    refreshLiveQueues,
  } = useAppStore();

  const liveWatch = normalizeLiveWatch(preferences.liveWatch);
  const isQueueWatched = (queueId: string) =>
    isSelectedScopeMode(liveWatch.scopeMode) &&
    liveWatch.watchedQueueIds.includes(queueId);

  const [selectedDeskId, setSelectedDeskId] = useState(serviceDesks[0]?.id ?? '');
  const [selectedQueueId, setSelectedQueueId] = useState(queues[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [activeChips, setActiveChips] = useState<Record<TriageChip, boolean>>({
    unassigned: false,
    breached: false,
    needsReply: false,
    mine: false,
  });
  const [sortMode, setSortMode] = useState<QueueSortMode>('queue');

  // Inline quick-status transition state
  const [openStatusMenuKey, setOpenStatusMenuKey] = useState<string | null>(null);
  const [menuTransitions, setMenuTransitions] = useState<IssueTransitionOption[]>([]);
  const [menuTransitionsLoading, setMenuTransitionsLoading] = useState(false);
  const [pendingTransitionModal, setPendingTransitionModal] = useState<{
    issueKey: string;
    transition: IssueTransitionOption;
  } | null>(null);
  const statusMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (serviceDesks.length === 0) return;
    if (!selectedDeskId || !serviceDesks.some((d) => d.id === selectedDeskId)) {
      setSelectedDeskId(serviceDesks[0].id);
    }
  }, [serviceDesks, selectedDeskId]);

  const activeDesk =
    serviceDesks.find((d) => d.id === selectedDeskId) ?? serviceDesks[0];

  const deskQueues = useMemo(
    () => queues.filter((q) => !selectedDeskId || q.serviceDeskId === selectedDeskId),
    [queues, selectedDeskId]
  );

  useEffect(() => {
    if (deskQueues.length === 0) return;
    if (!selectedQueueId || !deskQueues.some((q) => q.id === selectedQueueId)) {
      setSelectedQueueId(deskQueues[0].id);
    }
  }, [deskQueues, selectedQueueId]);

  const activeQueue = deskQueues.find((q) => q.id === selectedQueueId) ?? deskQueues[0];

  useEffect(() => {
    if (workspaceMode !== 'live' || !activeQueue) return;
    void loadLiveQueueIssues(activeQueue.serviceDeskId, activeQueue.id);
  }, [workspaceMode, activeQueue?.serviceDeskId, activeQueue?.id, loadLiveQueueIssues]);

  useEffect(() => {
    if (!openStatusMenuKey) return;
    const onPointerDown = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setOpenStatusMenuKey(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenStatusMenuKey(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openStatusMenuKey]);

  const searchAllUsers = useCallback(
    async (query: string) => {
      if (workspaceMode !== 'live') return [];
      const res = await dataService.searchUsersLive(query);
      return res.ok ? res.users : [];
    },
    [workspaceMode]
  );

  const liveQueueEntry = activeQueue ? queueIssuesByQueueId[activeQueue.id] : undefined;
  const isWaitingInitialLiveQueue =
    workspaceMode === 'live' &&
    Boolean(activeQueue) &&
    !liveQueueEntry &&
    queueIssuesLoading;

  const baseQueueIssues = useMemo(() => {
    if (!activeQueue) {
      return issues.filter((i) => i.serviceDeskId || i.projectKey === 'ITSD');
    }

    let matched: Issue[];
    if (workspaceMode === 'live' && liveQueueEntry) {
      const issueMap = new Map(issues.map((i) => [i.key, i]));
      matched = liveQueueEntry.issueKeys
        .map((k) => issueMap.get(k))
        .filter((i): i is Issue => Boolean(i));
    } else {
      matched = evaluateJql(issues, activeQueue.jql, currentUser.accountId).results;
      if (activeQueue.id === 'q-approvals') {
        matched = issues.filter(
          (i) =>
            i.status.category !== 'done' &&
            i.approvals?.some((a) => a.finalDecision === 'pending')
        );
      }
    }

    const q = search.trim().toLowerCase();
    if (!q) return matched;
    return matched.filter(
      (i) =>
        i.key.toLowerCase().includes(q) ||
        i.summary.toLowerCase().includes(q) ||
        (i.requestType?.toLowerCase().includes(q) ?? false)
    );
  }, [workspaceMode, activeQueue, liveQueueEntry, issues, currentUser.accountId, search]);

  const chipCounts = useMemo(
    () => ({
      unassigned: baseQueueIssues.filter((i) => !i.assignee).length,
      breached: baseQueueIssues.filter((i) =>
        i.slas?.some((s) => s.ongoingCycle?.breached)
      ).length,
      needsReply: baseQueueIssues.filter((i) =>
        issueNeedsReply(i, currentUser.accountId)
      ).length,
      mine: baseQueueIssues.filter((i) => i.assignee?.accountId === currentUser.accountId)
        .length,
    }),
    [baseQueueIssues, currentUser.accountId]
  );

  const hasAnyChip = Object.values(activeChips).some(Boolean);

  const queueIssues = useMemo(() => {
    const filtered = baseQueueIssues.filter((issue) => {
      if (activeChips.unassigned && issue.assignee) return false;
      if (activeChips.breached && !issue.slas?.some((s) => s.ongoingCycle?.breached)) {
        return false;
      }
      if (activeChips.needsReply && !issueNeedsReply(issue, currentUser.accountId)) {
        return false;
      }
      if (activeChips.mine && issue.assignee?.accountId !== currentUser.accountId) {
        return false;
      }
      return true;
    });

    if (sortMode === 'queue') return filtered;

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortMode === 'sla') {
        const aRank = getSlaUrgencySortValue(a);
        const bRank = getSlaUrgencySortValue(b);
        if (aRank !== bRank) return aRank - bRank;
        return (PRIORITY_RANK[b.priority] ?? 0) - (PRIORITY_RANK[a.priority] ?? 0);
      }
      if (sortMode === 'priority') {
        const diff = (PRIORITY_RANK[b.priority] ?? 0) - (PRIORITY_RANK[a.priority] ?? 0);
        if (diff !== 0) return diff;
        return new Date(b.updated).getTime() - new Date(a.updated).getTime();
      }
      // updated
      return new Date(b.updated).getTime() - new Date(a.updated).getTime();
    });
    return sorted;
  }, [baseQueueIssues, activeChips, sortMode, currentUser.accountId]);

  const hasSearchOrChipFilter = search.trim().length > 0 || hasAnyChip;
  const authoritativeQueueTotal =
    workspaceMode === 'live'
      ? liveQueueEntry?.total ?? activeQueue?.issueCount ?? baseQueueIssues.length
      : hasSearchOrChipFilter
      ? activeQueue?.issueCount ?? baseQueueIssues.length
      : baseQueueIssues.length;

  const breachedCount = baseQueueIssues.filter((i) =>
    i.slas?.some((s) => s.ongoingCycle?.breached)
  ).length;
  const pendingApprovalCount = baseQueueIssues.filter((i) =>
    i.approvals?.some((a) => a.finalDecision === 'pending')
  ).length;

  const toggleChip = (chip: TriageChip) => {
    setActiveChips((prev) => ({ ...prev, [chip]: !prev[chip] }));
  };

  const handleOpenQuickStatusMenu = async (issue: Issue, e: React.MouseEvent) => {
    e.stopPropagation();
    if (openStatusMenuKey === issue.key) {
      setOpenStatusMenuKey(null);
      return;
    }
    setOpenStatusMenuKey(issue.key);
    setMenuTransitions([]);

    if (workspaceMode === 'live') {
      setMenuTransitionsLoading(true);
      const opts = await dataService.getTransitions(issue.key);
      setMenuTransitions(opts);
      setMenuTransitionsLoading(false);
    }
  };

  const handleSelectLiveTransition = (issueKey: string, opt: IssueTransitionOption) => {
    setOpenStatusMenuKey(null);
    const needsScreen =
      (opt.fields ?? []).some((f) => f.required) ||
      (Boolean(opt.hasScreen) && (opt.fields?.length ?? 0) > 0);
    if (needsScreen) {
      setPendingTransitionModal({ issueKey, transition: opt });
    } else {
      void transitionIssueStatus(issueKey, opt.toStatus, opt.id);
    }
  };

  const canLoadMoreLive =
    workspaceMode === 'live' &&
    Boolean(activeQueue) &&
    Boolean(liveQueueEntry) &&
    !liveQueueEntry!.isLastPage;

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Queue Navigation */}
      <aside className="w-64 shrink-0 border-r border-subtle bg-sidebar/60 p-3 flex flex-col overflow-y-auto space-y-4">
        <div>
          <label className="block px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
            Service Desk Project
          </label>
          <select
            value={selectedDeskId}
            onChange={(e) => setSelectedDeskId(e.target.value)}
            className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-2 text-xs font-semibold text-txt-primary focus:border-accent focus:outline-none"
          >
            {serviceDesks.length === 0 ? (
              <option value="">No Service Desks Found</option>
            ) : (
              serviceDesks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.projectKey} — {d.projectName}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
            Queues
          </div>
          <div className="space-y-1">
            {deskQueues.map((q) => {
              const active = activeQueue?.id === q.id;
              const watched = isQueueWatched(q.id);
              return (
                <div
                  key={q.id}
                  className={`group flex items-center gap-1 rounded-lg pr-1 transition-colors ${
                    active
                      ? 'bg-accent-subtle text-txt-primary font-semibold'
                      : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedQueueId(q.id)}
                    className="flex flex-1 items-center justify-between gap-2 px-2.5 py-2 text-xs min-w-0 text-left"
                  >
                    <span className="truncate">{q.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums shrink-0 ${
                        q.id === 'q-sla-risk' && q.issueCount > 0
                          ? 'bg-rose-500/20 text-rose-700 dark:text-rose-400'
                          : 'bg-elevated text-txt-muted'
                      }`}
                    >
                      {q.issueCount.toLocaleString()}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleWatchQueue(q.id)}
                    title={
                      watched
                        ? `Stop watching "${q.name}" alerts`
                        : `Watch "${q.name}" for live alerts`
                    }
                    aria-label={
                      watched ? `Stop watching queue ${q.name}` : `Watch queue ${q.name}`
                    }
                    className={`rounded-md p-1 transition-all shrink-0 ${
                      watched
                        ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25'
                        : 'text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-elevated hover:text-txt-primary'
                    }`}
                  >
                    <Bell className={`h-3 w-3 ${watched ? 'fill-current' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Main Queue Workspace */}
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-surface/80 px-6 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Headphones className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-txt-primary truncate">
                {activeQueue?.name ?? 'Service Management Queue'}
              </h1>
              <p className="text-[11px] text-txt-muted font-mono truncate">
                {activeQueue?.jql ?? `project = ${activeDesk?.projectKey ?? 'ITSD'}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-txt-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tickets..."
                className="w-44 rounded-lg border border-subtle bg-canvas pl-8 pr-3 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>

            {activeQueue && (
              <button
                type="button"
                onClick={() => toggleWatchQueue(activeQueue.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isQueueWatched(activeQueue.id)
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                    : 'border-subtle bg-surface text-txt-secondary hover:border-strong hover:text-txt-primary'
                }`}
              >
                <Bell
                  className={`h-3.5 w-3.5 ${
                    isQueueWatched(activeQueue.id) ? 'fill-current' : ''
                  }`}
                />
                {isQueueWatched(activeQueue.id) ? 'Watching Queue' : 'Watch Queue'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                void refreshLiveQueues(selectedDeskId || undefined);
                if (workspaceMode === 'live' && activeQueue) {
                  void loadLiveQueueIssues(activeQueue.serviceDeskId, activeQueue.id);
                }
              }}
              disabled={queuesRefreshing || queueIssuesLoading}
              title="Refresh queue counts and requests"
              className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs font-medium text-txt-secondary hover:border-strong hover:text-txt-primary disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  queuesRefreshing || queueIssuesLoading ? 'animate-spin text-accent' : ''
                }`}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() =>
                openCreateIssueModal({
                  projectKey: activeDesk?.projectKey ?? 'ITSD',
                  issueType: 'Incident',
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Incident / Request
            </button>
          </div>
        </div>

        {/* SLA Summary Banner & Triage Bar */}
        <div className="border-b border-subtle bg-canvas/50 px-6 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="rounded-lg bg-surface p-2 border border-subtle text-txt-primary font-mono font-semibold tabular-nums">
                  {hasSearchOrChipFilter
                    ? `${queueIssues.length} / ${authoritativeQueueTotal.toLocaleString()}`
                    : authoritativeQueueTotal.toLocaleString()}
                </span>
                <div className="flex flex-col">
                  <span className="text-txt-secondary">Requests in Queue</span>
                  {!hasSearchOrChipFilter && authoritativeQueueTotal > queueIssues.length && (
                    <span className="text-[10px] text-txt-muted font-mono">
                      Loaded {queueIssues.length} of {authoritativeQueueTotal.toLocaleString()}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 border border-rose-500/30 text-rose-700 dark:text-rose-400 font-mono font-semibold tabular-nums">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {breachedCount}
                </span>
                <span className="text-txt-secondary">Breached SLA Timers</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1.5 border border-amber-500/30 text-amber-700 dark:text-amber-400 font-mono font-semibold tabular-nums">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {pendingApprovalCount}
                </span>
                <span className="text-txt-secondary">Awaiting Your Approval</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <ArrowUpDown className="h-3.5 w-3.5 text-txt-muted" />
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as QueueSortMode)}
                aria-label="Sort queue tickets"
                className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                <option value="queue">Sort: Queue Order</option>
                <option value="sla">Sort: SLA Urgency</option>
                <option value="priority">Sort: Priority</option>
                <option value="updated">Sort: Recently Updated</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-txt-muted mr-1">
              Triage:
            </span>
            {(
              [
                { key: 'unassigned', label: 'Unassigned', count: chipCounts.unassigned },
                { key: 'breached', label: 'Breached SLA', count: chipCounts.breached },
                { key: 'needsReply', label: 'Needs Reply', count: chipCounts.needsReply },
                { key: 'mine', label: 'My Tickets', count: chipCounts.mine },
              ] as const
            ).map((chip) => {
              const active = activeChips[chip.key];
              const toneCls = active
                ? chip.key === 'breached'
                  ? 'border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : chip.key === 'needsReply'
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-accent bg-accent-subtle text-accent'
                : 'border-subtle bg-surface text-txt-secondary hover:text-txt-primary hover:border-strong';
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => toggleChip(chip.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${toneCls}`}
                >
                  <span>{chip.label}</span>
                  <span className="font-mono text-[10px] opacity-80 tabular-nums">
                    {chip.count}
                  </span>
                </button>
              );
            })}

            {hasAnyChip && (
              <button
                type="button"
                onClick={() =>
                  setActiveChips({
                    unassigned: false,
                    breached: false,
                    needsReply: false,
                    mine: false,
                  })
                }
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-txt-muted hover:text-txt-primary"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Queue Table */}
        <div className="flex-1 overflow-auto">
          {isWaitingInitialLiveQueue ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-txt-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Loading requests for &ldquo;{activeQueue?.name}&rdquo; from Jira Cloud...
            </div>
          ) : queueIssues.length === 0 ? (
            <div className="py-16 text-center text-xs text-txt-muted">
              {hasAnyChip
                ? 'No requests match the active triage filters.'
                : 'No service requests in this queue.'}
            </div>
          ) : (
            <div className="divide-y divide-subtle">
              {queueIssues.map((issue) => {
                const firstSla = issue.slas?.[0];
                const secondSla = issue.slas?.[1];
                const pendingApproval = issue.approvals?.find(
                  (a) => a.finalDecision === 'pending' && a.canAnswerApproval
                );
                const linkedAssets = assetObjects.filter((a) =>
                  issue.linkedAssetIds.includes(a.id)
                );
                const isAssignedToMe = issue.assignee?.accountId === currentUser.accountId;
                const statusMenuOpen = openStatusMenuKey === issue.key;

                return (
                  <div
                    key={issue.key}
                    className="group flex flex-wrap lg:flex-nowrap items-center justify-between gap-4 px-6 py-3.5 hover:bg-hover/50 transition-colors"
                  >
                    <div className="flex flex-1 items-start gap-3 min-w-0">
                      <IssueTypeIcon type={issue.issueType} className="h-4 w-4 mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openIssue(issue.key)}
                            className="font-mono text-xs font-semibold text-accent hover:underline"
                          >
                            {issue.key}
                          </button>
                          {issue.requestType && (
                            <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-txt-muted border border-subtle">
                              {issue.requestType}
                            </span>
                          )}
                          <StatusBadge status={issue.status} compact />
                          <PriorityBadge priority={issue.priority} showLabel={false} />
                        </div>

                        <button
                          type="button"
                          onClick={() => openIssue(issue.key)}
                          className="mt-1 block text-left text-sm font-medium text-txt-primary group-hover:text-accent transition-colors"
                        >
                          {issue.summary}
                        </button>

                        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-txt-muted">
                          <span>Reporter: {issue.reporter.displayName}</span>
                          <span>Updated {formatRelativeTime(issue.updated)}</span>
                          {linkedAssets.map((ast) => (
                            <button
                              key={ast.id}
                              type="button"
                              onClick={() => openAsset(ast.id, true)}
                              className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 border border-amber-500/25 hover:bg-amber-500/25"
                            >
                              <Database className="h-2.5 w-2.5" />
                              {ast.objectKey} · {ast.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      {firstSla && (
                        <div className="text-right">
                          <div className="text-[10px] text-txt-muted mb-0.5">{firstSla.name}</div>
                          <SlaCountdownBadge sla={firstSla} compact />
                        </div>
                      )}
                      {secondSla && (
                        <div className="text-right">
                          <div className="text-[10px] text-txt-muted mb-0.5">{secondSla.name}</div>
                          <SlaCountdownBadge sla={secondSla} compact />
                        </div>
                      )}

                      {pendingApproval && (
                        <div className="flex items-center gap-1.5 border-l border-subtle pl-3">
                          <button
                            type="button"
                            onClick={() =>
                              void answerApproval(issue.key, pendingApproval.id, 'approve')
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void answerApproval(issue.key, pendingApproval.id, 'decline')
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/25"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Decline
                          </button>
                        </div>
                      )}

                      {/* Inline Quick Triage Controls */}
                      <div className="flex items-center gap-1.5 border-l border-subtle pl-2.5">
                        {!isAssignedToMe && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void updateIssue(issue.key, { assignee: currentUser });
                            }}
                            title="Assign ticket to me"
                            className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-txt-secondary hover:border-accent/50 hover:text-accent transition-colors"
                          >
                            <UserCheck className="h-3 w-3" />
                            Assign to me
                          </button>
                        )}

                        <div
                          className="relative"
                          ref={statusMenuOpen ? statusMenuRef : undefined}
                        >
                          <button
                            type="button"
                            onClick={(e) => void handleOpenQuickStatusMenu(issue, e)}
                            title="Change status"
                            className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-txt-secondary hover:border-strong hover:text-txt-primary transition-colors"
                          >
                            Status
                            <ChevronDown className="h-3 w-3" />
                          </button>

                          {statusMenuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-full z-30 mt-1 w-52 rounded-xl border border-strong bg-elevated p-1 shadow-xl"
                            >
                              {workspaceMode === 'live' ? (
                                menuTransitionsLoading ? (
                                  <div className="flex items-center gap-2 px-2.5 py-2 text-xs text-txt-muted">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                                    Loading transitions...
                                  </div>
                                ) : menuTransitions.length === 0 ? (
                                  <div className="px-2.5 py-2 text-xs text-txt-muted">
                                    No workflow transitions available.
                                  </div>
                                ) : (
                                  menuTransitions.map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => handleSelectLiveTransition(issue.key, opt)}
                                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-txt-primary hover:bg-hover"
                                    >
                                      <span className="truncate">{opt.toStatus.name}</span>
                                      <span className="text-[10px] text-txt-muted shrink-0">
                                        {opt.name}
                                      </span>
                                    </button>
                                  ))
                                )
                              ) : (
                                DEMO_QUEUE_STATUSES.filter(
                                  (st) => st.name.toLowerCase() !== issue.status.name.toLowerCase()
                                ).map((st) => (
                                  <button
                                    key={st.id}
                                    type="button"
                                    onClick={() => {
                                      setOpenStatusMenuKey(null);
                                      void transitionIssueStatus(issue.key, st);
                                    }}
                                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-txt-primary hover:bg-hover"
                                  >
                                    {st.name}
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <UserAvatar user={issue.assignee} size="sm" />
                    </div>
                  </div>
                );
              })}

              {canLoadMoreLive && activeQueue && liveQueueEntry && (
                <div className="flex items-center justify-between bg-canvas/40 px-6 py-3 text-xs text-txt-muted">
                  <span className="font-mono">
                    Loaded {liveQueueEntry.issueKeys.length.toLocaleString()} of{' '}
                    {liveQueueEntry.total.toLocaleString()} requests
                  </span>
                  <button
                    type="button"
                    disabled={queueIssuesLoadingMore}
                    onClick={() =>
                      void loadLiveQueueIssues(activeQueue.serviceDeskId, activeQueue.id, true)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-primary hover:border-accent/50 disabled:opacity-50"
                  >
                    {queueIssuesLoadingMore && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    )}
                    {queueIssuesLoadingMore ? 'Loading more...' : 'Load More'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <TransitionFieldsModal
        open={Boolean(pendingTransitionModal)}
        issueKey={pendingTransitionModal?.issueKey ?? ''}
        transition={pendingTransitionModal?.transition ?? null}
        users={users}
        onSearchUsers={workspaceMode === 'live' ? searchAllUsers : undefined}
        onCancel={() => setPendingTransitionModal(null)}
        onConfirm={async (fieldsPayload, comment) => {
          if (!pendingTransitionModal) return;
          const { issueKey, transition } = pendingTransitionModal;
          setPendingTransitionModal(null);
          await transitionIssueStatus(
            issueKey,
            transition.toStatus,
            transition.id,
            fieldsPayload,
            comment
          );
        }}
      />
    </div>
  );
};
