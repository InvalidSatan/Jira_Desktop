import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  Cloud,
  Columns3,
  Database,
  Download,
  FileJson,
  History,
  Loader2,
  Play,
  Plus,
  SearchCode,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { STATUS_CATALOG } from '../../data/demoData';
import { dataService } from '../../services/dataService';
import type { Issue, IssueStatus, PriorityName, SavedFilter } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { exportToCsv, exportToJson, formatRelativeTime } from '../../utils/formatters';
import {
  getJqlSuggestions,
  type JqlAutocompleteContext,
  type JqlSuggestionItem,
} from '../../utils/jqlAutocomplete';
import { evaluateJql, validateJqlSyntax } from '../../utils/queryEngine';
import { getModifierLabels } from '../../utils/platform';
import { IssueTypeIcon, PriorityBadge, StatusBadge, UserAvatar } from '../common/Badges';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { UserPicker } from '../common/UserPicker';

const JQL_SNIPPETS = [
  { label: 'My Open', jql: 'assignee = currentUser() AND statusCategory != "Done" ORDER BY priority DESC' },
  { label: 'Epics', jql: 'issuetype = "Epic" ORDER BY updated DESC' },
  { label: 'Critical', jql: 'priority IN (Highest, High) AND statusCategory != "Done"' },
  { label: 'Incidents', jql: 'issuetype = "Incident" ORDER BY updated DESC' },
  { label: 'Recent (90d)', jql: 'updated >= -90d ORDER BY updated DESC' },
];

const BULK_STATUSES: IssueStatus[] = [
  STATUS_CATALOG.todo,
  STATUS_CATALOG.inProgress,
  STATUS_CATALOG.inReview,
  STATUS_CATALOG.done,
];

const EXPLORER_HISTORY_KEY = 'jira-desktop-explorer-history-v1';
const EXPLORER_COLUMNS_KEY = 'jira-desktop-explorer-columns-v1';

type OptionalColumnKey =
  | 'status'
  | 'priority'
  | 'assignee'
  | 'reporter'
  | 'labels'
  | 'storyPoints'
  | 'dueDate'
  | 'updated'
  | 'assets';

type ColumnVisibility = Record<OptionalColumnKey, boolean>;

type SortColumnKey =
  | 'key'
  | 'summary'
  | 'status'
  | 'priority'
  | 'assignee'
  | 'reporter'
  | 'storyPoints'
  | 'dueDate'
  | 'updated';

const DEFAULT_COLUMNS: ColumnVisibility = {
  status: true,
  priority: true,
  assignee: true,
  updated: true,
  assets: true,
  reporter: false,
  labels: false,
  storyPoints: false,
  dueDate: false,
};

const COLUMN_DEFS: Array<{ key: OptionalColumnKey; label: string }> = [
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'assignee', label: 'Assignee' },
  { key: 'reporter', label: 'Reporter' },
  { key: 'labels', label: 'Labels' },
  { key: 'storyPoints', label: 'Story Points' },
  { key: 'dueDate', label: 'Due Date' },
  { key: 'updated', label: 'Updated' },
  { key: 'assets', label: 'Assets' },
];

const PRIORITY_RANK: Record<PriorityName, number> = {
  Highest: 5,
  High: 4,
  Medium: 3,
  Low: 2,
  Lowest: 1,
};

function loadSavedHistory(): string[] {
  try {
    const raw = localStorage.getItem(EXPLORER_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 15)
      : [];
  } catch {
    return [];
  }
}

function loadSavedColumns(): ColumnVisibility {
  try {
    const raw = localStorage.getItem(EXPLORER_COLUMNS_KEY);
    if (!raw) return DEFAULT_COLUMNS;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_COLUMNS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return DEFAULT_COLUMNS;
  }
}

