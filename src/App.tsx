import React, { useEffect, useRef } from 'react';
import { Database, Loader2, X } from 'lucide-react';
import { CreateIssueModal } from './components/common/CreateIssueModal';
import { IssueDetailDrawer } from './components/drawers/IssueDetailDrawer';
import { CommandPalette } from './components/layout/CommandPalette';
import { ShortcutsModal } from './components/layout/ShortcutsModal';
import { Sidebar } from './components/layout/Sidebar';
import { TitleBar } from './components/layout/TitleBar';
import { ToastContainer } from './components/layout/ToastContainer';
import { WorkspaceTabBar } from './components/layout/WorkspaceTabBar';
import { AssetsView } from './components/views/AssetsView';
import { AssetDetailCard } from './components/views/assets/AssetDetailCard';
import { BacklogSprintsView } from './components/views/BacklogSprintsView';
import { BoardsView } from './components/views/BoardsView';
import { ConnectionsView } from './components/views/ConnectionsView';
import { DashboardView } from './components/views/DashboardView';
import { IssueExplorerView } from './components/views/IssueExplorerView';
import { MyWorkView } from './components/views/MyWorkView';
import { ServiceQueuesView } from './components/views/ServiceQueuesView';
import { SettingsView } from './components/views/SettingsView';
import { TimelineView } from './components/views/TimelineView';
import { getElectronBridge } from './services/dataService';
import type { NavView } from './shared/types';
import { normalizeLiveWatch } from './shared/liveWatchConfig';
import { useAppStore } from './store/useAppStore';
import { isMacPlatform } from './utils/platform';
import { WORKSPACE_TAB_ID } from './utils/workspaceTabs';

const G_NAV_MAP: Record<string, NavView> = {
  m: 'my-work',
  d: 'dashboard',
  e: 'explorer',
  b: 'boards',
  s: 'backlog',
  t: 'timeline',
  q: 'queues',
  a: 'assets',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    target.isContentEditable
  );
}

