import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Database,
  Download,
  FileJson,
  Play,
  Plus,
  SearchCode,
  Star,
  Trash2,
} from 'lucide-react';
import { STATUS_CATALOG } from '../../data/demoData';
import { dataService } from '../../services/dataService';
import type { Issue, IssueStatus, PriorityName } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { exportToCsv, exportToJson, formatRelativeTime } from '../../utils/formatters';
import { evaluateJql } from '../../utils/queryEngine';
import { IssueTypeIcon, PriorityBadge, StatusBadge, UserAvatar } from '../common/Badges';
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

export const IssueExplorerView: React.FC = () => {
  const {
    issues,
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
  const [liveResults, setLiveResults] = useState<Issue[] | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [searchingLive, setSearchingLive] = useState(false);

  const localEval = useMemo(
    () => evaluateJql(issues, appliedJql, currentUser.accountId),
    [issues, appliedJql, currentUser.accountId]
  );

  const results = workspaceMode === 'live' && liveResults !== null ? liveResults : localEval.results;
  const error = workspaceMode === 'live' ? liveError ?? undefined : localEval.error;

  const executeQuery = async (targetJql: string) => {
    setAppliedJql(targetJql);
    setSelectedKeys([]);
    if (workspaceMode === 'live') {
      setSearchingLive(true);
      setLiveError(null);
      const res = await runLiveJqlSearch(targetJql);
      setSearchingLive(false);
      if (res.ok) {
        setLiveResults(res.issues);
      } else {
        setLiveError(res.error ?? 'Jira Cloud JQL query failed.');
      }
    } else {
      setLiveResults(null);
      setLiveError(null);
    }
  };

  useEffect(() => {
    if (!pendingExplorerJql) return;
    const jql = pendingExplorerJql;
    setJqlInput(jql);
    clearPendingExplorerJql();
    void executeQuery(jql);
  }, [pendingExplorerJql, clearPendingExplorerJql]);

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
      ['Key', 'Project', 'Type', 'Summary', 'Status', 'Priority', 'Assignee', 'Labels', 'Updated'],
      target.map((i) => [
        i.key,
        i.projectKey,
        i.issueType,
        i.summary,
        i.status.name,
        i.priority,
        i.assignee?.displayName ?? 'Unassigned',
        i.labels.join(';'),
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
                    void executeQuery(f.jql);
                  }}
                  className="flex flex-1 items-center gap-2 min-w-0 text-left"
                >
                  <Bookmark
                    className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-accent' : 'text-txt-muted'}`}
                  />
                  <span className="truncate font-medium">{f.name}</span>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleFilterFavorite(f.id)}
                    className={`${
                      f.favorite ? 'text-amber-400' : 'text-txt-muted opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Star className={`h-3 w-3 ${f.favorite ? 'fill-current' : ''}`} />
                  </button>
                  {!f.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => deleteFilter(f.id)}
                      className="text-txt-muted opacity-0 group-hover:opacity-100 hover:text-rose-400"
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
              saveFilter(filterNameDraft, jqlInput);
              setFilterNameDraft('');
              setSaveModalOpen(false);
            }}
            className="mt-4 rounded-xl border border-strong bg-surface p-3 space-y-2"
          >
            <div className="text-[11px] font-semibold text-txt-primary">Save Current Filter</div>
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
                disabled={!filterNameDraft.trim()}
                className="rounded bg-accent px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
              >
                Save
              </button>
            </div>
          </form>
        )}
      </aside>

      {/* Main JQL Workspace */}
      <div className="relative flex flex-1 flex-col overflow-hidden">
        {/* JQL Query Bar */}
        <div className="border-b border-subtle bg-surface/80 p-4 space-y-2.5">
          <form onSubmit={handleRunJql} className="flex items-center gap-2">
            <div className="relative flex-1">
              <SearchCode className="absolute left-3 top-2.5 h-4 w-4 text-accent" />
              <input
                value={jqlInput}
                onChange={(e) => setJqlInput(e.target.value)}
                placeholder='Enter JQL e.g. project = PLAT AND priority IN (Highest, High) ORDER BY updated DESC'
                className="w-full rounded-xl border border-strong bg-canvas pl-9 pr-24 py-2 font-mono text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
              />
              <span
                className={`absolute right-3 top-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  error
                    ? 'bg-rose-500/20 text-rose-400'
                    : 'bg-emerald-500/15 text-emerald-400'
                }`}
              >
                {error ? 'Syntax Error' : 'JQL Valid'}
              </span>
            </div>
            <button
              type="submit"
              disabled={searchingLive}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {searchingLive ? 'Running...' : 'Run'}
            </button>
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
                    void executeQuery(s.jql);
                  }}
                  className="rounded-md border border-subtle bg-elevated px-2 py-0.5 text-[11px] text-txt-secondary hover:border-accent/40 hover:text-txt-primary"
                >
                  {s.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-txt-muted tabular-nums">
              {results.length} matching issue{results.length === 1 ? '' : 's'}
            </span>
          </div>

          {error && <div className="text-xs text-rose-400">{error}</div>}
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
                <th className="px-3 py-2.5 w-28">Key</th>
                <th className="px-3 py-2.5">Summary</th>
                <th className="px-3 py-2.5 w-36">Status</th>
                <th className="px-3 py-2.5 w-28">Priority</th>
                <th className="px-3 py-2.5 w-44">Assignee</th>
                <th className="px-3 py-2.5 w-20 text-right">Pts</th>
                <th className="px-4 py-2.5 w-28 text-right">Updated</th>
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
                        {issue.linkedAssetIds.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300 shrink-0">
                            <Database className="h-2.5 w-2.5" />
                            {issue.linkedAssetIds.length}
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-3 density-row">
                      <StatusBadge status={issue.status} compact />
                    </td>
                    <td className="px-3 density-row">
                      <PriorityBadge priority={issue.priority} />
                    </td>
                    <td className="px-3 density-row">
                      <UserAvatar user={issue.assignee} size="xs" showName />
                    </td>
                    <td className="px-3 density-row text-right font-mono tabular-nums text-txt-muted">
                      {issue.storyPoints ?? '—'}
                    </td>
                    <td className="px-4 density-row text-right text-[11px] text-txt-muted whitespace-nowrap">
                      {formatRelativeTime(issue.updated)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
    </div>
  );
};
