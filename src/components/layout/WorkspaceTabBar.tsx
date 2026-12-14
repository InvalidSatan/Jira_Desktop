import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarRange,
  Copy,
  Database,
  ExternalLink,
  Headphones,
  Inbox,
  Kanban,
  ListTodo,
  Plug,
  Plus,
  RotateCcw,
  SearchCode,
  Settings,
  X,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import type { NavView, WorkspaceTab } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { getModifierLabels } from '../../utils/platform';
import { WORKSPACE_TAB_ID } from '../../utils/workspaceTabs';
import { IssueTypeIcon } from '../common/Badges';

const VIEW_META: Record<NavView, { label: string; icon: React.ReactNode }> = {
  'my-work': { label: 'My Work', icon: <Inbox className="h-3.5 w-3.5" /> },
  dashboard: { label: 'Analytics', icon: <BarChart3 className="h-3.5 w-3.5" /> },
  explorer: { label: 'JQL Explorer', icon: <SearchCode className="h-3.5 w-3.5" /> },
  boards: { label: 'Boards', icon: <Kanban className="h-3.5 w-3.5" /> },
  backlog: { label: 'Backlog & Sprints', icon: <ListTodo className="h-3.5 w-3.5" /> },
  timeline: { label: 'Roadmap Timeline', icon: <CalendarRange className="h-3.5 w-3.5" /> },
  queues: { label: 'Service Queues', icon: <Headphones className="h-3.5 w-3.5" /> },
  assets: { label: 'Assets CMDB', icon: <Database className="h-3.5 w-3.5" /> },
  connections: { label: 'Connections', icon: <Plug className="h-3.5 w-3.5" /> },
  settings: { label: 'Appearance', icon: <Settings className="h-3.5 w-3.5" /> },
};

interface TabContextMenuState {
  tab: WorkspaceTab;
  x: number;
  y: number;
}

