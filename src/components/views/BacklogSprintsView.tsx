import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Play,
  Plus,
  Search,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  IssueTypeIcon,
  PriorityBadge,
  StatusBadge,
  UserAvatar,
} from '../common/Badges';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface StoryPointsInputProps {
  value?: number;
  onCommit: (next?: number) => void;
}

const StoryPointsInput: React.FC<StoryPointsInputProps> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState(value !== undefined ? String(value) : '');
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setDraft(value !== undefined ? String(value) : '');
  }, [value]);

  return (
    <input
      type="number"
      min={0}
      max={100}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (skipBlurRef.current) {
          skipBlurRef.current = false;
          return;
        }
        const trimmed = draft.trim();
        const parsed = trimmed === '' ? undefined : Number(trimmed);
        if (parsed !== undefined && (!Number.isFinite(parsed) || parsed < 0)) {
          setDraft(value !== undefined ? String(value) : '');
          return;
        }
        const bounded = parsed !== undefined ? Math.min(100, parsed) : undefined;
        if (bounded !== value) {
          onCommit(bounded);
        }
        setDraft(bounded !== undefined ? String(bounded) : '');
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          skipBlurRef.current = true;
          setDraft(value !== undefined ? String(value) : '');
          e.currentTarget.blur();
        }
      }}
      placeholder="—"
      title="Story points"
      className="w-12 rounded-md border border-subtle bg-canvas px-1.5 py-0.5 text-center font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
    />
  );
};

