import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Play,
  Plus,
  Search,
  X,
  Zap,
} from 'lucide-react';
import type { Sprint } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import {
  IssueTypeIcon,
  PriorityBadge,
  StatusBadge,
  UserAvatar,
} from '../common/Badges';

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysYmd(baseYmd: string, days: number): string {
  const baseMs = Date.parse(`${baseYmd}T00:00:00.000Z`);
  const d = new Date((Number.isNaN(baseMs) ? Date.now() : baseMs) + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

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
    boards,
    sprints,
    issues,
    projects,
    openIssue,
    openCreateIssueModal,
    createSprint,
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

  // Drag-and-drop state
  const [draggedIssueKey, setDraggedIssueKey] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  // Create Sprint modal state
  const [createSprintOpen, setCreateSprintOpen] = useState(false);
  const [createBoardId, setCreateBoardId] = useState('');
  const [createSprintName, setCreateSprintName] = useState('');
  const [createSprintGoal, setCreateSprintGoal] = useState('');
  const [createStartDate, setCreateStartDate] = useState('');
  const [createEndDate, setCreateEndDate] = useState('');
  const [creatingSprint, setCreatingSprint] = useState(false);

  // Start Sprint modal state
  const [startModalSprint, setStartModalSprint] = useState<Sprint | null>(null);
  const [startName, setStartName] = useState('');
  const [startGoal, setStartGoal] = useState('');
  const [startStartDate, setStartStartDate] = useState('');
  const [startEndDate, setStartEndDate] = useState('');
  const [startingSprint, setStartingSprint] = useState(false);

  // Complete Sprint modal state
  const [completeModal, setCompleteModal] = useState<{
    sprint: Sprint;
    doneCount: number;
    remainingCount: number;
    moveDestinationId: string;
  } | null>(null);
  const [completingSprint, setCompletingSprint] = useState(false);

  useEffect(() => {
    const anyModalOpen = createSprintOpen || Boolean(startModalSprint) || Boolean(completeModal);
    if (!anyModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCreateSprintOpen(false);
        setStartModalSprint(null);
        setCompleteModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createSprintOpen, startModalSprint, completeModal]);

  const boardById = useMemo(() => new Map(boards.map((b) => [b.id, b])), [boards]);

  const scrumBoards = useMemo(() => {
    const scrumOnly = boards.filter((b) => b.type === 'scrum');
    return scrumOnly.length > 0 ? scrumOnly : boards;
  }, [boards]);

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

  const openSprints = useMemo(() => sprints.filter((s) => s.state !== 'closed'), [sprints]);
  const openSprintIdSet = useMemo(() => new Set(openSprints.map((s) => s.id)), [openSprints]);

  const visibleSprints = useMemo(() => {
    if (projectFilter === 'ALL') return openSprints;
    return openSprints.filter((sp) => {
      const board = boardById.get(sp.boardId);
      if (board) return board.projectKey === projectFilter;
      return issues.some((iss) => iss.sprintId === sp.id && iss.projectKey === projectFilter);
    });
  }, [openSprints, projectFilter, boardById, issues]);

  const backlogIssues = useMemo(
    () => softwareIssues.filter((i) => !i.sprintId || !openSprintIdSet.has(i.sprintId)),
    [softwareIssues, openSprintIdSet]
  );

  const toggleSection = (id: string) =>
    setCollapsedSections((prev) => ({ ...prev, [id]: !prev[id] }));

  const openCreateSprintModal = () => {
    const preferredBoard =
      scrumBoards.find((b) => projectFilter !== 'ALL' && b.projectKey === projectFilter) ??
      scrumBoards[0];
    if (!preferredBoard) return;
    const countForBoard = sprints.filter((s) => s.boardId === preferredBoard.id).length;
    setCreateBoardId(preferredBoard.id);
    setCreateSprintName(`${preferredBoard.projectKey} Sprint ${countForBoard + 1}`);
    setCreateSprintGoal('');
    setCreateStartDate('');
    setCreateEndDate('');
    setCreateSprintOpen(true);
  };

  const openStartSprintModal = (sprint: Sprint) => {
    const startYmd = sprint.startDate?.slice(0, 10) || todayYmd();
    const endYmd = sprint.endDate?.slice(0, 10) || addDaysYmd(startYmd, 14);
    setStartModalSprint(sprint);
    setStartName(sprint.name);
    setStartGoal(sprint.goal ?? '');
    setStartStartDate(startYmd);
    setStartEndDate(endYmd);
  };

  const openCompleteSprintModal = (sprint: Sprint, spIssues: typeof softwareIssues) => {
    const doneCount = spIssues.filter((i) => i.status.category === 'done').length;
    const remainingCount = Math.max(0, spIssues.length - doneCount);
    const sameBoardFuture = sprints.find(
      (s) => s.id !== sprint.id && s.state === 'future' && s.boardId === sprint.boardId
    );
    setCompleteModal({
      sprint,
      doneCount,
      remainingCount,
      moveDestinationId: sameBoardFuture?.id ?? '',
    });
  };

  const handleDropOnTarget = (targetSprintId: string | undefined, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverTarget(null);
    const key = draggedIssueKey || e.dataTransfer.getData('text/plain');
    setDraggedIssueKey(null);
    if (!key) return;
    const issue = issues.find((i) => i.key === key);
    if (!issue) return;
    const currentSprintId =
      issue.sprintId && openSprintIdSet.has(issue.sprintId) ? issue.sprintId : undefined;
    if (currentSprintId === targetSprintId) return;
    void moveIssueToSprint(key, targetSprintId);
  };

  const renderIssueRow = (issue: (typeof softwareIssues)[number]) => (
    <div
      key={issue.key}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', issue.key);
        setDraggedIssueKey(issue.key);
      }}
      onDragEnd={() => {
        setDraggedIssueKey(null);
        setDragOverTarget(null);
      }}
      className="group flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 density-row hover:bg-hover/60 transition-colors cursor-grab active:cursor-grabbing"
    >
      <div className="flex flex-1 items-center gap-2.5 min-w-0">
        <GripVertical className="h-3.5 w-3.5 text-txt-muted/40 group-hover:text-txt-muted shrink-0" />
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
            className="hidden md:inline-block rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] text-violet-700 dark:text-violet-300 border border-violet-500/25 hover:bg-violet-500/30 hover:border-violet-400/50 transition-colors shrink-0"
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

  const completeDestinationOptions = useMemo(() => {
    if (!completeModal) return [];
    const targetBoardId = completeModal.sprint.boardId;
    const sameBoard = sprints.filter(
      (s) => s.id !== completeModal.sprint.id && s.state === 'future' && s.boardId === targetBoardId
    );
    if (sameBoard.length > 0) return sameBoard;
    return sprints.filter((s) => s.id !== completeModal.sprint.id && s.state === 'future');
  }, [completeModal, sprints]);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
            Backlog & Sprint Planning
          </h1>
          <p className="mt-0.5 text-xs text-txt-secondary">
            Drag items between Backlog and Sprints, estimate points inline, and manage sprint cycles
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                ? 'border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                : 'border-subtle bg-surface text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Epics ({epics.length})
          </button>

          <button
            type="button"
            disabled={scrumBoards.length === 0}
            onClick={openCreateSprintModal}
            className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs font-medium text-txt-primary hover:border-accent/50 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Sprint
          </button>

          <button
            type="button"
            onClick={() =>
              openCreateIssueModal({
                projectKey: projectFilter !== 'ALL' ? projectFilter : undefined,
              })
            }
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
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300">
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
                            <span className="font-mono text-[11px] font-semibold text-violet-700 dark:text-violet-300">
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
                          className="shrink-0 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-violet-700 dark:text-violet-300 hover:border-violet-400/50 hover:bg-violet-500/15 inline-flex items-center gap-1"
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

        {/* Sprint Containers & Backlog */}
        <div className="flex-1 min-w-0 space-y-4 w-full">
          {visibleSprints.map((sprint) => {
            const spIssues = softwareIssues.filter((i) => i.sprintId === sprint.id);
            const collapsed = Boolean(collapsedSections[sprint.id]);
            const isDropActive = dragOverTarget === sprint.id;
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
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverTarget !== sprint.id) setDragOverTarget(sprint.id);
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  setDragOverTarget((prev) => (prev === sprint.id ? null : prev));
                }}
                onDrop={(e) => handleDropOnTarget(sprint.id, e)}
                className={`rounded-2xl border bg-surface overflow-hidden transition-all ${
                  isDropActive
                    ? 'border-accent ring-1 ring-accent/40 bg-accent-subtle/15'
                    : 'border-subtle'
                }`}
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
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-txt-primary">{sprint.name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            sprint.state === 'active'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                              : 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border border-sky-500/30'
                          }`}
                        >
                          {sprint.state}
                        </span>
                        {(sprint.startDate || sprint.endDate) && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-txt-muted">
                            <Calendar className="h-3 w-3" />
                            {sprint.startDate?.slice(0, 10) ?? '?'} →{' '}
                            {sprint.endDate?.slice(0, 10) ?? '?'}
                          </span>
                        )}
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
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-700 dark:text-sky-300">
                        {progPts} Active
                      </span>
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">
                        {donePts} Done
                      </span>
                    </div>

                    {sprint.state === 'active' ? (
                      <button
                        type="button"
                        onClick={() => openCompleteSprintModal(sprint, spIssues)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete Sprint
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openStartSprintModal(sprint)}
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
                        Sprint is empty. Drag issues here or use the selector below.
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
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (dragOverTarget !== 'backlog') setDragOverTarget('backlog');
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setDragOverTarget((prev) => (prev === 'backlog' ? null : prev));
            }}
            onDrop={(e) => handleDropOnTarget(undefined, e)}
            className={`rounded-2xl border bg-surface overflow-hidden transition-all ${
              dragOverTarget === 'backlog'
                ? 'border-accent ring-1 ring-accent/40 bg-accent-subtle/15'
                : 'border-subtle'
            }`}
          >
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
                onClick={() =>
                  openCreateIssueModal({
                    projectKey: projectFilter !== 'ALL' ? projectFilter : undefined,
                  })
                }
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

      {/* Create Sprint Modal */}
      {createSprintOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setCreateSprintOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-strong bg-elevated shadow-2xl overflow-hidden animate-fade-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
              <h2 className="text-sm font-semibold text-txt-primary">Create New Sprint</h2>
              <button
                type="button"
                onClick={() => setCreateSprintOpen(false)}
                className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!createSprintName.trim() || !createBoardId || creatingSprint) return;
                setCreatingSprint(true);
                void createSprint({
                  boardId: createBoardId,
                  name: createSprintName.trim(),
                  goal: createSprintGoal.trim() || undefined,
                  startDate: createStartDate ? new Date(createStartDate).toISOString() : undefined,
                  endDate: createEndDate ? new Date(createEndDate).toISOString() : undefined,
                }).then((created) => {
                  setCreatingSprint(false);
                  if (created) setCreateSprintOpen(false);
                });
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              <div>
                <label className="block text-[11px] font-medium text-txt-muted mb-1">
                  Scrum Board
                </label>
                <select
                  value={createBoardId}
                  onChange={(e) => setCreateBoardId(e.target.value)}
                  className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
                >
                  {scrumBoards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.projectKey})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-txt-muted mb-1">
                  Sprint Name <span className="text-rose-500">*</span>
                </label>
                <input
                  autoFocus
                  required
                  value={createSprintName}
                  onChange={(e) => setCreateSprintName(e.target.value)}
                  placeholder="e.g. PLAT Sprint 24"
                  className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-txt-muted mb-1">
                  Sprint Goal
                </label>
                <textarea
                  rows={2}
                  value={createSprintGoal}
                  onChange={(e) => setCreateSprintGoal(e.target.value)}
                  placeholder="Optional goal for this iteration..."
                  className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-txt-muted mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={createStartDate}
                    onChange={(e) => setCreateStartDate(e.target.value)}
                    className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-txt-muted mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={createEndDate}
                    onChange={(e) => setCreateEndDate(e.target.value)}
                    className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateSprintOpen(false)}
                  className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-txt-secondary hover:text-txt-primary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!createSprintName.trim() || creatingSprint}
                  className="rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  {creatingSprint ? 'Creating...' : 'Create Sprint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Start Sprint Modal */}
      {startModalSprint && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setStartModalSprint(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-strong bg-elevated shadow-2xl overflow-hidden animate-fade-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
              <h2 className="text-sm font-semibold text-txt-primary">Start Sprint</h2>
              <button
                type="button"
                onClick={() => setStartModalSprint(null)}
                className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!startName.trim() || startingSprint) return;
                setStartingSprint(true);
                void startSprint(startModalSprint.id, {
                  name: startName.trim(),
                  goal: startGoal.trim(),
                  startDate: startStartDate ? new Date(startStartDate).toISOString() : undefined,
                  endDate: startEndDate ? new Date(startEndDate).toISOString() : undefined,
                }).finally(() => {
                  setStartingSprint(false);
                  setStartModalSprint(null);
                });
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              <div>
                <label className="block text-[11px] font-medium text-txt-muted mb-1">
                  Sprint Name <span className="text-rose-500">*</span>
                </label>
                <input
                  autoFocus
                  required
                  value={startName}
                  onChange={(e) => setStartName(e.target.value)}
                  className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-txt-muted">Duration Presets</label>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4].map((weeks) => (
                      <button
                        key={weeks}
                        type="button"
                        onClick={() => {
                          const base = startStartDate || todayYmd();
                          setStartStartDate(base);
                          setStartEndDate(addDaysYmd(base, weeks * 7));
                        }}
                        className="rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10px] text-txt-secondary hover:border-accent/50 hover:text-accent"
                      >
                        {weeks}w
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-txt-muted mb-1">Start Date</label>
                    <input
                      type="date"
                      value={startStartDate}
                      onChange={(e) => setStartStartDate(e.target.value)}
                      className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-txt-muted mb-1">End Date</label>
                    <input
                      type="date"
                      value={startEndDate}
                      onChange={(e) => setStartEndDate(e.target.value)}
                      className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                    />
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-txt-muted mb-1">
                  Sprint Goal
                </label>
                <textarea
                  rows={2}
                  value={startGoal}
                  onChange={(e) => setStartGoal(e.target.value)}
                  placeholder="What are we committing to deliver?"
                  className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStartModalSprint(null)}
                  className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-txt-secondary hover:text-txt-primary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!startName.trim() || startingSprint}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  {startingSprint ? 'Starting...' : 'Start Sprint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Complete Sprint Modal */}
      {completeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setCompleteModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-strong bg-elevated shadow-2xl overflow-hidden animate-fade-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
              <h2 className="text-sm font-semibold text-txt-primary">
                Complete {completeModal.sprint.name}
              </h2>
              <button
                type="button"
                onClick={() => setCompleteModal(null)}
                className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="font-mono text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {completeModal.doneCount}
                  </div>
                  <div className="text-[11px] text-txt-secondary">Completed issues</div>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="font-mono text-lg font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                    {completeModal.remainingCount}
                  </div>
                  <div className="text-[11px] text-txt-secondary">Incomplete issues</div>
                </div>
              </div>

              {completeModal.remainingCount > 0 && (
                <div>
                  <label className="block text-[11px] font-medium text-txt-muted mb-1">
                    Move {completeModal.remainingCount} incomplete{' '}
                    {completeModal.remainingCount === 1 ? 'issue' : 'issues'} to
                  </label>
                  <select
                    value={completeModal.moveDestinationId}
                    onChange={(e) =>
                      setCompleteModal((prev) =>
                        prev ? { ...prev, moveDestinationId: e.target.value } : null
                      )
                    }
                    className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
                  >
                    <option value="">Backlog</option>
                    {completeDestinationOptions.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name} (Future Sprint)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCompleteModal(null)}
                  className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-txt-secondary hover:text-txt-primary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={completingSprint}
                  onClick={() => {
                    if (completingSprint) return;
                    setCompletingSprint(true);
                    const target = completeModal;
                    void completeSprint(
                      target.sprint.id,
                      target.moveDestinationId || null
                    ).finally(() => {
                      setCompletingSprint(false);
                      setCompleteModal(null);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {completingSprint ? 'Completing...' : 'Complete Sprint'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
