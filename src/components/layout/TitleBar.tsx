import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Layers,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { getElectronBridge } from '../../services/dataService';
import { normalizeLiveWatch } from '../../shared/liveWatchConfig';
import { useAppStore } from '../../store/useAppStore';
import { formatClockTimer, formatRelativeTime } from '../../utils/formatters';
import {
  formatLiveWatchScopeLabel,
  getWatchableDashboardQueues,
  isSelectedScopeMode,
} from '../../utils/liveWatch';
import { getModifierLabels, isMacPlatform } from '../../utils/platform';

export const TitleBar: React.FC = () => {
  const {
    workspaceMode,
    connection,
    profiles,
    activeProfileId,
    isSyncing,
    isPollingUpdates,
    liveWatchLastCheckedAt,
    preferences,
    appUpdate,
    queues,
    importedDashboards,
    activeTimer,
    switchWorkspaceMode,
    switchConnectionProfile,
    syncLiveWorkspace,
    pollLiveUpdates,
    installAppUpdate,
    updateLiveWatch,
    triggerTestNotification,
    simulateIncomingTicket,
    setCommandPaletteOpen,
    openCreateIssueModal,
    openIssue,
    pauseTimer,
    resumeTimer,
    stopAndLogTimer,
    setActiveView,
  } = useAppStore();

  const [isMaximized, setIsMaximized] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [liveMenuOpen, setLiveMenuOpen] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const bridge = getElectronBridge();
  const isMac = isMacPlatform();
  const mods = getModifierLabels();
  const liveWatch = normalizeLiveWatch(preferences.liveWatch);

  const scopeLabel = formatLiveWatchScopeLabel(liveWatch, queues, importedDashboards);
  const selectedScopeActive = isSelectedScopeMode(liveWatch.scopeMode);
  const watchedSourceNames = selectedScopeActive
    ? [
        ...getWatchableDashboardQueues(importedDashboards)
          .filter((dq) => liveWatch.watchedDashboardGadgetIds.includes(dq.watchId))
          .map((dq) => dq.name),
        ...queues
          .filter((q) => liveWatch.watchedQueueIds.includes(q.id))
          .map((q) => q.name),
        ...liveWatch.watchedProjectKeys,
      ]
    : [];

  useEffect(() => {
    if (!bridge) return;
    void bridge.window.isMaximized().then(setIsMaximized);
    const unsubMax = bridge.window.onMaximizedChanged(setIsMaximized);
    void bridge.window.isFullScreen().then(setIsFullScreen);
    const unsubFs = bridge.window.onFullScreenChanged(setIsFullScreen);
    return () => {
      unsubMax();
      unsubFs();
    };
  }, [bridge]);

  useEffect(() => {
    if (!activeTimer?.running) return;
    const id = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeTimer?.running]);

  const timerSeconds = activeTimer
    ? activeTimer.accumulatedSeconds +
      (activeTimer.running ? Math.max(0, Math.floor((tickNow - activeTimer.startedAtMs) / 1000)) : 0)
    : 0;

  return (
    <header
      className={`app-drag relative z-30 flex h-10 shrink-0 items-center justify-between border-b border-subtle bg-sidebar select-none ${
        bridge && isMac && !isFullScreen ? 'pl-[76px] pr-3' : 'px-3'
      }`}
    >
      {/* Left: Brand & Workspace Switcher */}
      <div className="app-no-drag flex items-center gap-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-white shadow-sm">
            <Layers className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-semibold tracking-tight text-txt-primary">
            JIRA <span className="text-accent">Desktop</span>
          </span>
        </div>

        <div className="h-4 w-px bg-[var(--border-subtle)]" />

        {/* Workspace Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setWsMenuOpen((o) => !o)}
            className="flex items-center gap-1.5 rounded-md border border-subtle bg-surface px-2 py-1 text-xs text-txt-secondary hover:border-strong hover:text-txt-primary transition-colors"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                workspaceMode === 'live' ? 'bg-emerald-500' : 'bg-accent'
              }`}
            />
            <span className="max-w-[170px] truncate font-medium text-txt-primary">
              {workspaceMode === 'live'
                ? connection?.profileName ||
                  connection?.siteUrl.replace(/^https?:\/\//, '') ||
                  'Jira Live'
                : 'NovaCorp Demo'}
            </span>
            <ChevronDown className="h-3 w-3 text-txt-muted" />
          </button>

          {wsMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setWsMenuOpen(false)} />
              <div className="absolute left-0 top-8 z-50 w-72 rounded-xl border border-strong bg-elevated p-1.5 shadow-2xl animate-fade-scale">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
                  Active Workspace
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWsMenuOpen(false);
                    void switchWorkspaceMode('demo');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-hover transition-colors"
                >
                  <div>
                    <div className="font-medium text-txt-primary">NovaCorp Enterprise (Demo)</div>
                    <div className="text-[11px] text-txt-muted">Full Software, JSM & Assets CMDB</div>
                  </div>
                  {workspaceMode === 'demo' && <Check className="h-3.5 w-3.5 text-accent shrink-0" />}
                </button>

                {profiles.length > 0 ? (
                  profiles.map((prof) => {
                    const isCurrentLive =
                      workspaceMode === 'live' && activeProfileId === prof.id;
                    const isDc = prof.authType === 'datacenter-pat';
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => {
                          setWsMenuOpen(false);
                          if (!prof.hasStoredToken) {
                            setActiveView('connections');
                            return;
                          }
                          if (activeProfileId === prof.id) {
                            void switchWorkspaceMode('live');
                          } else {
                            void switchConnectionProfile(prof.id);
                          }
                        }}
                        className="mt-0.5 flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-hover transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-txt-primary truncate">
                              {prof.name}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.2 text-[9px] font-semibold uppercase ${
                                isDc
                                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                  : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              }`}
                            >
                              {isDc ? 'DC' : 'Cloud'}
                            </span>
                          </div>
                          <div className="text-[11px] text-txt-muted truncate">
                            {prof.siteUrl.replace(/^https?:\/\//, '')}
                          </div>
                        </div>
                        {isCurrentLive && (
                          <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                        )}
                      </button>
                    );
                  })
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setWsMenuOpen(false);
                      if (connection?.hasStoredToken) {
                        void switchWorkspaceMode('live');
                      } else {
                        setActiveView('connections');
                      }
                    }}
                    className="mt-0.5 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-hover transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-txt-primary truncate">
                        {connection?.siteUrl
                          ? connection.siteUrl.replace(/^https?:\/\//, '')
                          : 'Connect Jira Site...'}
                      </div>
                      <div className="text-[11px] text-txt-muted truncate">
                        {connection?.email || 'Cloud API Token or Data Center PAT'}
                      </div>
                    </div>
                    {workspaceMode === 'live' && (
                      <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    )}
                  </button>
                )}

                <div className="my-1 border-t border-subtle" />
                <button
                  type="button"
                  onClick={() => {
                    setWsMenuOpen(false);
                    setActiveView('connections');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-accent hover:bg-accent-subtle transition-colors"
                >
                  Manage Jira Connections & Profiles
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Center: Global Command Search Pill */}
      <div className="app-no-drag flex flex-1 items-center justify-center px-4 max-w-lg">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="flex w-full items-center justify-between rounded-lg border border-subtle bg-surface/90 px-3 py-1 text-xs text-txt-muted hover:border-strong hover:bg-elevated hover:text-txt-secondary transition-all"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 text-txt-muted shrink-0" />
            <span className="truncate">Search issues, JQL/AQL assets, commands...</span>
          </span>
          <kbd className="ml-2 shrink-0 rounded border border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-txt-muted">
            {mods.cmdK}
          </kbd>
        </button>
      </div>

      {/* Right: Timer Pill, Quick Create, Sync, Window Controls */}
      <div className="app-no-drag flex items-center gap-1.5">
        {activeTimer && (
          <div className="flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent-subtle px-2 py-0.5 text-xs">
            <Clock className="h-3 w-3 text-accent" />
            <button
              type="button"
              onClick={() => openIssue(activeTimer.issueKey)}
              className="font-mono font-semibold text-accent hover:underline"
            >
              {activeTimer.issueKey}
            </button>
            <span className="font-mono tabular-nums text-txt-primary">
              {formatClockTimer(timerSeconds)}
            </span>
            <button
              type="button"
              onClick={activeTimer.running ? pauseTimer : resumeTimer}
              title={activeTimer.running ? 'Pause timer' : 'Resume timer'}
              className="rounded p-0.5 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              {activeTimer.running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={() => void stopAndLogTimer()}
              title="Stop and log work"
              className="inline-flex items-center gap-0.5 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-accent-hover"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              Log
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => openCreateIssueModal()}
          className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white hover:bg-accent-hover transition-colors shadow-sm"
          title="Create Issue (C)"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Create</span>
        </button>

        <button
          type="button"
          onClick={() => void syncLiveWorkspace()}
          disabled={isSyncing}
          title="Sync Workspace"
          className="rounded-md border border-subtle bg-surface p-1.5 text-txt-secondary hover:border-strong hover:text-txt-primary transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin text-accent' : ''}`} />
        </button>

        {(appUpdate.phase === 'available' ||
          appUpdate.phase === 'downloading' ||
          appUpdate.phase === 'downloaded') && (
          <button
            type="button"
            onClick={() => {
              if (appUpdate.phase === 'downloaded') {
                void installAppUpdate();
              } else {
                setActiveView('settings');
              }
            }}
            title={
              appUpdate.phase === 'downloaded'
                ? 'Install downloaded update'
                : 'Open Software Updates in Settings'
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
              appUpdate.phase === 'downloaded'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                : 'border-accent/40 bg-accent-subtle text-accent hover:brightness-110'
            }`}
          >
            {appUpdate.phase === 'downloading' ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>Updating {Math.round(appUpdate.downloadPercent ?? 0)}%</span>
              </>
            ) : appUpdate.phase === 'downloaded' ? (
              <>
                <CheckCircle2 className="h-3 w-3" />
                <span>{appUpdate.mode === 'auto' ? 'Restart to Update' : 'Install Update'}</span>
              </>
            ) : (
              <>
                <ArrowDownToLine className="h-3 w-3" />
                <span>Update v{appUpdate.latestVersion ?? ''}</span>
              </>
            )}
          </button>
        )}

        {/* Live Watch Pill & Popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setLiveMenuOpen((o) => !o)}
            title="Live Watch notifications & polling"
            className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-txt-secondary hover:border-strong hover:text-txt-primary transition-colors"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                !liveWatch.enabled
                  ? 'bg-slate-500'
                  : liveWatch.muted
                  ? 'bg-amber-400'
                  : 'bg-emerald-400 animate-pulse'
              }`}
            />
            <span>
              {!liveWatch.enabled ? 'Watch Off' : liveWatch.muted ? 'Muted' : 'Live'}
            </span>
          </button>

          {liveMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setLiveMenuOpen(false)} />
              <div className="absolute right-0 top-8 z-50 w-72 rounded-xl border border-strong bg-elevated p-3 shadow-2xl animate-fade-scale space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-txt-primary">
                    {liveWatch.muted ? (
                      <BellOff className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <Bell className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    <span>Live Watch</span>
                  </div>
                  <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-txt-muted">
                    {liveWatch.enabled ? `Every ${liveWatch.intervalSeconds}s` : 'Disabled'}
                  </span>
                </div>

                <div className="rounded-lg border border-subtle bg-canvas/60 px-2.5 py-2 text-[11px] text-txt-secondary space-y-0.5">
                  <div>
                    Status:{' '}
                    <span className="font-medium text-txt-primary">
                      {!liveWatch.enabled
                        ? 'Paused'
                        : liveWatch.muted
                        ? 'Polling quietly (alerts muted)'
                        : workspaceMode === 'live'
                        ? 'Monitoring Jira Cloud deltas'
                        : 'Demo mode (simulation ready)'}
                    </span>
                  </div>
                  <div className="text-[10px] text-txt-muted">
                    Scope:{' '}
                    <span className="text-txt-secondary font-medium">{scopeLabel}</span>
                    {liveWatch.minPriority !== 'Any' ? ` · ${liveWatch.minPriority}+` : ''}
                  </div>
                  {selectedScopeActive && (
                    <div className="space-y-1 pt-0.5">
                      {watchedSourceNames.length > 0 && (
                        <div className="truncate text-[10px] text-emerald-700 dark:text-emerald-300">
                          {watchedSourceNames.slice(0, 3).join(', ')}
                          {watchedSourceNames.length > 3
                            ? ` +${watchedSourceNames.length - 3} more`
                            : ''}
                        </div>
                      )}
                      <div className="inline-flex rounded-md border border-subtle bg-surface p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => updateLiveWatch({ scopeMode: 'selected-queues-only' })}
                          className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                            liveWatch.scopeMode === 'selected-queues-only'
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : 'text-txt-muted hover:text-txt-primary'
                          }`}
                        >
                          Selected Only
                        </button>
                        <button
                          type="button"
                          onClick={() => updateLiveWatch({ scopeMode: 'selected-queues' })}
                          className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                            liveWatch.scopeMode === 'selected-queues'
                              ? 'bg-accent-subtle text-accent'
                              : 'text-txt-muted hover:text-txt-primary'
                          }`}
                        >
                          + My Work
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="text-[10px] text-txt-muted">
                    Last check:{' '}
                    {liveWatchLastCheckedAt
                      ? formatRelativeTime(liveWatchLastCheckedAt)
                      : 'Not checked yet'}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {workspaceMode === 'live' ? (
                    <button
                      type="button"
                      onClick={() => void pollLiveUpdates()}
                      disabled={isPollingUpdates}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-subtle bg-surface px-2 py-1.5 text-[11px] font-medium text-txt-primary hover:bg-hover disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${isPollingUpdates ? 'animate-spin text-accent' : ''}`}
                      />
                      Check Now
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setLiveMenuOpen(false);
                        simulateIncomingTicket();
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-accent/40 bg-accent-subtle px-2 py-1.5 text-[11px] font-medium text-accent hover:brightness-110"
                    >
                      <Sparkles className="h-3 w-3" />
                      Simulate
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => updateLiveWatch({ muted: !liveWatch.muted })}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-subtle bg-surface px-2 py-1.5 text-[11px] font-medium text-txt-primary hover:bg-hover"
                  >
                    {liveWatch.muted ? (
                      <>
                        <Bell className="h-3 w-3 text-emerald-400" />
                        Unmute Alerts
                      </>
                    ) : (
                      <>
                        <BellOff className="h-3 w-3 text-amber-400" />
                        Mute Alerts
                      </>
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-subtle">
                  <button
                    type="button"
                    onClick={() => {
                      setLiveMenuOpen(false);
                      triggerTestNotification();
                    }}
                    className="text-[11px] font-medium text-txt-secondary hover:text-txt-primary"
                  >
                    Send Test Alert
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveMenuOpen(false);
                      setActiveView('settings');
                    }}
                    className="text-[11px] font-medium text-accent hover:underline"
                  >
                    Configure Live Watch →
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {bridge && !isMac && (
          <div className="ml-1 flex items-center border-l border-subtle pl-1.5">
            <button
              type="button"
              onClick={() => void bridge.window.minimize()}
              title="Minimize"
              className="flex h-7 w-8 items-center justify-center rounded text-txt-secondary hover:bg-hover hover:text-txt-primary transition-colors"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void bridge.window.maximize()}
              title={isMaximized ? 'Restore' : 'Maximize'}
              className="flex h-7 w-8 items-center justify-center rounded text-txt-secondary hover:bg-hover hover:text-txt-primary transition-colors"
            >
              <div className="h-2.5 w-2.5 rounded-[2px] border border-current" />
            </button>
            <button
              type="button"
              onClick={() => void bridge.window.close()}
              title="Close"
              className="flex h-7 w-8 items-center justify-center rounded text-txt-secondary hover:bg-rose-600 hover:text-white transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
