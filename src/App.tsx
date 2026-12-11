import React, { useEffect, useRef } from 'react';
import { CreateIssueModal } from './components/common/CreateIssueModal';
import { IssueDetailDrawer } from './components/drawers/IssueDetailDrawer';
import { CommandPalette } from './components/layout/CommandPalette';
import { ShortcutsModal } from './components/layout/ShortcutsModal';
import { Sidebar } from './components/layout/Sidebar';
import { TitleBar } from './components/layout/TitleBar';
import { ToastContainer } from './components/layout/ToastContainer';
import { AssetsView } from './components/views/AssetsView';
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
    workspaceMode,
    preferences,
    initApp,
    syncLiveWorkspace,
    pollLiveUpdates,
    openIssue,
  } = useAppStore();

  const liveWatch = normalizeLiveWatch(preferences.liveWatch);

  const gChordTimerRef = useRef<number | null>(null);
  const gChordActiveRef = useRef(false);

  useEffect(() => {
    void initApp();
  }, [initApp]);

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
    const onKeyDown = (e: KeyboardEvent) => {
      const store = useAppStore.getState();

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        store.setCommandPaletteOpen(!store.commandPaletteOpen);
        return;
      }

      if (e.key === 'Escape') {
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
        if (store.selectedIssueKey) {
          store.openIssue(null);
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

  const renderView = () => {
    switch (activeView) {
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

  if (!initialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-canvas text-xs text-txt-muted">
        Loading JIRA Desktop workstation...
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-canvas text-txt-primary">
      <TitleBar />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-hidden bg-canvas">{renderView()}</main>
      </div>

      <IssueDetailDrawer />
      <CommandPalette />
      <CreateIssueModal />
      <ShortcutsModal />
      <ToastContainer />
    </div>
  );
};

export default App;
