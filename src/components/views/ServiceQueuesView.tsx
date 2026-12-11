import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Database,
  Headphones,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { Issue } from '../../shared/types';
import { normalizeLiveWatch } from '../../shared/liveWatchConfig';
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

export const ServiceQueuesView: React.FC = () => {
  const {
    workspaceMode,
    serviceDesks,
    queues,
    queueIssuesByQueueId,
    queueIssuesLoading,
    queuesRefreshing,
    issues,
    assetObjects,
    currentUser,
    preferences,
    openIssue,
    openAsset,
    openCreateIssueModal,
    answerApproval,
    toggleWatchQueue,
    loadLiveQueueIssues,
    refreshLiveQueues,
  } = useAppStore();

  const liveWatch = normalizeLiveWatch(preferences.liveWatch);
  const isQueueWatched = (queueId: string) =>
    liveWatch.scopeMode === 'selected-queues' &&
    liveWatch.watchedQueueIds.includes(queueId);

  const [selectedDeskId, setSelectedDeskId] = useState(serviceDesks[0]?.id ?? '');
  const [selectedQueueId, setSelectedQueueId] = useState(queues[0]?.id ?? '');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (serviceDesks.length === 0) return;
    if (!selectedDeskId || !serviceDesks.some((d) => d.id === selectedDeskId)) {
      setSelectedDeskId(serviceDesks[0].id);
    }
  }, [serviceDesks, selectedDeskId]);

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

  const liveQueueEntry = activeQueue ? queueIssuesByQueueId[activeQueue.id] : undefined;
  const isWaitingInitialLiveQueue =
    workspaceMode === 'live' &&
    Boolean(activeQueue) &&
    !liveQueueEntry &&
    queueIssuesLoading;

  const queueIssues = useMemo(() => {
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

  const hasSearchFilter = search.trim().length > 0;
  const authoritativeQueueTotal =
    workspaceMode === 'live'
      ? liveQueueEntry?.total ?? activeQueue?.issueCount ?? queueIssues.length
      : hasSearchFilter
      ? activeQueue?.issueCount ?? queueIssues.length
      : queueIssues.length;

  const breachedCount = queueIssues.filter((i) =>
    i.slas?.some((s) => s.ongoingCycle?.breached)
  ).length;
  const pendingApprovalCount = queueIssues.filter((i) =>
    i.approvals?.some((a) => a.finalDecision === 'pending')
  ).length;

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
                          ? 'bg-rose-500/20 text-rose-400'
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
                        ? 'text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25'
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
            <Headphones className="h-5 w-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-txt-primary truncate">
                {activeQueue?.name ?? 'Service Management Queue'}
              </h1>
              <p className="text-[11px] text-txt-muted font-mono truncate">
                {activeQueue?.jql ?? 'project = ITSD'}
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
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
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
                  projectKey: serviceDesks[0]?.projectKey ?? 'ITSD',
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

        {/* SLA Summary Banner */}
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2 border-b border-subtle bg-canvas/50 px-6 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="rounded-lg bg-surface p-2 border border-subtle text-txt-primary font-mono font-semibold tabular-nums">
              {hasSearchFilter
                ? `${queueIssues.length} / ${authoritativeQueueTotal.toLocaleString()}`
                : authoritativeQueueTotal.toLocaleString()}
            </span>
            <div className="flex flex-col">
              <span className="text-txt-secondary">Requests in Queue</span>
              {!hasSearchFilter && authoritativeQueueTotal > queueIssues.length && (
                <span className="text-[10px] text-txt-muted font-mono">
                  Showing {queueIssues.length} of {authoritativeQueueTotal.toLocaleString()}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 border border-rose-500/30 text-rose-400 font-mono font-semibold tabular-nums">
              <AlertTriangle className="h-3.5 w-3.5" />
              {breachedCount}
            </span>
            <span className="text-txt-secondary">Breached SLA Timers</span>
          </div>
          <div className="flex items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1.5 border border-amber-500/30 text-amber-400 font-mono font-semibold tabular-nums">
              <ShieldCheck className="h-3.5 w-3.5" />
              {pendingApprovalCount}
            </span>
            <span className="text-txt-secondary">Awaiting Your Approval</span>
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
              No service requests in this queue.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {queueIssues.map((issue) => {
                const firstSla = issue.slas?.[0];
                const secondSla = issue.slas?.[1];
                const pendingApproval = issue.approvals?.find(
                  (a) => a.finalDecision === 'pending' && a.canAnswerApproval
                );
                const linkedAssets = assetObjects.filter((a) =>
                  issue.linkedAssetIds.includes(a.id)
                );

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
                              className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 border border-amber-500/25 hover:bg-amber-500/25"
                            >
                              <Database className="h-2.5 w-2.5" />
                              {ast.objectKey} · {ast.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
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
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Decline
                          </button>
                        </div>
                      )}

                      <UserAvatar user={issue.assignee} size="sm" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
