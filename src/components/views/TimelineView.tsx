import React, { useMemo, useState } from 'react';
import {
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Loader2,
  Maximize2,
  Plus,
  Search,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  computeAutoTimelineWindow,
  computeBarGeometry,
  createTimelineWindow,
  getTodayMarkerPct,
  jumpTimelineToToday,
  shiftTimelineWindow,
} from '../../utils/timelineUtils';
import { IssueTypeIcon, StatusBadge, UserAvatar } from '../common/Badges';

export const TimelineView: React.FC = () => {
  const {
    issues,
    projects,
    workspaceMode,
    openIssue,
    openCreateIssueModal,
    loadEpicChildrenLive,
  } = useAppStore();

  const [expandedEpics, setExpandedEpics] = useState<Record<string, boolean>>({});
  const [loadedLiveEpics, setLoadedLiveEpics] = useState<Record<string, boolean>>({});
  const [loadingEpicKeys, setLoadingEpicKeys] = useState<Record<string, boolean>>({});

  const [spanMonths, setSpanMonths] = useState<3 | 6>(3);
  const [zoom, setZoom] = useState<'months' | 'weeks'>('months');
  const [anchorMs, setAnchorMs] = useState<number | null>(null);

  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const allEpics = useMemo(
    () => issues.filter((i) => i.issueType === 'Epic'),
    [issues]
  );

  const filteredEpics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEpics.filter((epic) => {
      if (projectFilter !== 'ALL' && epic.projectKey !== projectFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && epic.status.category !== statusFilter) {
        return false;
      }
      if (q) {
        const epicMatches =
          epic.key.toLowerCase().includes(q) ||
          epic.summary.toLowerCase().includes(q);
        const childMatches = issues.some(
          (c) =>
            c.epicKey === epic.key &&
            (c.key.toLowerCase().includes(q) || c.summary.toLowerCase().includes(q))
        );
        if (!epicMatches && !childMatches) {
          return false;
        }
      }
      return true;
    });
  }, [allEpics, issues, projectFilter, statusFilter, searchQuery]);

  const timelineScopeIssues = useMemo(() => {
    const epicKeys = new Set(filteredEpics.map((e) => e.key));
    return issues.filter(
      (iss) => epicKeys.has(iss.key) || (iss.epicKey && epicKeys.has(iss.epicKey))
    );
  }, [filteredEpics, issues]);

  const timelineWindow = useMemo(() => {
    if (anchorMs !== null) {
      return createTimelineWindow(anchorMs, spanMonths);
    }
    return computeAutoTimelineWindow(timelineScopeIssues, spanMonths);
  }, [anchorMs, spanMonths, timelineScopeIssues]);

  const todayPct = useMemo(
    () => getTodayMarkerPct(timelineWindow),
    [timelineWindow]
  );

  const isEpicExpanded = (epicKey: string, index: number): boolean => {
    if (epicKey in expandedEpics) {
      return expandedEpics[epicKey];
    }
    return index < 3;
  };

  const toggleEpic = async (epicKey: string, currentlyExpanded: boolean) => {
    const nextExpanded = !currentlyExpanded;
    setExpandedEpics((prev) => ({ ...prev, [epicKey]: nextExpanded }));

    if (
      nextExpanded &&
      workspaceMode === 'live' &&
      !loadedLiveEpics[epicKey] &&
      !loadingEpicKeys[epicKey]
    ) {
      setLoadingEpicKeys((prev) => ({ ...prev, [epicKey]: true }));
      try {
        await loadEpicChildrenLive(epicKey);
        setLoadedLiveEpics((prev) => ({ ...prev, [epicKey]: true }));
      } finally {
        setLoadingEpicKeys((prev) => ({ ...prev, [epicKey]: false }));
      }
    }
  };

  const handleShift = (deltaMonths: number) => {
    const next = shiftTimelineWindow(timelineWindow, deltaMonths);
    setAnchorMs(next.startMs);
  };

  const handleJumpToday = () => {
    const next = jumpTimelineToToday(spanMonths);
    setAnchorMs(next.startMs);
  };

  const handleFitWindow = () => {
    setAnchorMs(null);
  };

  const rangeLabel =
    timelineWindow.months.length > 0
      ? `${timelineWindow.months[0].label} — ${timelineWindow.months[timelineWindow.months.length - 1].label}`
      : '';

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-surface/80 px-6 py-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <CalendarRange className="h-4 w-4 text-accent" />
          <div>
            <h1 className="text-sm font-semibold text-txt-primary">
              Epics & Delivery Roadmap Timeline
            </h1>
            <p className="text-[11px] text-txt-muted">
              {filteredEpics.length} epic{filteredEpics.length === 1 ? '' : 's'} · {rangeLabel}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Pan & Today / Fit */}
          <div className="inline-flex items-center rounded-lg border border-subtle bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => handleShift(-1)}
              title="Previous month"
              className="rounded-md p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <Crosshair className="h-3 w-3" />
              Today
            </button>
            <button
              type="button"
              onClick={() => handleShift(1)}
              title="Next month"
              className="rounded-md p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            {anchorMs !== null && (
              <button
                type="button"
                onClick={handleFitWindow}
                title="Auto-fit window to visible Epics"
                className="inline-flex items-center gap-1 rounded-md border-l border-subtle px-2 py-1 font-medium text-accent hover:bg-hover"
              >
                <Maximize2 className="h-3 w-3" />
                Fit
              </button>
            )}
          </div>

          {/* Horizon Length */}
          <div className="inline-flex rounded-lg border border-subtle bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSpanMonths(3)}
              className={`rounded-md px-2.5 py-1 font-medium ${
                spanMonths === 3 ? 'bg-accent text-white' : 'text-txt-secondary hover:text-txt-primary'
              }`}
            >
              Quarter (3m)
            </button>
            <button
              type="button"
              onClick={() => setSpanMonths(6)}
              className={`rounded-md px-2.5 py-1 font-medium ${
                spanMonths === 6 ? 'bg-accent text-white' : 'text-txt-secondary hover:text-txt-primary'
              }`}
            >
              Half-Year (6m)
            </button>
          </div>

          {/* Width Scale */}
          <div className="inline-flex rounded-lg border border-subtle bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setZoom('months')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                zoom === 'months' ? 'bg-accent text-white' : 'text-txt-secondary hover:text-txt-primary'
              }`}
            >
              Standard
            </button>
            <button
              type="button"
              onClick={() => setZoom('weeks')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                zoom === 'weeks' ? 'bg-accent text-white' : 'text-txt-secondary hover:text-txt-primary'
              }`}
            >
              Wide
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              openCreateIssueModal({
                issueType: 'Epic',
                projectKey: projectFilter !== 'ALL' ? projectFilter : undefined,
              })
            }
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            New Epic
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 border-b border-subtle bg-sidebar/60 px-6 py-2 shrink-0">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-txt-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter epics or child deliverables..."
            className="w-full rounded-lg border border-subtle bg-canvas pl-8 pr-3 py-1.5 text-xs text-txt-primary outline-none placeholder:text-txt-muted focus:border-accent"
          />
        </div>

        <select
          aria-label="Filter roadmap by project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-xs text-txt-primary outline-none focus:border-accent"
        >
          <option value="ALL">All Projects ({projects.length})</option>
          {projects.map((p) => (
            <option key={p.key} value={p.key}>
              {p.key} — {p.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter roadmap by status category"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-xs text-txt-primary outline-none focus:border-accent"
        >
          <option value="ALL">All Statuses</option>
          <option value="todo">To Do</option>
          <option value="indeterminate">In Progress</option>
          <option value="done">Completed</option>
        </select>
      </div>

      {/* Gantt Grid */}
      <div className="flex-1 overflow-auto">
        <div
          className={
            zoom === 'weeks' || spanMonths === 6 ? 'min-w-[1380px]' : 'min-w-[960px]'
          }
        >
          {/* Timeline Header Row */}
          <div className="sticky top-0 z-20 flex border-b border-subtle bg-elevated">
            <div className="w-[340px] shrink-0 border-r border-subtle px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
              Epic / Deliverable
            </div>
            <div className="relative flex-1 h-10">
              {timelineWindow.months.map((m) => (
                <div
                  key={`${m.label}-${m.startMs}`}
                  style={{ left: `${m.leftPct}%` }}
                  className="absolute top-0 bottom-0 border-l border-subtle px-2.5 py-2.5 text-[11px] font-semibold text-txt-secondary"
                >
                  {m.label}
                </div>
              ))}
              {todayPct !== null && (
                <div
                  style={{ left: `${todayPct}%` }}
                  className="absolute top-0 bottom-0 border-l-2 border-rose-500 z-10"
                >
                  <span className="ml-1 rounded bg-rose-500 px-1 py-0.5 text-[9px] font-bold uppercase text-white">
                    Today
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Epic Rows */}
          {filteredEpics.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="text-sm font-medium text-txt-primary">
                {allEpics.length === 0
                  ? 'No Epics found in workspace'
                  : 'No Epics match current filters'}
              </div>
              <p className="max-w-sm text-xs text-txt-muted">
                {allEpics.length === 0
                  ? 'Create an Epic or sync a Jira project containing Epics to track initiatives here.'
                  : 'Clear the search query or switch project/status filters to view roadmap items.'}
              </p>
              {allEpics.length === 0 ? (
                <button
                  type="button"
                  onClick={() => openCreateIssueModal({ issueType: 'Epic' })}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create First Epic
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setProjectFilter('ALL');
                    setStatusFilter('ALL');
                    setSearchQuery('');
                  }}
                  className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-secondary hover:text-txt-primary"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-subtle">
              {filteredEpics.map((epic, epicIndex) => {
                const q = searchQuery.trim().toLowerCase();
                const allChildren = issues.filter((i) => i.epicKey === epic.key);
                const visibleChildren = q
                  ? allChildren.filter(
                      (c) =>
                        epic.key.toLowerCase().includes(q) ||
                        epic.summary.toLowerCase().includes(q) ||
                        c.key.toLowerCase().includes(q) ||
                        c.summary.toLowerCase().includes(q)
                    )
                  : allChildren;
                const doneCount = allChildren.filter(
                  (c) => c.status.category === 'done'
                ).length;
                const progressPct =
                  allChildren.length > 0
                    ? Math.round((doneCount / allChildren.length) * 100)
                    : 0;
                const expanded = isEpicExpanded(epic.key, epicIndex);
                const isLoadingChildren = Boolean(loadingEpicKeys[epic.key]);
                const epicBar = computeBarGeometry(epic, timelineWindow);

                return (
                  <React.Fragment key={epic.key}>
                    <div className="flex items-center bg-surface/60 hover:bg-hover/50 transition-colors">
                      <div className="w-[340px] shrink-0 border-r border-subtle px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void toggleEpic(epic.key, expanded)}
                            className="rounded p-0.5 text-txt-muted hover:text-txt-primary"
                          >
                            {isLoadingChildren ? (
                              <Loader2 className="h-4 w-4 animate-spin text-accent" />
                            ) : expanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                          <IssueTypeIcon type="Epic" className="h-3.5 w-3.5 shrink-0" />
                          <button
                            type="button"
                            onClick={() => openIssue(epic.key)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold text-violet-600 dark:text-violet-400">
                                {epic.key}
                              </span>
                              <span className="font-mono text-[10px] text-txt-muted tabular-nums">
                                {doneCount}/{allChildren.length} ({progressPct}%)
                              </span>
                            </div>
                            <div className="truncate text-xs font-semibold text-txt-primary hover:text-accent">
                              {epic.summary}
                            </div>
                          </button>
                        </div>
                      </div>

                      <div className="relative flex-1 h-14">
                        {timelineWindow.months.map((m) => (
                          <div
                            key={`grid-${epic.key}-${m.startMs}`}
                            style={{ left: `${m.leftPct}%` }}
                            className="pointer-events-none absolute top-0 bottom-0 border-l border-subtle/40"
                          />
                        ))}
                        {todayPct !== null && (
                          <div
                            style={{ left: `${todayPct}%` }}
                            className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-rose-500/40"
                          />
                        )}
                        {epicBar.visible ? (
                          <button
                            type="button"
                            onClick={() => openIssue(epic.key)}
                            style={{
                              left: `${epicBar.leftPct}%`,
                              width: `${epicBar.widthPct}%`,
                            }}
                            title={
                              epicBar.hasExplicitDates
                                ? `${epic.startDate ?? ''} -> ${epic.dueDate ?? ''}`
                                : 'No start/due dates set (showing estimated span)'
                            }
                            className={`absolute top-3.5 h-7 overflow-hidden border border-violet-500/40 bg-violet-500/15 px-2.5 text-left hover:bg-violet-500/25 transition-colors ${
                              epicBar.clippedLeft ? 'rounded-l-none border-l-dashed' : 'rounded-l-lg'
                            } ${
                              epicBar.clippedRight ? 'rounded-r-none border-r-dashed' : 'rounded-r-lg'
                            } ${!epicBar.hasExplicitDates ? 'border-dashed' : ''}`}
                          >
                            <div
                              style={{ width: `${progressPct}%` }}
                              className="absolute inset-y-0 left-0 bg-violet-500/30"
                            />
                            <span className="relative z-10 flex items-center justify-between text-[11px] font-semibold text-txt-primary truncate">
                              <span className="truncate">{epic.summary}</span>
                            </span>
                          </button>
                        ) : (
                          <div className="flex h-full items-center px-3 text-[11px] italic text-txt-muted">
                            Outside visible window
                          </div>
                        )}
                      </div>
                    </div>

                    {expanded &&
                      visibleChildren.map((child) => {
                        const childBar = computeBarGeometry(child, timelineWindow);
                        const barCls =
                          child.status.category === 'done'
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                            : child.status.category === 'indeterminate'
                              ? 'border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-200'
                              : 'border-strong bg-elevated text-txt-secondary';

                        return (
                          <div
                            key={child.key}
                            className="flex items-center hover:bg-hover/40 transition-colors"
                          >
                            <div className="w-[340px] shrink-0 border-r border-subtle pl-10 pr-4 py-2">
                              <button
                                type="button"
                                onClick={() => openIssue(child.key)}
                                className="flex w-full items-center justify-between gap-2 text-left"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <IssueTypeIcon
                                    type={child.issueType}
                                    className="h-3 w-3 shrink-0"
                                  />
                                  <span className="font-mono text-[11px] text-accent shrink-0">
                                    {child.key}
                                  </span>
                                  <span className="truncate text-xs text-txt-secondary hover:text-txt-primary">
                                    {child.summary}
                                  </span>
                                </div>
                                <UserAvatar user={child.assignee} size="xs" />
                              </button>
                            </div>

                            <div className="relative flex-1 h-10">
                              {timelineWindow.months.map((m) => (
                                <div
                                  key={`grid-${child.key}-${m.startMs}`}
                                  style={{ left: `${m.leftPct}%` }}
                                  className="pointer-events-none absolute top-0 bottom-0 border-l border-subtle/30"
                                />
                              ))}
                              {todayPct !== null && (
                                <div
                                  style={{ left: `${todayPct}%` }}
                                  className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-rose-500/30"
                                />
                              )}
                              {childBar.visible && (
                                <button
                                  type="button"
                                  onClick={() => openIssue(child.key)}
                                  style={{
                                    left: `${childBar.leftPct}%`,
                                    width: `${childBar.widthPct}%`,
                                  }}
                                  className={`absolute top-2 flex h-6 items-center justify-between border px-2 text-[10px] font-medium hover:brightness-110 transition-all ${barCls} ${
                                    childBar.clippedLeft ? 'rounded-l-none' : 'rounded-l-md'
                                  } ${
                                    childBar.clippedRight ? 'rounded-r-none' : 'rounded-r-md'
                                  } ${!childBar.hasExplicitDates ? 'border-dashed' : ''}`}
                                >
                                  <span className="truncate">{child.key}</span>
                                  <StatusBadge status={child.status} compact />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