export const IssueExplorerView: React.FC = () => {
  const mods = getModifierLabels();
  const {
    issues,
    projects,
    users,
    currentUser,
    savedFilters,
    workspaceMode,
    pendingExplorerJql,
    clearPendingExplorerJql,
    openIssue,
    saveFilter,
    toggleFilterFavorite,
    deleteFilter,
    bulkUpdateIssues,
    runLiveJqlSearch,
    pushToast,
  } = useAppStore();

  const [jqlInput, setJqlInput] = useState(
    'assignee = currentUser() AND statusCategory != "Done" ORDER BY priority DESC'
  );
  const [appliedJql, setAppliedJql] = useState(jqlInput);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [filterNameDraft, setFilterNameDraft] = useState('');
  const [savingFilter, setSavingFilter] = useState(false);
  const [pendingDeleteFilter, setPendingDeleteFilter] = useState<SavedFilter | null>(null);

  const [liveResultKeys, setLiveResultKeys] = useState<string[] | null>(null);
  const [liveNextPageToken, setLiveNextPageToken] = useState<string | undefined>(undefined);
  const [liveIsLast, setLiveIsLast] = useState(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [searchingLive, setSearchingLive] = useState(false);
  const [loadingMoreLive, setLoadingMoreLive] = useState(false);

  const [visibleCols, setVisibleCols] = useState<ColumnVisibility>(() => loadSavedColumns());
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [queryHistory, setQueryHistory] = useState<string[]>(() => loadSavedHistory());
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);

  const [sortCol, setSortCol] = useState<SortColumnKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // JQL Autocomplete state
  const jqlInputRef = useRef<HTMLInputElement | null>(null);
  const queryBoxRef = useRef<HTMLDivElement | null>(null);
  const columnsMenuRef = useRef<HTMLDivElement | null>(null);
  const historyMenuRef = useRef<HTMLDivElement | null>(null);
  const [cursorPos, setCursorPos] = useState(jqlInput.length);
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
  const [hasNavigatedSuggestions, setHasNavigatedSuggestions] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(EXPLORER_COLUMNS_KEY, JSON.stringify(visibleCols));
    } catch {
      // ignore storage errors
    }
  }, [visibleCols]);

  useEffect(() => {
    if (workspaceMode !== 'live') {
      setLiveResultKeys(null);
      setLiveNextPageToken(undefined);
      setLiveIsLast(true);
      setLiveError(null);
    }
  }, [workspaceMode]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (queryBoxRef.current && !queryBoxRef.current.contains(target)) {
        setAutocompleteOpen(false);
      }
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(target)) {
        setColumnsMenuOpen(false);
      }
      if (historyMenuRef.current && !historyMenuRef.current.contains(target)) {
        setHistoryMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  const syntaxCheck = useMemo(() => validateJqlSyntax(jqlInput), [jqlInput]);

  const localEval = useMemo(
    () => evaluateJql(issues, appliedJql, currentUser.accountId),
    [issues, appliedJql, currentUser.accountId]
  );

  const baseResults = useMemo(() => {
    if (workspaceMode === 'live' && liveResultKeys !== null) {
      const issueMap = new Map(issues.map((i) => [i.key, i]));
      return liveResultKeys
        .map((k) => issueMap.get(k))
        .filter((i): i is Issue => Boolean(i));
    }
    return localEval.results;
  }, [workspaceMode, liveResultKeys, issues, localEval.results]);

  const results = useMemo(() => {
    if (!sortCol) return baseResults;
    const mult = sortDir === 'asc' ? 1 : -1;
    const sorted = [...baseResults];
    sorted.sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case 'key':
          cmp = a.key.localeCompare(b.key, undefined, { numeric: true, sensitivity: 'base' });
          break;
        case 'summary':
          cmp = a.summary.localeCompare(b.summary);
          break;
        case 'status':
          cmp = a.status.name.localeCompare(b.status.name);
          break;
        case 'priority':
          cmp = (PRIORITY_RANK[a.priority] ?? 0) - (PRIORITY_RANK[b.priority] ?? 0);
          break;
        case 'assignee':
          cmp = (a.assignee?.displayName ?? '').localeCompare(b.assignee?.displayName ?? '');
          break;
        case 'reporter':
          cmp = a.reporter.displayName.localeCompare(b.reporter.displayName);
          break;
        case 'storyPoints': {
          const aMissing = a.storyPoints === undefined;
          const bMissing = b.storyPoints === undefined;
          if (aMissing && bMissing) return 0;
          if (aMissing) return 1;
          if (bMissing) return -1;
          cmp = (a.storyPoints ?? 0) - (b.storyPoints ?? 0);
          break;
        }
        case 'dueDate': {
          if (!a.dueDate && !b.dueDate) return 0;
          if (!a.dueDate) return 1;
          if (!b.dueDate) return -1;
          cmp = Date.parse(a.dueDate) - Date.parse(b.dueDate);
          break;
        }
        case 'updated':
          cmp = Date.parse(a.updated) - Date.parse(b.updated);
          break;
      }
      return cmp * mult;
    });
    return sorted;
  }, [baseResults, sortCol, sortDir]);

  const error = workspaceMode === 'live' ? liveError ?? undefined : localEval.error;

  const autocompleteCtx = useMemo<JqlAutocompleteContext>(() => {
    const statusSet = new Set<string>(['To Do', 'In Progress', 'In Review', 'Done']);
    const typeSet = new Set<string>(['Story', 'Bug', 'Task', 'Epic', 'Incident', 'Service Request']);
    const labelSet = new Set<string>();
    const userMap = new Map<string, { displayName: string; accountId: string }>();

    userMap.set(currentUser.accountId, {
      displayName: currentUser.displayName,
      accountId: currentUser.accountId,
    });
    for (const u of users) {
      userMap.set(u.accountId, { displayName: u.displayName, accountId: u.accountId });
    }
    for (const iss of issues) {
      statusSet.add(iss.status.name);
      typeSet.add(iss.issueType);
      for (const l of iss.labels) labelSet.add(l);
      if (iss.assignee) {
        userMap.set(iss.assignee.accountId, {
          displayName: iss.assignee.displayName,
          accountId: iss.assignee.accountId,
        });
      }
    }

    return {
      projects: projects.map((p) => p.key),
      statuses: Array.from(statusSet),
      priorities: ['Highest', 'High', 'Medium', 'Low', 'Lowest'],
      issueTypes: Array.from(typeSet),
      users: Array.from(userMap.values()),
      labels: Array.from(labelSet).slice(0, 40),
    };
  }, [projects, issues, users, currentUser]);

  const suggestions = useMemo(
    () => getJqlSuggestions(jqlInput, cursorPos, autocompleteCtx),
    [jqlInput, cursorPos, autocompleteCtx]
  );

  useEffect(() => {
    setActiveSuggestionIdx(0);
    setHasNavigatedSuggestions(false);
  }, [suggestions.items.length, suggestions.replaceStart]);

  const pushHistory = (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setQueryHistory((prev) => {
      const next = [trimmed, ...prev.filter((q) => q !== trimmed)].slice(0, 15);
      try {
        localStorage.setItem(EXPLORER_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const executeQuery = async (targetJql: string) => {
    setAppliedJql(targetJql);
    setSelectedKeys([]);
    setAutocompleteOpen(false);
    pushHistory(targetJql);

    if (workspaceMode === 'live') {
      setSearchingLive(true);
      setLiveError(null);
      setLiveNextPageToken(undefined);
      setLiveIsLast(true);
      const res = await runLiveJqlSearch(targetJql);
      setSearchingLive(false);
      if (res.ok) {
        setLiveResultKeys(res.issues.map((i) => i.key));
        setLiveNextPageToken(res.nextPageToken);
        setLiveIsLast(Boolean(res.isLast || !res.nextPageToken));
      } else {
        setLiveError(res.error ?? 'Jira Cloud JQL query failed.');
      }
    } else {
      setLiveResultKeys(null);
      setLiveNextPageToken(undefined);
      setLiveIsLast(true);
      setLiveError(null);
    }
  };

  const handleLoadMoreLive = async () => {
    if (workspaceMode !== 'live' || !liveNextPageToken || loadingMoreLive) return;
    setLoadingMoreLive(true);
    const res = await runLiveJqlSearch(appliedJql, liveNextPageToken);
    setLoadingMoreLive(false);
    if (res.ok) {
      setLiveResultKeys((prev) => {
        const existing = prev ?? [];
        const seen = new Set(existing);
        return [...existing, ...res.issues.map((i) => i.key).filter((k) => !seen.has(k))];
      });
      setLiveNextPageToken(res.nextPageToken);
      setLiveIsLast(Boolean(res.isLast || !res.nextPageToken));
    }
  };

  useEffect(() => {
    if (!pendingExplorerJql) return;
    const jql = pendingExplorerJql;
    setJqlInput(jql);
    setCursorPos(jql.length);
    clearPendingExplorerJql();
    void executeQuery(jql);
  }, [pendingExplorerJql, clearPendingExplorerJql]);

  const acceptSuggestion = (item: JqlSuggestionItem) => {
    const before = jqlInput.slice(0, suggestions.replaceStart);
    const after = jqlInput.slice(suggestions.replaceEnd);
    const nextValue = `${before}${item.insertText}${after}`;
    const nextCursor = before.length + item.insertText.length;

    setJqlInput(nextValue);
    setCursorPos(nextCursor);
    setHasNavigatedSuggestions(false);
    setActiveSuggestionIdx(0);
    setAutocompleteOpen(item.kind === 'field' || item.kind === 'operator' || item.kind === 'keyword');

    requestAnimationFrame(() => {
      if (jqlInputRef.current) {
        jqlInputRef.current.focus();
        jqlInputRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const toggleSort = (col: SortColumnKey) => {
    if (sortCol !== col) {
      setSortCol(col);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
    }
  };

  const renderSortIcon = (col: SortColumnKey) => {
    if (sortCol !== col) {
      return <ArrowUpDown className="h-3 w-3 opacity-35 group-hover/th:opacity-80" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-accent" />
    ) : (
      <ArrowDown className="h-3 w-3 text-accent" />
    );
  };

  const allSelected = results.length > 0 && results.every((r) => selectedKeys.includes(r.key));

  const toggleSelectAll = () => {
    if (allSelected) setSelectedKeys([]);
    else setSelectedKeys(results.map((r) => r.key));
  };

  const toggleOne = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleRunJql = (e?: React.FormEvent) => {
    e?.preventDefault();
    void executeQuery(jqlInput);
  };

  const handleExportCsv = () => {
    const target =
      selectedKeys.length > 0 ? results.filter((r) => selectedKeys.includes(r.key)) : results;
    exportToCsv(
      'jira-desktop-issues.csv',
      [
        'Key',
        'Project',
        'Type',
        'Summary',
        'Status',
        'Priority',
        'Assignee',
        'Reporter',
        'Labels',
        'Story Points',
        'Due Date',
        'Updated',
      ],
      target.map((i) => [
        i.key,
        i.projectKey,
        i.issueType,
        i.summary,
        i.status.name,
        i.priority,
        i.assignee?.displayName ?? 'Unassigned',
        i.reporter.displayName,
        i.labels.join(';'),
        i.storyPoints ?? '',
        i.dueDate ?? '',
        i.updated,
      ])
    );
    pushToast({ type: 'success', title: `Exported ${target.length} issues to CSV` });
  };

  const handleExportJson = () => {
    const target =
      selectedKeys.length > 0 ? results.filter((r) => selectedKeys.includes(r.key)) : results;
    exportToJson('jira-desktop-issues.json', target);
    pushToast({ type: 'success', title: `Exported ${target.length} issues to JSON` });
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Saved Filters Sidebar */}
      <aside className="w-64 shrink-0 border-r border-subtle bg-sidebar/60 p-3 flex flex-col overflow-y-auto">
        <div className="flex items-center justify-between px-2 pb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
            Saved Views & JQL
          </span>
          <button
            type="button"
            onClick={() => setSaveModalOpen(true)}
            title="Save current JQL query"
            className="rounded-md p-1 text-txt-muted hover:bg-hover hover:text-accent"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-1">
          {savedFilters.map((f) => {
            const isActive = appliedJql === f.jql;
            const isCloudFilter =
              workspaceMode === 'live' && !f.id.startsWith('flt-') && !f.isBuiltIn;
            return (
              <div
                key={f.id}
                className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  isActive
                    ? 'bg-accent-subtle text-txt-primary'
                    : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setJqlInput(f.jql);
                    setCursorPos(f.jql.length);
                    void executeQuery(f.jql);
                  }}
                  title={isCloudFilter ? `${f.name} (Synced with Jira Cloud)` : f.name}
                  className="flex flex-1 items-center gap-2 min-w-0 text-left"
                >
                  <Bookmark
                    className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-accent' : 'text-txt-muted'}`}
                  />
                  <span className="truncate font-medium">{f.name}</span>
                  {isCloudFilter && (
                    <Cloud
                      className="h-3 w-3 shrink-0 text-sky-600 dark:text-sky-400 opacity-75"
                      aria-label="Jira Cloud Filter"
                    />
                  )}
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleFilterFavorite(f.id)}
                    title={f.favorite ? 'Unfavourite filter' : 'Favourite filter'}
                    className={`${
                      f.favorite
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-txt-muted opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Star className={`h-3 w-3 ${f.favorite ? 'fill-current' : ''}`} />
                  </button>
                  {!f.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => setPendingDeleteFilter(f)}
                      title="Delete filter"
                      className="text-txt-muted opacity-0 group-hover:opacity-100 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {saveModalOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!filterNameDraft.trim() || savingFilter) return;
              setSavingFilter(true);
              void Promise.resolve(saveFilter(filterNameDraft, jqlInput)).finally(() => {
                setSavingFilter(false);
                setFilterNameDraft('');
                setSaveModalOpen(false);
              });
            }}
            className="mt-4 rounded-xl border border-strong bg-surface p-3 space-y-2"
          >
            <div className="text-[11px] font-semibold text-txt-primary">
              {workspaceMode === 'live' ? 'Save Filter to Jira Cloud' : 'Save Current Filter'}
            </div>
            <input
              autoFocus
              value={filterNameDraft}
              onChange={(e) => setFilterNameDraft(e.target.value)}
              placeholder="View name..."
              className="w-full rounded-md border border-subtle bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="rounded px-2 py-1 text-[11px] text-txt-muted hover:text-txt-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!filterNameDraft.trim() || savingFilter}
                className="rounded bg-accent px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
              >
                {savingFilter ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </aside>

      {/* Main JQL Workspace */}
      <div className="relative flex flex-1 flex-col overflow-hidden min-w-0">
        {/* JQL Query Bar */}
        <div className="border-b border-subtle bg-surface/80 p-4 space-y-2.5">
          <form onSubmit={handleRunJql} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <div className="relative flex-1 min-w-[260px]" ref={queryBoxRef}>
              <SearchCode className="absolute left-3 top-2.5 h-4 w-4 text-accent" />
              <input
                ref={jqlInputRef}
                value={jqlInput}
                onChange={(e) => {
                  setJqlInput(e.target.value);
                  setCursorPos(e.target.selectionStart ?? e.target.value.length);
                  setAutocompleteOpen(true);
                }}
                onClick={(e) => {
                  setCursorPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
                }}
                onKeyUp={(e) => {
                  if (
                    e.key !== 'ArrowDown' &&
                    e.key !== 'ArrowUp' &&
                    e.key !== 'Enter' &&
                    e.key !== 'Tab' &&
                    e.key !== 'Escape'
                  ) {
                    setCursorPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
                    e.preventDefault();
                    setCursorPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
                    setAutocompleteOpen(true);
                    return;
                  }
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    setAutocompleteOpen(false);
                    void executeQuery(jqlInput);
                    return;
                  }
                  if (autocompleteOpen && suggestions.items.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHasNavigatedSuggestions(true);
                      setActiveSuggestionIdx((idx) => (idx + 1) % suggestions.items.length);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHasNavigatedSuggestions(true);
                      setActiveSuggestionIdx(
                        (idx) => (idx - 1 + suggestions.items.length) % suggestions.items.length
                      );
                    } else if (e.key === 'Tab') {
                      e.preventDefault();
                      const chosen = suggestions.items[activeSuggestionIdx] ?? suggestions.items[0];
                      if (chosen) acceptSuggestion(chosen);
                    } else if (e.key === 'Enter' && hasNavigatedSuggestions) {
                      e.preventDefault();
                      const chosen = suggestions.items[activeSuggestionIdx];
                      if (chosen) acceptSuggestion(chosen);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setAutocompleteOpen(false);
                    }
                  }
                }}
                placeholder={`Enter JQL e.g. project = PLAT AND updated >= -7d ORDER BY priority DESC (${mods.autocomplete} for suggestions)`}
                className="w-full rounded-xl border border-strong bg-canvas pl-9 pr-28 py-2 font-mono text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
              />
              <span
                title={syntaxCheck.error ?? error ?? 'JQL syntax is valid'}
                className={`absolute right-3 top-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  !syntaxCheck.valid
                    ? 'bg-rose-500/20 text-rose-700 dark:text-rose-400'
                    : error
                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {!syntaxCheck.valid ? 'Syntax Error' : error ? 'Query Error' : 'JQL Valid'}
              </span>

              {autocompleteOpen && suggestions.items.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-strong bg-elevated p-1.5 shadow-2xl">
                  <div className="flex items-center justify-between px-2 py-1 text-[10px] text-txt-muted">
                    <span>JQL Suggestions</span>
                    <span className="font-mono">Tab / ↑↓ · Esc to close</span>
                  </div>
                  {suggestions.items.map((item, idx) => {
                    const active = idx === activeSuggestionIdx;
                    return (
                      <button
                        key={`${item.kind}-${item.label}-${idx}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => acceptSuggestion(item)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? 'bg-accent-subtle text-txt-primary'
                            : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                              item.kind === 'field'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : item.kind === 'operator'
                                ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                : item.kind === 'keyword'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {item.kind}
                          </span>
                          <span className="font-mono truncate font-medium text-txt-primary">
                            {item.label}
                          </span>
                        </div>
                        {item.detail && (
                          <span className="text-[11px] text-txt-muted truncate shrink-0">
                            {item.detail}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={searchingLive}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {searchingLive ? 'Running...' : 'Run'}
            </button>

            {/* Query History Dropdown */}
            <div className="relative" ref={historyMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setHistoryMenuOpen((o) => !o);
                  setColumnsMenuOpen(false);
                }}
                title="Recent JQL queries"
                className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-3 py-2 text-xs font-medium text-txt-secondary hover:text-txt-primary"
              >
                <History className="h-3.5 w-3.5" />
                History
              </button>

              {historyMenuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1.5 w-96 max-w-[85vw] rounded-xl border border-strong bg-elevated p-2 shadow-2xl">
                  <div className="flex items-center justify-between px-2 pb-1.5 border-b border-subtle mb-1">
                    <span className="text-[11px] font-semibold text-txt-primary">
                      Recent Queries ({queryHistory.length})
                    </span>
                    {queryHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setQueryHistory([]);
                          try {
                            localStorage.removeItem(EXPLORER_HISTORY_KEY);
                          } catch {
                            // ignore
                          }
                        }}
                        className="text-[11px] text-txt-muted hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {queryHistory.length === 0 ? (
                    <div className="px-2 py-4 text-center text-xs text-txt-muted">
                      No recent queries yet. Run a JQL search to record history.
                    </div>
                  ) : (
                    <div className="max-h-64 overflow-y-auto space-y-0.5">
                      {queryHistory.map((q, idx) => (
                        <button
                          key={`${q}-${idx}`}
                          type="button"
                          onClick={() => {
                            setHistoryMenuOpen(false);
                            setJqlInput(q);
                            setCursorPos(q.length);
                            void executeQuery(q);
                          }}
                          className="block w-full rounded-lg px-2.5 py-1.5 text-left font-mono text-[11px] text-txt-secondary hover:bg-hover hover:text-txt-primary truncate"
                          title={q}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Column Chooser Popover */}
            <div className="relative" ref={columnsMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setColumnsMenuOpen((o) => !o);
                  setHistoryMenuOpen(false);
                }}
                title="Customize table columns"
                className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-3 py-2 text-xs font-medium text-txt-secondary hover:text-txt-primary"
              >
                <Columns3 className="h-3.5 w-3.5" />
                Columns
              </button>

              {columnsMenuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1.5 w-52 rounded-xl border border-strong bg-elevated p-2 shadow-2xl space-y-1">
                  <div className="flex items-center justify-between px-2 pb-1 border-b border-subtle">
                    <span className="text-[11px] font-semibold text-txt-primary">
                      Visible Columns
                    </span>
                    <button
                      type="button"
                      onClick={() => setVisibleCols(DEFAULT_COLUMNS)}
                      className="text-[10px] text-accent hover:underline"
                    >
                      Reset
                    </button>
                  </div>
                  {COLUMN_DEFS.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center justify-between rounded-lg px-2 py-1 text-xs text-txt-secondary hover:bg-hover hover:text-txt-primary cursor-pointer"
                    >
                      <span>{col.label}</span>
                      <input
                        type="checkbox"
                        checked={visibleCols[col.key]}
                        onChange={(e) =>
                          setVisibleCols((prev) => ({
                            ...prev,
                            [col.key]: e.target.checked,
                          }))
                        }
                        className="rounded border-strong text-accent focus:ring-accent"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              title="Export CSV"
              className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-3 py-2 text-xs font-medium text-txt-secondary hover:text-txt-primary"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              title="Export JSON"
              className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-3 py-2 text-xs font-medium text-txt-secondary hover:text-txt-primary"
            >
              <FileJson className="h-3.5 w-3.5" />
              JSON
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-txt-muted">Presets:</span>
              {JQL_SNIPPETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setJqlInput(s.jql);
                    setCursorPos(s.jql.length);
                    void executeQuery(s.jql);
                  }}
                  className="rounded-md border border-subtle bg-elevated px-2 py-0.5 text-[11px] text-txt-secondary hover:border-accent/40 hover:text-txt-primary"
                >
                  {s.label}
                </button>
              ))}
              {sortCol && (
                <button
                  type="button"
                  onClick={() => setSortCol(null)}
                  className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent-subtle px-2 py-0.5 text-[11px] text-accent"
                >
                  Sorted: {sortCol} ({sortDir})
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
            <span className="text-xs text-txt-muted tabular-nums">
              {results.length} matching issue{results.length === 1 ? '' : 's'}
              {workspaceMode === 'live' && liveResultKeys !== null && !liveIsLast ? '+' : ''}
            </span>
          </div>

          {!syntaxCheck.valid ? (
            <div className="text-xs text-rose-700 dark:text-rose-400">{syntaxCheck.error}</div>
          ) : (
            error && <div className="text-xs text-rose-700 dark:text-rose-400">{error}</div>
          )}
        </div>

        {/* Data Grid */}
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-subtle bg-elevated/95 backdrop-blur">
              <tr className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                <th className="w-10 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      allSelected
                        ? 'border-accent bg-accent text-white'
                        : 'border-strong bg-canvas'
                    }`}
                  >
                    {allSelected && <Check className="h-3 w-3" />}
                  </button>
                </th>
                <th className="px-3 py-2.5 w-28">
                  <button
                    type="button"
                    onClick={() => toggleSort('key')}
                    className="group/th inline-flex items-center gap-1 uppercase hover:text-txt-primary"
                  >
                    Key {renderSortIcon('key')}
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('summary')}
                    className="group/th inline-flex items-center gap-1 uppercase hover:text-txt-primary"
                  >
                    Summary {renderSortIcon('summary')}
                  </button>
                </th>
                {visibleCols.status && (
                  <th className="px-3 py-2.5 w-36">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="group/th inline-flex items-center gap-1 uppercase hover:text-txt-primary"
                    >
                      Status {renderSortIcon('status')}
                    </button>
                  </th>
                )}
                {visibleCols.priority && (
                  <th className="px-3 py-2.5 w-28">
                    <button
                      type="button"
                      onClick={() => toggleSort('priority')}
                      className="group/th inline-flex items-center gap-1 uppercase hover:text-txt-primary"
                    >
                      Priority {renderSortIcon('priority')}
                    </button>
                  </th>
                )}
                {visibleCols.assignee && (
                  <th className="px-3 py-2.5 w-44">
                    <button
                      type="button"
                      onClick={() => toggleSort('assignee')}
                      className="group/th inline-flex items-center gap-1 uppercase hover:text-txt-primary"
                    >
                      Assignee {renderSortIcon('assignee')}
                    </button>
                  </th>
                )}
                {visibleCols.reporter && (
                  <th className="px-3 py-2.5 w-40">
                    <button
                      type="button"
                      onClick={() => toggleSort('reporter')}
                      className="group/th inline-flex items-center gap-1 uppercase hover:text-txt-primary"
                    >
                      Reporter {renderSortIcon('reporter')}
                    </button>
                  </th>
                )}
                {visibleCols.labels && <th className="px-3 py-2.5 w-40">Labels</th>}
                {visibleCols.storyPoints && (
                  <th className="px-3 py-2.5 w-20 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('storyPoints')}
                      className="group/th inline-flex items-center justify-end gap-1 uppercase hover:text-txt-primary ml-auto"
                    >
                      Pts {renderSortIcon('storyPoints')}
                    </button>
                  </th>
                )}
                {visibleCols.dueDate && (
                  <th className="px-3 py-2.5 w-28">
                    <button
                      type="button"
                      onClick={() => toggleSort('dueDate')}
                      className="group/th inline-flex items-center gap-1 uppercase hover:text-txt-primary"
                    >
                      Due {renderSortIcon('dueDate')}
                    </button>
                  </th>
                )}
                {visibleCols.assets && <th className="px-3 py-2.5 w-24">Assets</th>}
                {visibleCols.updated && (
                  <th className="px-4 py-2.5 w-28 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('updated')}
                      className="group/th inline-flex items-center justify-end gap-1 uppercase hover:text-txt-primary ml-auto"
                    >
                      Updated {renderSortIcon('updated')}
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {results.map((issue) => {
                const selected = selectedKeys.includes(issue.key);
                return (
                  <tr
                    key={issue.key}
                    className={`transition-colors ${
                      selected ? 'bg-accent-subtle/60' : 'hover:bg-hover/60'
                    }`}
                  >
                    <td className="px-4 density-row">
                      <button
                        type="button"
                        onClick={() => toggleOne(issue.key)}
                        className={`flex h-4 w-4 items-center justify-center rounded border ${
                          selected
                            ? 'border-accent bg-accent text-white'
                            : 'border-strong bg-canvas'
                        }`}
                      >
                        {selected && <Check className="h-3 w-3" />}
                      </button>
                    </td>
                    <td className="px-3 density-row font-mono font-semibold text-accent whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openIssue(issue.key)}
                        className="inline-flex items-center gap-1.5 hover:underline"
                      >
                        <IssueTypeIcon type={issue.issueType} className="h-3.5 w-3.5" />
                        {issue.key}
                      </button>
                    </td>
                    <td className="px-3 density-row max-w-md">
                      <button
                        type="button"
                        onClick={() => openIssue(issue.key)}
                        className="flex items-center gap-2 text-left min-w-0 w-full"
                      >
                        <span className="truncate font-medium text-txt-primary hover:text-accent">
                          {issue.summary}
                        </span>
                        {!visibleCols.assets && issue.linkedAssetIds.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300 shrink-0">
                            <Database className="h-2.5 w-2.5" />
                            {issue.linkedAssetIds.length}
                          </span>
                        )}
                      </button>
                    </td>
                    {visibleCols.status && (
                      <td className="px-3 density-row">
                        <StatusBadge status={issue.status} compact />
                      </td>
                    )}
                    {visibleCols.priority && (
                      <td className="px-3 density-row">
                        <PriorityBadge priority={issue.priority} />
                      </td>
                    )}
                    {visibleCols.assignee && (
                      <td className="px-3 density-row">
                        <UserAvatar user={issue.assignee} size="xs" showName />
                      </td>
                    )}
                    {visibleCols.reporter && (
                      <td className="px-3 density-row">
                        <UserAvatar user={issue.reporter} size="xs" showName />
                      </td>
                    )}
                    {visibleCols.labels && (
                      <td className="px-3 density-row">
                        <div className="flex flex-wrap gap-1 max-w-[180px]">
                          {issue.labels.length === 0 ? (
                            <span className="text-txt-muted">—</span>
                          ) : (
                            issue.labels.slice(0, 3).map((lbl) => (
                              <span
                                key={lbl}
                                className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-txt-secondary border border-subtle"
                              >
                                {lbl}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                    )}
                    {visibleCols.storyPoints && (
                      <td className="px-3 density-row text-right font-mono tabular-nums text-txt-muted">
                        {issue.storyPoints ?? '—'}
                      </td>
                    )}
                    {visibleCols.dueDate && (
                      <td className="px-3 density-row font-mono text-[11px] text-txt-muted whitespace-nowrap">
                        {issue.dueDate ? issue.dueDate.slice(0, 10) : '—'}
                      </td>
                    )}
                    {visibleCols.assets && (
                      <td className="px-3 density-row">
                        {issue.linkedAssetIds.length > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 border border-amber-500/25">
                            <Database className="h-2.5 w-2.5" />
                            {issue.linkedAssetIds.length} CI
                          </span>
                        ) : (
                          <span className="text-txt-muted">—</span>
                        )}
                      </td>
                    )}
                    {visibleCols.updated && (
                      <td className="px-4 density-row text-right text-[11px] text-txt-muted whitespace-nowrap">
                        {formatRelativeTime(issue.updated)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {workspaceMode === 'live' &&
            liveResultKeys !== null &&
            !liveIsLast &&
            Boolean(liveNextPageToken) && (
              <div className="flex items-center justify-between border-t border-subtle bg-canvas/40 px-4 py-3 text-xs text-txt-muted">
                <span>Loaded {results.length} matching issues so far</span>
                <button
                  type="button"
                  disabled={loadingMoreLive}
                  onClick={() => void handleLoadMoreLive()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-primary hover:border-accent/50 disabled:opacity-50"
                >
                  {loadingMoreLive && <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />}
                  {loadingMoreLive ? 'Loading more...' : 'Load More Results'}
                </button>
              </div>
            )}
        </div>

        {/* Floating Bulk Action Bar */}
        {selectedKeys.length > 0 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-2.5 rounded-2xl border border-accent/50 bg-elevated px-4 py-2.5 shadow-2xl animate-fade-scale">
            <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-semibold text-white tabular-nums">
              {selectedKeys.length} selected
            </span>

            <select
              defaultValue=""
              onChange={(e) => {
                const st = BULK_STATUSES.find((s) => s.name === e.target.value);
                if (st) void bulkUpdateIssues(selectedKeys, { status: st });
                e.target.value = '';
              }}
              className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-primary"
            >
              <option value="" disabled>
                Set Status...
              </option>
              {BULK_STATUSES.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  void bulkUpdateIssues(selectedKeys, {
                    priority: e.target.value as PriorityName,
                  });
                }
                e.target.value = '';
              }}
              className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-primary"
            >
              <option value="" disabled>
                Set Priority...
              </option>
              {(['Highest', 'High', 'Medium', 'Low', 'Lowest'] as PriorityName[]).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <div className="w-44">
              <UserPicker
                compact
                placement="top"
                allowUnassigned
                unassignedLabel="Unassigned"
                placeholder="Assign To..."
                users={users}
                onSearchRemote={
                  workspaceMode === 'live'
                    ? async (q) => {
                        const res = await dataService.searchUsersLive(q);
                        return res.ok ? res.users : [];
                      }
                    : undefined
                }
                onSelect={(u) => void bulkUpdateIssues(selectedKeys, { assignee: u })}
              />
            </div>

            <button
              type="button"
              onClick={() => setSelectedKeys([])}
              className="ml-1 text-xs text-txt-muted hover:text-txt-primary"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteFilter)}
        tone="danger"
        title={pendingDeleteFilter ? `Delete "${pendingDeleteFilter.name}"?` : 'Delete Filter?'}
        description={
          pendingDeleteFilter &&
          workspaceMode === 'live' &&
          !pendingDeleteFilter.id.startsWith('flt-') &&
          !pendingDeleteFilter.isBuiltIn
            ? 'This will permanently delete this saved filter from your Jira Cloud account.'
            : 'This saved filter will be removed from your workspace.'
        }
        confirmLabel="Delete Filter"
        onCancel={() => setPendingDeleteFilter(null)}
        onConfirm={() => {
          if (pendingDeleteFilter) {
            void deleteFilter(pendingDeleteFilter.id);
          }
          setPendingDeleteFilter(null);
        }}
      />
    </div>
  );
};
