import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  BarChart3,
  CalendarRange,
  Clock,
  Database,
  Filter,
  Headphones,
  Inbox,
  Kanban,
  ListTodo,
  Loader2,
  Moon,
  Plug,
  Plus,
  Search,
  SearchCode,
  Settings,
  Sun,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import type { AssetObject, Issue } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { AssetStatusBadge, IssueTypeIcon, StatusBadge } from '../common/Badges';

interface PaletteItem {
  id: string;
  category:
    | 'Actions'
    | 'Recently Viewed'
    | 'Views'
    | 'Issues'
    | 'Assets CMDB'
    | 'Saved Filters'
    | 'Remote Jira & Assets';
  title: string;
  subtitle?: string;
  keywords?: string;
  badge?: React.ReactNode;
  icon: React.ReactNode;
  onSelect: () => void;
}

const JIRA_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/i;

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    workspaceMode,
    issues,
    assetObjects,
    savedFilters,
    recentlyViewedItems,
    preferences,
    setActiveView,
    openExplorerWithJql,
    openIssue,
    openAsset,
    openAssetTab,
    openCreateIssueModal,
    updatePreferences,
    syncLiveWorkspace,
    checkForUpdates,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [remoteIssues, setRemoteIssues] = useState<Issue[]>([]);
  const [remoteAssets, setRemoteAssets] = useState<AssetObject[]>([]);
  const [remoteSearching, setRemoteSearching] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      setRemoteIssues([]);
      setRemoteAssets([]);
      setRemoteSearching(false);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [commandPaletteOpen]);

  useEffect(() => {
    if (!commandPaletteOpen || workspaceMode !== 'live') {
      setRemoteIssues([]);
      setRemoteAssets([]);
      setRemoteSearching(false);
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteIssues([]);
      setRemoteAssets([]);
      setRemoteSearching(false);
      return;
    }

    let cancelled = false;
    setRemoteSearching(true);
    const timer = window.setTimeout(() => {
      const escaped = trimmed.replace(/"/g, '\\"');
      const jql = JIRA_KEY_PATTERN.test(trimmed)
        ? `key = "${trimmed.toUpperCase()}"`
        : `text ~ "${escaped}" ORDER BY updated DESC`;

      const issueReq = dataService
        .searchIssuesLive(jql, 8)
        .then((res) => (res.ok ? res.issues : []))
        .catch(() => [] as Issue[]);

      const assetReq =
        trimmed.length >= 3
          ? dataService
              .searchAssetsBySerialLive(trimmed)
              .then((res) => (res.ok ? res.objects : []))
              .catch(() => [] as AssetObject[])
          : Promise.resolve([] as AssetObject[]);

      void Promise.all([issueReq, assetReq]).then(([foundIssues, foundAssets]) => {
        if (cancelled) return;
        setRemoteIssues(foundIssues);
        setRemoteAssets(foundAssets);
        setRemoteSearching(false);
      });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [commandPaletteOpen, workspaceMode, query]);

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim();
    const q = trimmed.toLowerCase();

    const matchesKeywords = (item: PaletteItem) =>
      !q ||
      item.title.toLowerCase().includes(q) ||
      (item.subtitle?.toLowerCase().includes(q) ?? false) ||
      (item.keywords?.toLowerCase().includes(q) ?? false) ||
      item.category.toLowerCase().includes(q);

    const allActionItems: PaletteItem[] = [
      {
        id: 'act-create-issue',
        category: 'Actions',
        title: 'Create New Issue',
        subtitle: 'Open Quick Issue Creator (Shortcut: C)',
        keywords: 'new ticket bug task incident',
        icon: <Plus className="h-4 w-4 text-accent" />,
        onSelect: () => openCreateIssueModal(),
      },
      {
        id: 'act-toggle-theme',
        category: 'Actions',
        title: `Switch to ${preferences.theme === 'dark' ? 'Porcelain Light' : 'Obsidian Dark'} Theme`,
        subtitle: 'Toggle workspace visual appearance',
        keywords: 'theme light dark porcelain obsidian mode',
        icon:
          preferences.theme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4 text-indigo-400" />
          ),
        onSelect: () =>
          updatePreferences({ theme: preferences.theme === 'dark' ? 'light' : 'dark' }),
      },
      {
        id: 'act-sync',
        category: 'Actions',
        title: 'Sync Workspace Data',
        subtitle: 'Refresh issues, queues, boards & assets',
        keywords: 'refresh reload jira cloud',
        icon: <ArrowRight className="h-4 w-4 text-emerald-400" />,
        onSelect: () => void syncLiveWorkspace(),
      },
      {
        id: 'act-check-updates',
        category: 'Actions',
        title: 'Check for Software Updates',
        subtitle: 'Check GitHub Releases for a newer version of JIRA Desktop',
        keywords: 'update upgrade version github release download',
        icon: <ArrowDownToLine className="h-4 w-4 text-accent" />,
        onSelect: () => {
          setActiveView('settings');
          void checkForUpdates();
        },
      },
    ];
    const actionItems = allActionItems.filter(matchesKeywords);

    const recentItems: PaletteItem[] = recentlyViewedItems
      .map<PaletteItem>((r) => ({
        id: `rec-${r.id}`,
        category: 'Recently Viewed',
        title: r.title,
        subtitle: r.subtitle ?? (r.kind === 'issue' ? 'Ticket' : 'CMDB Asset'),
        icon:
          r.kind === 'issue' ? (
            <Clock className="h-4 w-4 text-accent" />
          ) : (
            <Database className="h-4 w-4 text-amber-400" />
          ),
        onSelect: () => {
          if (r.kind === 'issue' && r.issueKey) {
            openIssue(r.issueKey);
          } else if (r.kind === 'asset' && r.assetId) {
            openAssetTab(r.assetId);
          }
        },
      }))
      .filter(matchesKeywords)
      .slice(0, 5);

    const allViewItems: PaletteItem[] = [
      {
        id: 'vw-my-work',
        category: 'Views',
        title: 'Go to My Work Inbox',
        subtitle: 'Assigned, watching, mentioned & approvals',
        keywords: 'inbox notifications approvals triage',
        icon: <Inbox className="h-4 w-4 text-sky-400" />,
        onSelect: () => setActiveView('my-work'),
      },
      {
        id: 'vw-dashboard',
        category: 'Views',
        title: 'Go to Analytics Dashboard',
        subtitle: 'Sprint burndown, SLA compliance & imported Jira gadgets',
        keywords: 'charts metrics reports gadgets',
        icon: <BarChart3 className="h-4 w-4 text-blue-400" />,
        onSelect: () => setActiveView('dashboard'),
      },
      {
        id: 'vw-explorer',
        category: 'Views',
        title: 'Go to JQL Issue Explorer',
        subtitle: 'Run JQL queries, saved filters & bulk actions',
        keywords: 'jql search query export csv bulk',
        icon: <SearchCode className="h-4 w-4 text-cyan-400" />,
        onSelect: () => setActiveView('explorer'),
      },
      {
        id: 'vw-boards',
        category: 'Views',
        title: 'Go to Kanban & Scrum Boards',
        subtitle: 'Drag-and-drop sprint and operations boards',
        keywords: 'kanban scrum columns board',
        icon: <Kanban className="h-4 w-4 text-violet-400" />,
        onSelect: () => setActiveView('boards'),
      },
      {
        id: 'vw-backlog',
        category: 'Views',
        title: 'Go to Backlog & Sprints',
        subtitle: 'Sprint planning, epics & story point estimation',
        keywords: 'sprint backlog epics planning',
        icon: <ListTodo className="h-4 w-4 text-indigo-400" />,
        onSelect: () => setActiveView('backlog'),
      },
      {
        id: 'vw-timeline',
        category: 'Views',
        title: 'Go to Roadmap Timeline',
        subtitle: 'Epic Gantt schedule & milestone dependencies',
        keywords: 'roadmap timeline gantt schedule',
        icon: <CalendarRange className="h-4 w-4 text-teal-400" />,
        onSelect: () => setActiveView('timeline'),
      },
      {
        id: 'vw-queues',
        category: 'Views',
        title: 'Go to JSM Service Queues',
        subtitle: 'SLA timers, customer incidents & CAB approvals',
        keywords: 'jsm service desk support queues sla',
        icon: <Headphones className="h-4 w-4 text-emerald-400" />,
        onSelect: () => setActiveView('queues'),
      },
      {
        id: 'vw-assets',
        category: 'Views',
        title: 'Go to Assets & CMDB Dependency Graph',
        subtitle: 'Schemas, AQL explorer & blast-radius topology',
        keywords: 'cmdb assets aql graph topology',
        icon: <Database className="h-4 w-4 text-amber-400" />,
        onSelect: () => setActiveView('assets'),
      },
      {
        id: 'vw-connections',
        category: 'Views',
        title: 'Go to Jira Connections',
        subtitle: 'Live Jira Cloud site URL, API token & sync diagnostics',
        keywords: 'connection auth api token sync live',
        icon: <Plug className="h-4 w-4 text-emerald-400" />,
        onSelect: () => setActiveView('connections'),
      },
      {
        id: 'vw-settings',
        category: 'Views',
        title: 'Open Appearance & Settings',
        subtitle: 'Theme, accent color, UI density & canned templates',
        keywords: 'settings preferences live watch templates',
        icon: <Settings className="h-4 w-4 text-txt-muted" />,
        onSelect: () => setActiveView('settings'),
      },
    ];
    const viewItems = allViewItems.filter(matchesKeywords);

    const localIssueKeys = new Set<string>();
    const issueItems: PaletteItem[] = issues
      .filter(
        (i) =>
          !q ||
          i.key.toLowerCase().includes(q) ||
          i.summary.toLowerCase().includes(q) ||
          i.labels.some((l) => l.toLowerCase().includes(q))
      )
      .slice(0, q ? 12 : 6)
      .map((i) => {
        localIssueKeys.add(i.key);
        return {
          id: `iss-${i.key}`,
          category: 'Issues',
          title: `${i.key}  ${i.summary}`,
          subtitle: `${i.projectKey} · ${i.issueType}${i.assignee ? ` · ${i.assignee.displayName}` : ''}`,
          badge: <StatusBadge status={i.status} compact />,
          icon: <IssueTypeIcon type={i.issueType} className="h-4 w-4" />,
          onSelect: () => openIssue(i.key),
        };
      });

    const localAssetIds = new Set<string>();
    const assetItems: PaletteItem[] = assetObjects
      .filter(
        (a) =>
          !q ||
          a.objectKey.toLowerCase().includes(q) ||
          a.label.toLowerCase().includes(q) ||
          a.objectTypeName.toLowerCase().includes(q) ||
          (a.serialNumber?.toLowerCase().includes(q) ?? false) ||
          a.attributes.some((attr) => attr.value.toLowerCase().includes(q))
      )
      .slice(0, q ? 10 : 4)
      .map((a) => {
        localAssetIds.add(a.id);
        return {
          id: `ast-${a.id}`,
          category: 'Assets CMDB',
          title: `${a.objectKey}  ${a.label}`,
          subtitle: `${a.objectTypeName}${a.serialNumber ? ` · S/N ${a.serialNumber}` : ''}${
            a.criticality ? ` · ${a.criticality}` : ''
          }`,
          badge: a.status ? (
            <AssetStatusBadge status={a.status} category={a.statusCategory} />
          ) : undefined,
          icon: <Database className="h-4 w-4 text-amber-400" />,
          onSelect: () => openAsset(a.id, true),
        };
      });

    const filterItems: PaletteItem[] = savedFilters
      .filter((f) => !q || f.name.toLowerCase().includes(q) || f.jql.toLowerCase().includes(q))
      .slice(0, q ? 8 : 4)
      .map((f) => ({
        id: `flt-${f.id}`,
        category: 'Saved Filters',
        title: f.name,
        subtitle: f.jql,
        icon: <Filter className="h-4 w-4 text-sky-400" />,
        onSelect: () => openExplorerWithJql(f.jql),
      }));

    const remoteItems: PaletteItem[] = [];
    if (workspaceMode === 'live' && trimmed.length >= 2) {
      if (JIRA_KEY_PATTERN.test(trimmed)) {
        const upperKey = trimmed.toUpperCase();
        if (!issues.some((i) => i.key.toUpperCase() === upperKey)) {
          remoteItems.push({
            id: `rem-direct-${upperKey}`,
            category: 'Remote Jira & Assets',
            title: `Open remote issue ${upperKey}`,
            subtitle: 'Fetch directly from Jira Cloud by issue key',
            icon: <Search className="h-4 w-4 text-accent" />,
            onSelect: () => openIssue(upperKey),
          });
        }
      }

      for (const ri of remoteIssues) {
        if (localIssueKeys.has(ri.key)) continue;
        remoteItems.push({
          id: `rem-iss-${ri.key}`,
          category: 'Remote Jira & Assets',
          title: `${ri.key}  ${ri.summary}`,
          subtitle: `${ri.projectKey} · ${ri.issueType} · Jira Cloud`,
          badge: <StatusBadge status={ri.status} compact />,
          icon: <IssueTypeIcon type={ri.issueType} className="h-4 w-4" />,
          onSelect: () => openIssue(ri.key),
        });
      }

      for (const ra of remoteAssets) {
        if (localAssetIds.has(ra.id)) continue;
        remoteItems.push({
          id: `rem-ast-${ra.id}`,
          category: 'Remote Jira & Assets',
          title: `${ra.objectKey}  ${ra.label}`,
          subtitle: `${ra.objectTypeName}${ra.serialNumber ? ` · S/N ${ra.serialNumber}` : ''} · Remote CMDB`,
          badge: ra.status ? (
            <AssetStatusBadge status={ra.status} category={ra.statusCategory} />
          ) : undefined,
          icon: <Database className="h-4 w-4 text-amber-400" />,
          onSelect: () => {
            const curr = useAppStore.getState();
            if (!curr.assetObjects.some((x) => x.id === ra.id)) {
              useAppStore.setState((s) => ({
                assetObjects: [...s.assetObjects, ra],
              }));
            }
            openAsset(ra.id, true);
          },
        });
      }
    }

    return [
      ...actionItems,
      ...recentItems,
      ...viewItems,
      ...issueItems,
      ...assetItems,
      ...filterItems,
      ...remoteItems,
    ];
  }, [
    query,
    workspaceMode,
    issues,
    assetObjects,
    savedFilters,
    recentlyViewedItems,
    remoteIssues,
    remoteAssets,
    preferences.theme,
    openCreateIssueModal,
    updatePreferences,
    syncLiveWorkspace,
    setActiveView,
    openExplorerWithJql,
    openIssue,
    openAsset,
    openAssetTab,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (selectedIndex >= items.length && items.length > 0) {
      setSelectedIndex(items.length - 1);
    }
  }, [items.length, selectedIndex]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, commandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((idx) => (items.length > 0 ? (idx + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((idx) => (items.length > 0 ? (idx - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[selectedIndex]) {
      e.preventDefault();
      items[selectedIndex].onSelect();
      setCommandPaletteOpen(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setCommandPaletteOpen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm pt-[12vh] px-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-subtle px-4 py-3">
          <Search className="h-4 w-4 text-accent shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type an issue key, label, asset serial, filter, view, or action..."
            className="flex-1 bg-transparent text-sm text-txt-primary placeholder:text-txt-muted focus:outline-none"
          />
          {remoteSearching && <Loader2 className="h-4 w-4 animate-spin text-accent shrink-0" />}
          <kbd className="rounded border border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-txt-muted">
            ESC
          </kbd>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-txt-muted">
              No matching issues, CMDB assets, or commands found.
            </div>
          ) : (
            items.map((item, idx) => {
              const showGroupHeader = idx === 0 || items[idx - 1].category !== item.category;
              const active = idx === selectedIndex;
              return (
                <React.Fragment key={item.id}>
                  {showGroupHeader && (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
                      {item.category}
                    </div>
                  )}
                  <button
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      item.onSelect();
                      setCommandPaletteOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      active ? 'bg-accent-subtle text-txt-primary' : 'hover:bg-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0">{item.icon}</span>
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-txt-primary">
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div className="truncate text-[11px] text-txt-muted">{item.subtitle}</div>
                        )}
                      </div>
                    </div>
                    {item.badge && <div className="shrink-0">{item.badge}</div>}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-subtle bg-surface px-4 py-2 text-[11px] text-txt-muted">
          <span>Use ↑↓ to navigate · Enter to open</span>
          <span>{items.length} results</span>
        </div>
      </div>
    </div>
  );
};