export const BacklogSprintsView: React.FC = () => {
  const {
    sprints,
    issues,
    projects,
    openIssue,
    openCreateIssueModal,
    moveIssueToSprint,
    updateIssue,
    startSprint,
    completeSprint,
  } = useAppStore();

  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [showEpicsPanel, setShowEpicsPanel] = useState(true);
  const [selectedEpicFilter, setSelectedEpicFilter] = useState<string | null>(null);
  const [confirmCompleteSprint, setConfirmCompleteSprint] = useState<{
    sprintId: string;
    name: string;
    doneCount: number;
    remainingCount: number;
  } | null>(null);

  const epics = useMemo(
    () =>
      issues.filter(
        (i) => i.issueType === 'Epic' && (projectFilter === 'ALL' || i.projectKey === projectFilter)
      ),
    [issues, projectFilter]
  );

  const softwareIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return issues.filter((i) => {
      if (i.issueType === 'Epic') return false;
      if (projectFilter !== 'ALL' && i.projectKey !== projectFilter) return false;
      if (selectedEpicFilter && i.epicKey !== selectedEpicFilter) return false;
      if (q && !i.key.toLowerCase().includes(q) && !i.summary.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [issues, projectFilter, selectedEpicFilter, search]);

  const toggleSection = (id: string) =>
    setCollapsedSections((prev) => ({ ...prev, [id]: !prev[id] }));

  const visibleSprints = sprints.filter((s) => s.state !== 'closed');
  const backlogIssues = softwareIssues.filter(
    (i) => !i.sprintId || !visibleSprints.some((s) => s.id === i.sprintId)
  );

  const renderIssueRow = (issue: (typeof softwareIssues)[number]) => (
    <div
      key={issue.key}
      className="group flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 density-row hover:bg-hover/60 transition-colors"
    >
      <div className="flex flex-1 items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => openIssue(issue.key)}
          className="flex flex-1 items-center gap-3 min-w-0 text-left"
        >
          <IssueTypeIcon type={issue.issueType} className="h-3.5 w-3.5 shrink-0" />
          <span className="font-mono text-xs font-semibold text-accent w-20 shrink-0">
            {issue.key}
          </span>
          <span className="truncate text-[13px] font-medium text-txt-primary group-hover:text-accent">
            {issue.summary}
          </span>
        </button>
        {issue.epicKey && (
          <button
            type="button"
            onClick={() => openIssue(issue.epicKey!)}
            title={`Open Epic ${issue.epicKey}`}
            className="hidden md:inline-block rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] text-violet-300 border border-violet-500/25 hover:bg-violet-500/30 hover:border-violet-400/50 transition-colors shrink-0"
          >
            {issue.epicKey}
          </button>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <StatusBadge status={issue.status} compact />
        <PriorityBadge priority={issue.priority} showLabel={false} />
        <StoryPointsInput
          value={issue.storyPoints}
          onCommit={(storyPoints) => void updateIssue(issue.key, { storyPoints })}
        />
        <UserAvatar user={issue.assignee} size="xs" />
        <select
          value={issue.sprintId ?? ''}
          onChange={(e) => void moveIssueToSprint(issue.key, e.target.value || undefined)}
          title="Move to sprint or backlog"
          className="rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] text-txt-secondary focus:border-accent focus:outline-none"
        >
          <option value="">Backlog</option>
          {visibleSprints.map((sp) => (
            <option key={sp.id} value={sp.id}>
              {sp.name.split('—')[0].trim()}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
            Backlog & Sprint Planning
          </h1>
          <p className="mt-0.5 text-xs text-txt-secondary">
            Plan scope, estimate story points inline, and manage active or upcoming sprints
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-txt-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter issues..."
              className="w-44 rounded-lg border border-subtle bg-surface pl-8 pr-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
          >
            <option value="ALL">All Projects</option>
            {projects.map((p) => (
              <option key={p.key} value={p.key}>
                {p.key} — {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowEpicsPanel((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              showEpicsPanel
                ? 'border-violet-500/40 bg-violet-500/15 text-violet-300'
                : 'border-subtle bg-surface text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Epics ({epics.length})
          </button>

          <button
            type="button"
            onClick={() => openCreateIssueModal()}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            New Item
          </button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {showEpicsPanel && (
          <aside className="w-full lg:w-72 shrink-0 rounded-2xl border border-subtle bg-surface p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-300">
                <Zap className="h-3.5 w-3.5" />
                <span>Epics</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  openCreateIssueModal({
                    issueType: 'Epic',
                    projectKey: projectFilter !== 'ALL' ? projectFilter : undefined,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-primary hover:border-violet-500/40"
              >
                <Plus className="h-3 w-3" />
                New Epic
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSelectedEpicFilter(null)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                selectedEpicFilter === null
                  ? 'bg-accent-subtle text-accent'
                  : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
              }`}
            >
              <span>All Epics</span>
              <span className="font-mono text-[10px] opacity-80">{epics.length}</span>
            </button>

            {epics.length === 0 ? (
              <p className="py-4 text-center text-xs text-txt-muted">
                No Epics found for this project filter.
              </p>
            ) : (
              <div className="space-y-1.5">
                {epics.map((epic) => {
                  const epicChildren = issues.filter((i) => i.epicKey === epic.key);
                  const doneCount = epicChildren.filter((c) => c.status.category === 'done').length;
                  const pct =
                    epicChildren.length > 0
                      ? Math.round((doneCount / epicChildren.length) * 100)
                      : 0;
                  const active = selectedEpicFilter === epic.key;

                  return (
                    <div
                      key={epic.key}
                      className={`rounded-xl border p-2.5 transition-colors ${
                        active
                          ? 'border-violet-500/50 bg-violet-500/10'
                          : 'border-subtle bg-canvas/50 hover:border-strong'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedEpicFilter((prev) => (prev === epic.key ? null : epic.key))
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-violet-300">
                              {epic.key}
                            </span>
                            <span className="font-mono text-[10px] text-txt-muted tabular-nums">
                              {doneCount}/{epicChildren.length}
                            </span>
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-xs font-medium text-txt-primary">
                            {epic.summary}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => openIssue(epic.key)}
                          title={`Open Epic ${epic.key}`}
                          aria-label={`Open Epic ${epic.key}`}
                          className="shrink-0 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-violet-300 hover:border-violet-400/50 hover:bg-violet-500/15 inline-flex items-center gap-1"
                        >
                          Open
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-canvas">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full ${pct === 100 ? 'bg-emerald-500' : 'bg-violet-500'}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}

      {/* Sprint Containers */}
      <div className="flex-1 min-w-0 space-y-4 w-full">
        {visibleSprints.map((sprint) => {
          const spIssues = softwareIssues.filter((i) => i.sprintId === sprint.id);
          const collapsed = Boolean(collapsedSections[sprint.id]);
          const todoPts = spIssues
            .filter((i) => i.status.category === 'todo')
            .reduce((s, i) => s + (i.storyPoints ?? 0), 0);
          const progPts = spIssues
            .filter((i) => i.status.category === 'indeterminate')
            .reduce((s, i) => s + (i.storyPoints ?? 0), 0);
          const donePts = spIssues
            .filter((i) => i.status.category === 'done')
            .reduce((s, i) => s + (i.storyPoints ?? 0), 0);

          return (
            <div
              key={sprint.id}
              className="rounded-2xl border border-subtle bg-surface overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-elevated/60 px-4 py-3">
                <button
                  type="button"
                  onClick={() => toggleSection(sprint.id)}
                  className="flex items-center gap-2 text-left"
                >
                  {collapsed ? (
                    <ChevronRight className="h-4 w-4 text-txt-muted" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-txt-muted" />
                  )}
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-txt-primary">{sprint.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          sprint.state === 'active'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                        }`}
                      >
                        {sprint.state}
                      </span>
                    </div>
                    {sprint.goal && (
                      <div className="mt-0.5 text-[11px] text-txt-muted">{sprint.goal}</div>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    <span className="rounded bg-slate-500/20 px-1.5 py-0.5 text-txt-secondary">
                      {todoPts} To Do
                    </span>
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-300">
                      {progPts} Active
                    </span>
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">
                      {donePts} Done
                    </span>
                  </div>

                  {sprint.state === 'active' ? (
                    <button
                      type="button"
                      onClick={() => {
                        const doneCount = spIssues.filter((i) => i.status.category === 'done').length;
                        setConfirmCompleteSprint({
                          sprintId: sprint.id,
                          name: sprint.name,
                          doneCount,
                          remainingCount: Math.max(0, spIssues.length - doneCount),
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Complete Sprint
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void startSprint(sprint.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                    >
                      <Play className="h-3 w-3" />
                      Start Sprint
                    </button>
                  )}
                </div>
              </div>

              {!collapsed && (
                <div className="divide-y divide-subtle">
                  {spIssues.length === 0 ? (
                    <div className="py-8 text-center text-xs text-txt-muted">
                      Sprint is empty. Move items from the Backlog below.
                    </div>
                  ) : (
                    spIssues.map(renderIssueRow)
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Backlog Container */}
        <div className="rounded-2xl border border-subtle bg-surface overflow-hidden">
          <div className="flex items-center justify-between border-b border-subtle bg-elevated/40 px-4 py-3">
            <button
              type="button"
              onClick={() => toggleSection('backlog')}
              className="flex items-center gap-2"
            >
              {collapsedSections['backlog'] ? (
                <ChevronRight className="h-4 w-4 text-txt-muted" />
              ) : (
                <ChevronDown className="h-4 w-4 text-txt-muted" />
              )}
              <span className="text-sm font-semibold text-txt-primary">Backlog</span>
              <span className="rounded-full bg-canvas px-2 py-0.5 font-mono text-[11px] text-txt-muted border border-subtle">
                {backlogIssues.length} issues
              </span>
            </button>
            <button
              type="button"
              onClick={() => openCreateIssueModal()}
              className="text-xs font-medium text-accent hover:underline"
            >
              + Create Backlog Item
            </button>
          </div>

          {!collapsedSections['backlog'] && (
            <div className="divide-y divide-subtle">
              {backlogIssues.length === 0 ? (
                <div className="py-8 text-center text-xs text-txt-muted">
                  No unassigned backlog issues match your filter.
                </div>
              ) : (
                backlogIssues.map(renderIssueRow)
              )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmCompleteSprint)}
        tone="warning"
        title={confirmCompleteSprint ? `Complete ${confirmCompleteSprint.name}?` : 'Complete Sprint?'}
        description={
          confirmCompleteSprint
            ? `${confirmCompleteSprint.doneCount} completed ${
                confirmCompleteSprint.doneCount === 1 ? 'issue' : 'issues'
              } finished in this sprint. ${confirmCompleteSprint.remainingCount} remaining ${
                confirmCompleteSprint.remainingCount === 1 ? 'issue' : 'issues'
              } will move back to Backlog or the next sprint.`
            : ''
        }
        confirmLabel="Complete Sprint"
        onCancel={() => setConfirmCompleteSprint(null)}
        onConfirm={() => {
          if (confirmCompleteSprint) {
            void completeSprint(confirmCompleteSprint.sprintId);
          }
          setConfirmCompleteSprint(null);
        }}
      />
    </div>
  );
};