export const App: React.FC = () => {
  const {
    initialized,
    activeView,
    openTabs,
    activeTabId,
    assetObjects,
    inspectedAssetById,
    assetDetailLoading,
    workspaceMode,
    preferences,
    initApp,
    syncLiveWorkspace,
    pollLiveUpdates,
    openIssue,
    openAsset,
    openAssetTab,
    openCreateIssueModal,
    setActiveView,
    closeTab,
  } = useAppStore();

  const liveWatch = normalizeLiveWatch(preferences.liveWatch);

  const gChordTimerRef = useRef<number | null>(null);
  const gChordActiveRef = useRef(false);
  const startupUpdateCheckedRef = useRef(false);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  useEffect(() => {
    const bridge = getElectronBridge();
    if (!bridge?.updater) return;
    void bridge.updater.getState().then((s) => {
      useAppStore.getState().setAppUpdateState(s);
    });
    return bridge.updater.onStateChanged((s) => {
      useAppStore.getState().setAppUpdateState(s);
    });
  }, []);

  useEffect(() => {
    if (!initialized || startupUpdateCheckedRef.current) return;
    const bridge = getElectronBridge();
    if (!bridge?.updater) return;
    startupUpdateCheckedRef.current = true;
    if (preferences.checkUpdatesOnLaunch === false) return;
    const timer = window.setTimeout(() => {
      void useAppStore.getState().checkForUpdates({ silent: true });
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [initialized, preferences.checkUpdatesOnLaunch]);

  useEffect(() => {
    if (workspaceMode !== 'live' || preferences.autoRefreshMinutes <= 0) return;
    const ms = preferences.autoRefreshMinutes * 60 * 1000;
    const id = window.setInterval(() => {
      void syncLiveWorkspace();
    }, ms);
    return () => window.clearInterval(id);
  }, [workspaceMode, preferences.autoRefreshMinutes, syncLiveWorkspace]);

  useEffect(() => {
    if (workspaceMode !== 'live' || !liveWatch.enabled) return;
    const ms = liveWatch.intervalSeconds * 1000;
    const id = window.setInterval(() => {
      void pollLiveUpdates();
    }, ms);
    return () => window.clearInterval(id);
  }, [workspaceMode, liveWatch.enabled, liveWatch.intervalSeconds, pollLiveUpdates]);

  useEffect(() => {
    const bridge = getElectronBridge();
    if (!bridge) return;
    return bridge.app.onNotificationClick((issueKey) => {
      openIssue(issueKey);
    });
  }, [openIssue]);

  useEffect(() => {
    const bridge = getElectronBridge();
    if (!bridge?.app?.onTrayAction) return;
    return bridge.app.onTrayAction((action) => {
      if (action === 'sync-now') {
        if (useAppStore.getState().workspaceMode === 'live') {
          void syncLiveWorkspace();
        } else {
          setActiveView('connections');
        }
      } else if (action === 'new-issue') {
        openCreateIssueModal();
      }
    });
  }, [syncLiveWorkspace, setActiveView, openCreateIssueModal]);

  useEffect(() => {
    const bridge = getElectronBridge();
    if (!bridge?.app?.onMenuAction) return;
    return bridge.app.onMenuAction((action) => {
      const store = useAppStore.getState();
      switch (action) {
        case 'new-issue':
          store.openCreateIssueModal();
          break;
        case 'command-palette':
          store.setCommandPaletteOpen(!store.commandPaletteOpen);
          break;
        case 'close-tab':
          if (store.activeTabId !== WORKSPACE_TAB_ID) {
            store.closeTab(store.activeTabId);
          } else {
            void bridge.window.close();
          }
          break;
        case 'reopen-tab':
          store.reopenLastClosedTab();
          break;
        case 'next-tab':
          if (store.openTabs.length > 0) {
            store.cycleTab(1);
          }
          break;
        case 'prev-tab':
          if (store.openTabs.length > 0) {
            store.cycleTab(-1);
          }
          break;
        case 'sync-now':
          if (store.workspaceMode === 'live') {
            void store.syncLiveWorkspace();
          } else {
            store.activateTab(WORKSPACE_TAB_ID);
            store.setActiveView('connections');
          }
          break;
        case 'open-settings':
          store.activateTab(WORKSPACE_TAB_ID);
          store.setActiveView('settings');
          break;
        case 'open-shortcuts':
          store.setShortcutsModalOpen(!store.shortcutsModalOpen);
          break;
        case 'check-for-updates':
          store.activateTab(WORKSPACE_TAB_ID);
          store.setActiveView('settings');
          void store.checkForUpdates();
          break;
      }
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const store = useAppStore.getState();

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        store.setCommandPaletteOpen(!store.commandPaletteOpen);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        store.reopenLastClosedTab();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        if (store.activeTabId !== WORKSPACE_TAB_ID) {
          e.preventDefault();
          store.closeTab(store.activeTabId);
          return;
        }
      }

      if (
        (e.ctrlKey && e.key === 'Tab') ||
        (isMacPlatform() &&
          e.metaKey &&
          e.shiftKey &&
          (e.code === 'BracketRight' || e.code === 'BracketLeft'))
      ) {
        if (store.openTabs.length > 0) {
          e.preventDefault();
          const delta = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : e.code === 'BracketRight' ? 1 : -1;
          store.cycleTab(delta);
          return;
        }
      }

      if (isMacPlatform() && e.metaKey && !e.shiftKey && !e.altKey && e.key === ',') {
        e.preventDefault();
        store.activateTab(WORKSPACE_TAB_ID);
        store.setActiveView('settings');
        return;
      }

      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (store.commandPaletteOpen) {
          store.setCommandPaletteOpen(false);
          return;
        }
        if (store.shortcutsModalOpen) {
          store.setShortcutsModalOpen(false);
          return;
        }
        if (store.createIssueModalOpen) {
          store.closeCreateIssueModal();
          return;
        }
        if (store.activeTabId !== WORKSPACE_TAB_ID) {
          store.activateTab(WORKSPACE_TAB_ID);
          return;
        }
      }

      if (isEditableElement(e.target) || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const keyLower = e.key.toLowerCase();

      if (gChordActiveRef.current) {
        gChordActiveRef.current = false;
        if (gChordTimerRef.current) window.clearTimeout(gChordTimerRef.current);
        const dest = G_NAV_MAP[keyLower];
        if (dest) {
          e.preventDefault();
          store.setActiveView(dest);
          return;
        }
      }

      if (keyLower === 'g') {
        gChordActiveRef.current = true;
        if (gChordTimerRef.current) window.clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = window.setTimeout(() => {
          gChordActiveRef.current = false;
        }, 900);
        return;
      }

      if (keyLower === 'c') {
        e.preventDefault();
        store.openCreateIssueModal();
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        store.setShortcutsModalOpen(!store.shortcutsModalOpen);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const preventFileDropNavigation = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', preventFileDropNavigation);
    window.addEventListener('drop', preventFileDropNavigation);
    return () => {
      window.removeEventListener('dragover', preventFileDropNavigation);
      window.removeEventListener('drop', preventFileDropNavigation);
    };
  }, []);

  const renderView = (view: NavView) => {
    switch (view) {
      case 'my-work':
        return <MyWorkView />;
      case 'dashboard':
        return <DashboardView />;
      case 'explorer':
        return <IssueExplorerView />;
      case 'boards':
        return <BoardsView />;
      case 'backlog':
        return <BacklogSprintsView />;
      case 'timeline':
        return <TimelineView />;
      case 'queues':
        return <ServiceQueuesView />;
      case 'assets':
        return <AssetsView />;
      case 'connections':
        return <ConnectionsView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <MyWorkView />;
    }
  };

  const renderDynamicTabContent = () => {
    const activeTab =
      activeTabId === WORKSPACE_TAB_ID
        ? null
        : openTabs.find((t) => t.id === activeTabId) ?? null;

    if (!activeTab) return null;

    if (activeTab.kind === 'issue') {
      return <IssueDetailDrawer embedded />;
    }

    if (activeTab.kind === 'asset') {
      const asset =
        assetObjects.find((a) => a.id === activeTab.assetId) ??
        (activeTab.assetId ? inspectedAssetById[activeTab.assetId] : undefined);
      if (asset) {
        return (
          <AssetDetailCard
            asset={asset}
            embeddedInTab
            onSelectAsset={(id) => openAssetTab(id)}
            onOpenInCmdb={() => openAsset(asset.id, true)}
            onCloseTab={() => closeTab(activeTab.id)}
          />
        );
      }
      if (assetDetailLoading) {
        return (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 p-8 text-center bg-sidebar/60">
            <Loader2 className="h-6 w-6 animate-spin text-accent" />
            <div className="text-xs font-medium text-txt-secondary">
              Loading asset {activeTab.title} from Jira Cloud...
            </div>
          </div>
        );
      }
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center bg-sidebar/60">
          <Database className="h-8 w-8 text-amber-400/80" />
          <div className="text-sm font-semibold text-txt-primary">
            Asset {activeTab.title} is not currently loaded
          </div>
          <p className="max-w-sm text-xs text-txt-muted">
            Switch to Assets CMDB to search for or reload this configuration item.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => openAsset(activeTab.assetId ?? null, true)}
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Open Assets CMDB
            </button>
            <button
              type="button"
              onClick={() => closeTab(activeTab.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-txt-secondary hover:text-txt-primary"
            >
              <X className="h-3.5 w-3.5" />
              Close Tab
            </button>
          </div>
        </div>
      );
    }

    if (activeTab.kind === 'view' && activeTab.view) {
      return renderView(activeTab.view);
    }

    return null;
  };

  if (!initialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-canvas text-xs text-txt-muted">
        Loading JIRA Desktop workstation...
      </div>
    );
  }

  const dynamicContent = renderDynamicTabContent();
  const isWorkspaceVisible = !dynamicContent;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-canvas text-txt-primary">
      <TitleBar />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <WorkspaceTabBar />
          <main className="flex-1 overflow-hidden bg-canvas">
            <div className={`h-full w-full ${isWorkspaceVisible ? '' : 'hidden'}`}>
              {renderView(activeView)}
            </div>
            {dynamicContent && <div className="h-full w-full">{dynamicContent}</div>}
          </main>
        </div>
      </div>

      <CommandPalette />
      <CreateIssueModal />
      <ShortcutsModal />
      <ToastContainer />
    </div>
  );
};

export default App;