export const WorkspaceTabBar: React.FC = () => {
  const {
    activeView,
    openTabs,
    activeTabId,
    closedTabsHistory,
    issues,
    assetObjects,
    workspaceMode,
    connection,
    activateTab,
    openViewTab,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    reopenLastClosedTab,
    pushToast,
  } = useAppStore();

  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const mods = getModifierLabels();

  useEffect(() => {
    if (!contextMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const onScroll = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu]);

  const workspaceMeta = VIEW_META[activeView] ?? VIEW_META['my-work'];
  const isWorkspaceActive = activeTabId === WORKSPACE_TAB_ID;
  const hasAssetsViewTab = openTabs.some(
    (t) => t.kind === 'view' && t.view === 'assets'
  );
  const showQuickAssetsButton = !hasAssetsViewTab && activeView !== 'assets';

  const openContextMenuForTab = (e: React.MouseEvent, tab: WorkspaceTab) => {
    e.preventDefault();
    const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 228));
    const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 240));
    setContextMenu({ tab, x, y });
  };

  const getKeyForTab = (tab: WorkspaceTab): string | null => {
    if (tab.kind === 'issue' && tab.issueKey) return tab.issueKey;
    if (tab.kind === 'asset' && tab.assetId) {
      const liveAsset = assetObjects.find((a) => a.id === tab.assetId);
      return liveAsset?.objectKey ?? tab.title;
    }
    return null;
  };

  return (
    <>
      <div
        role="tablist"
        aria-label="Open workspace tabs"
        className="flex h-9 shrink-0 items-center gap-1 border-b border-subtle bg-sidebar/95 px-2 select-none"
      >
        {/* Pinned Workspace Root Tab */}
        <button
          type="button"
          role="tab"
          aria-selected={isWorkspaceActive}
          data-tab-id={WORKSPACE_TAB_ID}
          onClick={() => activateTab(WORKSPACE_TAB_ID)}
          title={`Workspace view: ${workspaceMeta.label}`}
          className={`relative flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
            isWorkspaceActive
              ? 'border-strong bg-canvas text-txt-primary shadow-sm'
              : 'border-transparent text-txt-secondary hover:bg-hover hover:text-txt-primary'
          }`}
        >
          {isWorkspaceActive && (
            <span className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-t bg-accent" />
          )}
          <span className={isWorkspaceActive ? 'text-accent' : 'text-txt-muted'}>
            {workspaceMeta.icon}
          </span>
          <span className="whitespace-nowrap">{workspaceMeta.label}</span>
        </button>

        {openTabs.length > 0 && (
          <span className="mx-0.5 h-4 w-px shrink-0 bg-subtle" aria-hidden="true" />
        )}

        {/* Dynamic Open Tabs */}
        <div className="flex flex-1 items-center gap-1 overflow-x-auto min-w-0">
          {openTabs.length === 0 ? (
            <span className="hidden lg:inline px-2 text-[11px] text-txt-muted truncate">
              Click any ticket or open an asset in a tab to switch side-by-side
            </span>
          ) : (
            openTabs.map((tab) => {
              const isActive = activeTabId === tab.id;
              const liveIssue =
                tab.kind === 'issue' && tab.issueKey
                  ? issues.find((i) => i.key === tab.issueKey)
                  : undefined;
              const liveAsset =
                tab.kind === 'asset' && tab.assetId
                  ? assetObjects.find((a) => a.id === tab.assetId)
                  : undefined;

              const title = liveAsset?.objectKey ?? liveIssue?.key ?? tab.title;
              const subtitle = liveAsset?.label ?? liveIssue?.summary ?? tab.subtitle;

              const tabIcon =
                tab.kind === 'issue' ? (
                  <IssueTypeIcon
                    type={liveIssue?.issueType ?? 'Task'}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                ) : tab.kind === 'asset' ? (
                  <Database className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <span className={isActive ? 'text-accent' : 'text-emerald-400'}>
                    {(tab.view && VIEW_META[tab.view]?.icon) ?? (
                      <Database className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </span>
                );

              return (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={isActive}
                  data-tab-id={tab.id}
                  onAuxClick={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      closeTab(tab.id);
                    }
                  }}
                  onContextMenu={(e) => openContextMenuForTab(e, tab)}
                  title={subtitle ? `${title} — ${subtitle}` : title}
                  className={`group relative flex h-7 max-w-[230px] shrink-0 items-center rounded-md border transition-colors ${
                    isActive
                      ? 'border-strong bg-canvas text-txt-primary shadow-sm'
                      : 'border-subtle/60 bg-surface/60 text-txt-secondary hover:border-subtle hover:bg-hover hover:text-txt-primary'
                  }`}
                >
                  {isActive && (
                    <span className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-t bg-accent" />
                  )}

                  <button
                    type="button"
                    onClick={() => activateTab(tab.id)}
                    className="flex h-full min-w-0 items-center gap-1.5 pl-2.5 pr-1 text-left text-xs"
                  >
                    {tabIcon}
                    <span
                      className={`truncate ${
                        tab.kind === 'issue' || tab.kind === 'asset'
                          ? 'font-mono font-semibold text-accent shrink-0'
                          : 'font-medium'
                      }`}
                    >
                      {title}
                    </span>
                    {subtitle && (
                      <span className="max-w-[105px] truncate text-[11px] text-txt-muted">
                        {subtitle}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    aria-label={`Close ${title}`}
                    title={`Close ${title} (${mods.closeTab})`}
                    className={`mr-1 flex h-4 w-4 shrink-0 items-center justify-center rounded text-txt-muted transition-opacity hover:bg-elevated hover:text-txt-primary ${
                      isActive
                        ? 'opacity-80 hover:opacity-100'
                        : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Right Utility Controls */}
        <div className="flex shrink-0 items-center gap-1 border-l border-subtle/60 pl-1.5">
          {closedTabsHistory.length > 0 && (
            <button
              type="button"
              onClick={reopenLastClosedTab}
              title={`Reopen closed tab (${mods.reopenTab})`}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-subtle bg-elevated px-2 text-[11px] text-txt-secondary hover:border-accent/40 hover:text-txt-primary transition-colors"
            >
              <RotateCcw className="h-3 w-3 text-accent" />
              <span className="hidden sm:inline">Reopen</span>
            </button>
          )}

          {showQuickAssetsButton && (
            <button
              type="button"
              onClick={() => openViewTab('assets', 'Assets CMDB')}
              title="Open Assets CMDB in a tab alongside open tickets"
              className="inline-flex h-6 items-center gap-1 rounded-md border border-subtle bg-elevated px-2 text-[11px] font-medium text-txt-secondary hover:border-accent/40 hover:text-txt-primary transition-colors"
            >
              <Plus className="h-3 w-3 text-accent" />
              <Database className="h-3 w-3 text-amber-400" />
              <span>Assets</span>
            </button>
          )}

          {openTabs.length > 1 && (
            <button
              type="button"
              onClick={closeAllTabs}
              title="Close all open tabs"
              className="inline-flex h-6 items-center gap-1 rounded-md border border-subtle bg-elevated px-2 text-[11px] text-txt-muted hover:border-strong hover:text-txt-primary transition-colors"
            >
              <X className="h-3 w-3" />
              <span>Close all</span>
            </button>
          )}
        </div>
      </div>

      {/* Tab Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-52 rounded-xl border border-strong bg-surface p-1.5 shadow-2xl text-xs animate-fade-scale"
        >
          <button
            type="button"
            onClick={() => {
              closeTab(contextMenu.tab.id);
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-txt-primary hover:bg-hover"
          >
            <span>Close Tab</span>
            <span className="font-mono text-[10px] text-txt-muted">{mods.closeTab}</span>
          </button>
          <button
            type="button"
            disabled={openTabs.length <= 1}
            onClick={() => {
              closeOtherTabs(contextMenu.tab.id);
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-txt-primary hover:bg-hover disabled:opacity-40"
          >
            <span>Close Other Tabs</span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllTabs();
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-txt-primary hover:bg-hover"
          >
            <span>Close All Tabs</span>
          </button>

          {getKeyForTab(contextMenu.tab) && (
            <>
              <div className="my-1 h-px bg-subtle" />
              <button
                type="button"
                onClick={() => {
                  const key = getKeyForTab(contextMenu.tab);
                  if (key) {
                    void navigator.clipboard?.writeText(key);
                    pushToast({
                      type: 'success',
                      title: 'Copied to clipboard',
                      description: key,
                    });
                  }
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-txt-primary hover:bg-hover"
              >
                <Copy className="h-3.5 w-3.5 text-txt-muted" />
                <span>Copy Key</span>
              </button>
            </>
          )}

          {workspaceMode === 'live' &&
            connection?.siteUrl &&
            contextMenu.tab.kind === 'issue' &&
            contextMenu.tab.issueKey && (
              <button
                type="button"
                onClick={() => {
                  void dataService.openExternal(
                    `${connection.siteUrl}/browse/${contextMenu.tab.issueKey}`
                  );
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-txt-primary hover:bg-hover"
              >
                <ExternalLink className="h-3.5 w-3.5 text-txt-muted" />
                <span>Open in Jira Web</span>
              </button>
            )}

          {closedTabsHistory.length > 0 && (
            <>
              <div className="my-1 h-px bg-subtle" />
              <button
                type="button"
                onClick={() => {
                  reopenLastClosedTab();
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-txt-primary hover:bg-hover"
              >
                <span className="inline-flex items-center gap-2">
                  <RotateCcw className="h-3.5 w-3.5 text-accent" />
                  <span>Reopen Closed Tab</span>
                </span>
                <span className="font-mono text-[10px] text-txt-muted">{mods.reopenTab}</span>
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
};
