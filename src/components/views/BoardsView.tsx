import React, { useMemo, useState } from 'react';
import { Database, Layers, Plus, Search, User } from 'lucide-react';
import { STATUS_CATALOG } from '../../data/demoData';
import type { Board, Issue, IssueStatus } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { IssueTypeIcon, PriorityBadge, UserAvatar } from '../common/Badges';

type SwimlaneMode = 'none' | 'assignee' | 'priority' | 'epic';

function statusForColumn(colName: string, statuses: string[]): IssueStatus {
  const lower = (statuses[0] ?? colName).toLowerCase();
  const catalogMatch = Object.values(STATUS_CATALOG).find(
    (s) => s.name.toLowerCase() === lower || statuses.some((st) => st.toLowerCase() === s.name.toLowerCase())
  );
  if (catalogMatch) return catalogMatch;
  if (lower.includes('done') || lower.includes('deploy') || lower.includes('closed')) {
    return { id: colName, name: statuses[0] ?? colName, category: 'done' };
  }
  if (lower.includes('progress') || lower.includes('review') || lower.includes('remediation')) {
    return { id: colName, name: statuses[0] ?? colName, category: 'indeterminate' };
  }
  return { id: colName, name: statuses[0] ?? colName, category: 'todo' };
}

export const BoardsView: React.FC = () => {
  const {
    boards,
    sprints,
    issues,
    currentUser,
    openIssue,
    openCreateIssueModal,
    transitionIssueStatus,
  } = useAppStore();

  const [selectedBoardId, setSelectedBoardId] = useState<string>(boards[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyHigh, setOnlyHigh] = useState(false);
  const [onlyAssets, setOnlyAssets] = useState(false);
  const [swimlane, setSwimlane] = useState<SwimlaneMode>('none');
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const board: Board | undefined = boards.find((b) => b.id === selectedBoardId) ?? boards[0];

  const activeSprint = useMemo(() => {
    if (!board || board.type !== 'scrum') return undefined;
    return sprints.find((s) => s.boardId === board.id && s.state === 'active');
  }, [board, sprints]);

  const boardIssues = useMemo(() => {
    if (!board) return [];
    const q = search.trim().toLowerCase();

    return issues.filter((iss) => {
      if (iss.issueType === 'Epic') return false;
      if (iss.projectKey !== board.projectKey) return false;
      if (board.type === 'scrum' && activeSprint && iss.sprintId !== activeSprint.id) {
        return false;
      }
      if (onlyMine && iss.assignee?.accountId !== currentUser.accountId) return false;
      if (onlyHigh && iss.priority !== 'Highest' && iss.priority !== 'High') return false;
      if (onlyAssets && iss.linkedAssetIds.length === 0) return false;
      if (q && !iss.key.toLowerCase().includes(q) && !iss.summary.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [board, issues, activeSprint, onlyMine, onlyHigh, onlyAssets, search, currentUser.accountId]);

  const swimlaneGroups = useMemo(() => {
    if (swimlane === 'none') {
      return [{ id: 'all', title: '', issues: boardIssues }];
    }
    const groups = new Map<string, Issue[]>();
    for (const iss of boardIssues) {
      let key = 'Other';
      if (swimlane === 'assignee') key = iss.assignee?.displayName ?? 'Unassigned';
      else if (swimlane === 'priority') key = iss.priority;
      else if (swimlane === 'epic') key = iss.epicKey ?? 'No Epic';
      const arr = groups.get(key) ?? [];
      arr.push(iss);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).map(([title, list]) => ({
      id: title,
      title,
      issues: list,
    }));
  }, [swimlane, boardIssues]);

  if (!board) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-txt-muted">
        No Agile boards available in this workspace.
      </div>
    );
  }

  const handleDropOnColumn = (colName: string, statuses: string[]) => {
    setDragOverCol(null);
    if (!draggedKey) return;
    const nextStatus = statusForColumn(colName, statuses);
    void transitionIssueStatus(draggedKey, nextStatus);
    setDraggedKey(null);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Board Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-surface/80 px-5 py-3">
        <div className="flex items-center gap-3">
          <select
            value={board.id}
            onChange={(e) => setSelectedBoardId(e.target.value)}
            className="rounded-lg border border-strong bg-elevated px-3 py-1.5 text-sm font-semibold text-txt-primary focus:border-accent focus:outline-none"
          >
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.type.toUpperCase()})
              </option>
            ))}
          </select>

          {activeSprint && (
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-subtle px-2.5 py-0.5 text-[11px] font-medium text-accent">
              <Layers className="h-3 w-3" />
              {activeSprint.name}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-txt-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search board..."
              className="w-40 rounded-lg border border-subtle bg-canvas pl-8 pr-2.5 py-1.5 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setOnlyMine((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              onlyMine
                ? 'border-accent bg-accent-subtle text-accent'
                : 'border-subtle bg-elevated text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <User className="h-3 w-3" />
            My Issues
          </button>

          <button
            type="button"
            onClick={() => setOnlyHigh((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              onlyHigh
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-subtle bg-elevated text-txt-secondary hover:text-txt-primary'
            }`}
          >
            High Priority
          </button>

          <button
            type="button"
            onClick={() => setOnlyAssets((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              onlyAssets
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-subtle bg-elevated text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <Database className="h-3 w-3" />
            Linked Assets
          </button>

          <select
            value={swimlane}
            onChange={(e) => setSwimlane(e.target.value as SwimlaneMode)}
            className="rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
          >
            <option value="none">Swimlanes: None</option>
            <option value="assignee">Swimlanes: Assignee</option>
            <option value="priority">Swimlanes: Priority</option>
            <option value="epic">Swimlanes: Epic</option>
          </select>

          <button
            type="button"
            onClick={() =>
              openCreateIssueModal({
                projectKey: board.projectKey,
                sprintId: activeSprint?.id,
              })
            }
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Card
          </button>
        </div>
      </div>

      {/* Kanban Columns Canvas */}
      <div className="flex-1 overflow-auto p-5 space-y-6">
        {swimlaneGroups.map((group) => (
          <div key={group.id} className="space-y-3">
            {group.title &&
              (swimlane === 'epic' && group.id !== 'No Epic' ? (
                <button
                  type="button"
                  onClick={() => openIssue(group.id)}
                  className="group/epic flex w-full items-center justify-between gap-2 border-b border-subtle pb-1.5 text-left hover:border-violet-500/40 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-semibold text-violet-300 group-hover/epic:underline">
                      {group.title}
                    </span>
                    {(() => {
                      const epicObj = issues.find((i) => i.key === group.id);
                      return epicObj ? (
                        <span className="truncate text-xs text-txt-secondary">
                          — {epicObj.summary}
                        </span>
                      ) : null;
                    })()}
                    <span className="rounded-full bg-elevated px-2 py-0.5 font-mono text-[10px] text-txt-muted">
                      {group.issues.length}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-violet-300 opacity-0 group-hover/epic:opacity-100 transition-opacity shrink-0">
                    Open Epic →
                  </span>
                </button>
              ) : (
                <div className="flex items-center gap-2 border-b border-subtle pb-1.5">
                  <span className="text-xs font-semibold text-txt-primary">{group.title}</span>
                  <span className="rounded-full bg-elevated px-2 py-0.5 font-mono text-[10px] text-txt-muted">
                    {group.issues.length}
                  </span>
                </div>
              ))}

            <div
              className="grid gap-4 min-w-[920px]"
              style={{
                gridTemplateColumns: `repeat(${board.columns.length}, minmax(230px, 1fr))`,
              }}
            >
              {board.columns.map((col) => {
                const colIssues = group.issues.filter((iss) =>
                  col.statuses.some((s) => s.toLowerCase() === iss.status.name.toLowerCase())
                );
                const wipExceeded = col.wipLimit !== undefined && colIssues.length > col.wipLimit;
                const isOver = dragOverCol === `${group.id}-${col.name}`;

                return (
                  <div
                    key={col.name}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverCol(`${group.id}-${col.name}`);
                    }}
                    onDragLeave={() => setDragOverCol(null)}
                    onDrop={() => handleDropOnColumn(col.name, col.statuses)}
                    className={`flex flex-col rounded-2xl border p-2.5 transition-colors min-h-[360px] ${
                      isOver
                        ? 'border-accent bg-accent-subtle/40'
                        : 'border-subtle bg-sidebar/70'
                    }`}
                  >
                    <div className="mb-2.5 flex items-center justify-between px-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-txt-secondary">
                        {col.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                          wipExceeded
                            ? 'bg-rose-500/20 text-rose-400 border border-rose-500/35'
                            : 'bg-surface text-txt-muted border border-subtle'
                        }`}
                      >
                        {colIssues.length}
                        {col.wipLimit ? ` / ${col.wipLimit}` : ''}
                      </span>
                    </div>

                    <div className="flex-1 space-y-2.5">
                      {colIssues.map((iss) => {
                        const doneSubs = iss.subtasks.filter(
                          (s) => s.status.category === 'done'
                        ).length;
                        return (
                          <div
                            key={iss.key}
                            draggable
                            onDragStart={() => setDraggedKey(iss.key)}
                            onDragEnd={() => {
                              setDraggedKey(null);
                              setDragOverCol(null);
                            }}
                            onClick={() => openIssue(iss.key)}
                            className="group cursor-pointer rounded-xl border border-subtle bg-surface density-card shadow-sm hover:border-accent/50 hover:bg-elevated transition-all active:scale-[0.99]"
                          >
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-accent">
                                <IssueTypeIcon type={iss.issueType} className="h-3.5 w-3.5" />
                                {iss.key}
                              </span>
                              <PriorityBadge priority={iss.priority} showLabel={false} />
                            </div>

                            <p className="text-[13px] font-medium leading-snug text-txt-primary group-hover:text-accent transition-colors line-clamp-2">
                              {iss.summary}
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              {iss.epicKey && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openIssue(iss.epicKey!);
                                  }}
                                  title={`Open Epic ${iss.epicKey}`}
                                  className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-violet-300 border border-violet-500/25 hover:bg-violet-500/30 hover:border-violet-400/50 transition-colors"
                                >
                                  {iss.epicKey}
                                </button>
                              )}
                              {iss.linkedAssetIds.length > 0 && (
                                <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 border border-amber-500/25">
                                  <Database className="h-2.5 w-2.5" />
                                  {iss.linkedAssetIds.length} CI
                                </span>
                              )}
                            </div>

                            <div className="mt-3 flex items-center justify-between border-t border-subtle pt-2">
                              <div className="flex items-center gap-2">
                                {iss.storyPoints !== undefined && (
                                  <span className="rounded-full bg-elevated px-2 py-0.5 font-mono text-[10px] font-semibold text-txt-secondary border border-subtle">
                                    {iss.storyPoints} pts
                                  </span>
                                )}
                                {iss.subtasks.length > 0 && (
                                  <span className="font-mono text-[10px] text-txt-muted">
                                    ✓ {doneSubs}/{iss.subtasks.length}
                                  </span>
                                )}
                              </div>
                              <UserAvatar user={iss.assignee} size="xs" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
