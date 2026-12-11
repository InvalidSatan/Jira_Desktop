import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Database,
  Filter,
  Headphones,
  Inbox,
  Kanban,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { AssetStatusBadge, IssueTypeIcon, StatusBadge } from '../common/Badges';

interface PaletteItem {
  id: string;
  category: 'Actions' | 'Views' | 'Issues' | 'Assets CMDB' | 'Saved Filters';
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  icon: React.ReactNode;
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    issues,
    assetObjects,
    savedFilters,
    preferences,
    setActiveView,
    openIssue,
    openAsset,
    openCreateIssueModal,
    updatePreferences,
    syncLiveWorkspace,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [commandPaletteOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const actionItems: PaletteItem[] = [
      {
        id: 'act-create-issue',
        category: 'Actions',
        title: 'Create New Issue',
        subtitle: 'Open Quick Issue Creator (Shortcut: C)',
        icon: <Plus className="h-4 w-4 text-accent" />,
        onSelect: () => openCreateIssueModal(),
      },
      {
        id: 'act-toggle-theme',
        category: 'Actions',
        title: `Switch to ${preferences.theme === 'dark' ? 'Porcelain Light' : 'Obsidian Dark'} Theme`,
        subtitle: 'Toggle workspace visual appearance',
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
        icon: <ArrowRight className="h-4 w-4 text-emerald-400" />,
        onSelect: () => void syncLiveWorkspace(),
      },
    ];

    const viewItems: PaletteItem[] = [
      {
        id: 'vw-my-work',
        category: 'Views',
        title: 'Go to My Work Inbox',
        subtitle: 'Assigned, watching, mentioned & approvals',
        icon: <Inbox className="h-4 w-4 text-sky-400" />,
        onSelect: () => setActiveView('my-work'),
      },
      {
        id: 'vw-boards',
        category: 'Views',
        title: 'Go to Kanban & Scrum Boards',
        subtitle: 'Drag-and-drop sprint and operations boards',
        icon: <Kanban className="h-4 w-4 text-violet-400" />,
        onSelect: () => setActiveView('boards'),
      },
      {
        id: 'vw-queues',
        category: 'Views',
        title: 'Go to JSM Service Queues',
        subtitle: 'SLA timers, customer incidents & CAB approvals',
        icon: <Headphones className="h-4 w-4 text-emerald-400" />,
        onSelect: () => setActiveView('queues'),
      },
      {
        id: 'vw-assets',
        category: 'Views',
        title: 'Go to Assets & CMDB Dependency Graph',
        subtitle: 'Schemas, AQL explorer & blast-radius topology',
        icon: <Database className="h-4 w-4 text-amber-400" />,
        onSelect: () => setActiveView('assets'),
      },
      {
        id: 'vw-dashboard',
        category: 'Views',
        title: 'Go to Analytics Dashboard',
        subtitle: 'Sprint burndown, SLA compliance & team workload',
        icon: <BarChart3 className="h-4 w-4 text-blue-400" />,
        onSelect: () => setActiveView('dashboard'),
      },
      {
        id: 'vw-settings',
        category: 'Views',
        title: 'Open Appearance & Settings',
        subtitle: 'Theme, accent color, UI density',
        icon: <Settings className="h-4 w-4 text-txt-muted" />,
        onSelect: () => setActiveView('settings'),
      },
    ];

    const issueItems: PaletteItem[] = issues
      .filter(
        (i) =>
          !q ||
          i.key.toLowerCase().includes(q) ||
          i.summary.toLowerCase().includes(q) ||
          i.labels.some((l) => l.toLowerCase().includes(q))
      )
      .slice(0, q ? 12 : 6)
      .map((i) => ({
        id: `iss-${i.key}`,
        category: 'Issues',
        title: `${i.key}  ${i.summary}`,
        subtitle: `${i.projectKey} · ${i.issueType}${i.assignee ? ` · ${i.assignee.displayName}` : ''}`,
        badge: <StatusBadge status={i.status} compact />,
        icon: <IssueTypeIcon type={i.issueType} className="h-4 w-4" />,
        onSelect: () => openIssue(i.key),
      }));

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
      .map((a) => ({
        id: `ast-${a.id}`,
        category: 'Assets CMDB',
        title: `${a.objectKey}  ${a.label}`,
        subtitle: `${a.objectTypeName}${a.serialNumber ? ` · S/N ${a.serialNumber}` : ''}${
          a.criticality ? ` · ${a.criticality}` : ''
        }`,
        badge: <AssetStatusBadge status={a.status} />,
        icon: <Database className="h-4 w-4 text-amber-400" />,
        onSelect: () => openAsset(a.id, true),
      }));

    const filterItems: PaletteItem[] = savedFilters
      .filter((f) => !q || f.name.toLowerCase().includes(q) || f.jql.toLowerCase().includes(q))
      .slice(0, 4)
      .map((f) => ({
        id: `flt-${f.id}`,
        category: 'Saved Filters',
        title: f.name,
        subtitle: f.jql,
        icon: <Filter className="h-4 w-4 text-sky-400" />,
        onSelect: () => setActiveView('explorer'),
      }));

    const all = [...actionItems, ...viewItems, ...issueItems, ...assetItems, ...filterItems];
    if (!q) return all;

    return all.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false) ||
        item.category.toLowerCase().includes(q)
    );
  }, [
    query,
    issues,
    assetObjects,
    savedFilters,
    preferences.theme,
    openCreateIssueModal,
    updatePreferences,
    syncLiveWorkspace,
    setActiveView,
    openIssue,
    openAsset,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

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
            placeholder="Type an issue key, asset name, view, or action..."
            className="flex-1 bg-transparent text-sm text-txt-primary placeholder:text-txt-muted focus:outline-none"
          />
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
