import React, { useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { IssueTypeIcon, StatusBadge, UserAvatar } from '../common/Badges';

const TIMELINE_START = new Date('2026-11-15T00:00:00Z').getTime();
const TIMELINE_END = new Date('2027-02-05T00:00:00Z').getTime();
const TOTAL_SPAN_MS = TIMELINE_END - TIMELINE_START;

function pctPosition(dateStr?: string, fallbackOffsetDays = 0): number {
  const ts = dateStr
    ? new Date(dateStr).getTime()
    : Date.now() + fallbackOffsetDays * 86400000;
  const clamped = Math.min(Math.max(ts, TIMELINE_START), TIMELINE_END);
  return ((clamped - TIMELINE_START) / TOTAL_SPAN_MS) * 100;
}

export const TimelineView: React.FC = () => {
  const { issues, openIssue, openCreateIssueModal } = useAppStore();
  const [expandedEpics, setExpandedEpics] = useState<Record<string, boolean>>({
    'PLAT-100': true,
    'INFRA-140': true,
    'SEC-400': true,
  });
  const [zoom, setZoom] = useState<'months' | 'weeks'>('months');

  const epics = useMemo(() => issues.filter((i) => i.issueType === 'Epic'), [issues]);

  const months = [
    { label: 'Nov 2026', start: '2026-11-15' },
    { label: 'Dec 2026', start: '2026-12-01' },
    { label: 'Jan 2027', start: '2027-01-01' },
    { label: 'Feb 2027', start: '2027-02-01' },
  ];

  const todayPct = pctPosition(new Date().toISOString().slice(0, 10));

  const toggleEpic = (key: string) =>
    setExpandedEpics((prev) => ({ ...prev, [key]: prev[key] === false }));

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-surface/80 px-6 py-3.5">
        <div className="flex items-center gap-2.5">
          <CalendarRange className="h-4 w-4 text-accent" />
          <div>
            <h1 className="text-sm font-semibold text-txt-primary">
              Epics & Delivery Roadmap Timeline
            </h1>
            <p className="text-[11px] text-txt-muted">
              Multi-project initiatives, dependencies & child milestone progress
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-subtle bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setZoom('months')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                zoom === 'months' ? 'bg-accent text-white' : 'text-txt-secondary'
              }`}
            >
              Months
            </button>
            <button
              type="button"
              onClick={() => setZoom('weeks')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                zoom === 'weeks' ? 'bg-accent text-white' : 'text-txt-secondary'
              }`}
            >
              Wide
            </button>
          </div>
          <button
            type="button"
            onClick={() => openCreateIssueModal({ issueType: 'Epic' })}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            New Epic
          </button>
        </div>
      </div>

      {/* Gantt Grid */}
      <div className="flex-1 overflow-auto">
        <div className={zoom === 'weeks' ? 'min-w-[1300px]' : 'min-w-[960px]'}>
          {/* Timeline Header Row */}
          <div className="sticky top-0 z-20 flex border-b border-subtle bg-elevated">
            <div className="w-[340px] shrink-0 border-r border-subtle px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
              Epic / Deliverable
            </div>
            <div className="relative flex-1 h-10">
              {months.map((m) => (
                <div
                  key={m.label}
                  style={{ left: `${pctPosition(m.start)}%` }}
                  className="absolute top-0 bottom-0 border-l border-subtle px-2.5 py-2.5 text-[11px] font-semibold text-txt-secondary"
                >
                  {m.label}
                </div>
              ))}
              <div
                style={{ left: `${todayPct}%` }}
                className="absolute top-0 bottom-0 border-l-2 border-rose-500 z-10"
              >
                <span className="ml-1 rounded bg-rose-500 px-1 py-0.5 text-[9px] font-bold uppercase text-white">
                  Today
                </span>
              </div>
            </div>
          </div>

          {/* Epic Rows */}
          {epics.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="text-sm font-medium text-txt-primary">
                No Epics found in workspace
              </div>
              <p className="max-w-sm text-xs text-txt-muted">
                Create an Epic or sync a Jira project containing Epics to track initiatives here.
              </p>
              <button
                type="button"
                onClick={() => openCreateIssueModal({ issueType: 'Epic' })}
                className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Create First Epic
              </button>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {epics.map((epic) => {
                const children = issues.filter((i) => i.epicKey === epic.key);
                const doneCount = children.filter((c) => c.status.category === 'done').length;
                const progressPct =
                  children.length > 0 ? Math.round((doneCount / children.length) * 100) : 0;
                const expanded = expandedEpics[epic.key] !== false;

              const epicStartPct = pctPosition(epic.startDate, -10);
              const epicEndPct = pctPosition(epic.dueDate, 14);
              const epicWidthPct = Math.max(epicEndPct - epicStartPct, 6);

              return (
                <React.Fragment key={epic.key}>
                  <div className="flex items-center bg-surface/60 hover:bg-hover/50 transition-colors">
                    <div className="w-[340px] shrink-0 border-r border-subtle px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleEpic(epic.key)}
                          className="rounded p-0.5 text-txt-muted hover:text-txt-primary"
                        >
                          {expanded ? (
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
                            <span className="font-mono text-[11px] font-semibold text-violet-400">
                              {epic.key}
                            </span>
                            <span className="font-mono text-[10px] text-txt-muted tabular-nums">
                              {doneCount}/{children.length} ({progressPct}%)
                            </span>
                          </div>
                          <div className="truncate text-xs font-semibold text-txt-primary hover:text-accent">
                            {epic.summary}
                          </div>
                        </button>
                      </div>
                    </div>

                    <div className="relative flex-1 h-14">
                      <div
                        style={{ left: `${todayPct}%` }}
                        className="absolute top-0 bottom-0 border-l border-dashed border-rose-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => openIssue(epic.key)}
                        style={{ left: `${epicStartPct}%`, width: `${epicWidthPct}%` }}
                        className="absolute top-3.5 h-7 overflow-hidden rounded-lg border border-violet-500/40 bg-violet-500/20 px-2.5 text-left hover:bg-violet-500/30 transition-colors"
                      >
                        <div
                          style={{ width: `${progressPct}%` }}
                          className="absolute inset-y-0 left-0 bg-violet-500/35"
                        />
                        <span className="relative z-10 flex items-center justify-between text-[11px] font-semibold text-txt-primary truncate">
                          <span className="truncate">{epic.summary}</span>
                        </span>
                      </button>
                    </div>
                  </div>

                  {expanded &&
                    children.map((child) => {
                      const sPct = pctPosition(child.startDate, -4);
                      const ePct = pctPosition(child.dueDate, 5);
                      const wPct = Math.max(ePct - sPct, 4);
                      const barCls =
                        child.status.category === 'done'
                          ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200'
                          : child.status.category === 'indeterminate'
                          ? 'border-sky-500/40 bg-sky-500/20 text-sky-200'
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
                                <IssueTypeIcon type={child.issueType} className="h-3 w-3 shrink-0" />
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
                            <div
                              style={{ left: `${todayPct}%` }}
                              className="absolute top-0 bottom-0 border-l border-dashed border-rose-500/30"
                            />
                            <button
                              type="button"
                              onClick={() => openIssue(child.key)}
                              style={{ left: `${sPct}%`, width: `${wPct}%` }}
                              className={`absolute top-2 flex h-6 items-center justify-between rounded-md border px-2 text-[10px] font-medium hover:brightness-110 transition-all ${barCls}`}
                            >
                              <span className="truncate">{child.key}</span>
                              <StatusBadge status={child.status} compact />
                            </button>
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
