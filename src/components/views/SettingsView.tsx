import React, { useState } from 'react';
import {
  ArrowDownToLine,
  Bell,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Keyboard,
  LayoutDashboard,
  Loader2,
  Lock,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { formatFileSize } from '../../shared/attachmentUtils';
import {
  DEFAULT_CANNED_RESPONSES,
  resolveCannedResponses,
} from '../../shared/cannedResponses';
import { isSelectedScopeMode, normalizeLiveWatch } from '../../shared/liveWatchConfig';
import type {
  AccentPalette,
  CannedResponse,
  DensityMode,
  LiveWatchMinPriority,
  LiveWatchScopeMode,
  ThemeMode,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { formatRelativeTime } from '../../utils/formatters';
import { getWatchableDashboardQueues } from '../../utils/liveWatch';
import { getOsLabels } from '../../utils/platform';
import { ConfirmDialog } from '../common/ConfirmDialog';

const ACCENTS: Array<{ id: AccentPalette; label: string; color: string }> = [
  { id: 'cobalt', label: 'Cobalt Blue', color: '#3B82F6' },
  { id: 'indigo', label: 'Electric Indigo', color: '#6366F1' },
  { id: 'emerald', label: 'Emerald Mint', color: '#10B981' },
  { id: 'amber', label: 'Amber Gold', color: '#F59E0B' },
  { id: 'rose', label: 'Crimson Rose', color: '#F43F5E' },
];

const DENSITIES: Array<{ id: DensityMode; label: string; desc: string }> = [
  { id: 'compact', label: 'Compact', desc: 'Maximum information density for triage' },
  { id: 'comfortable', label: 'Comfortable', desc: 'Balanced desktop workstation spacing' },
  { id: 'spacious', label: 'Spacious', desc: 'Generous breathing room & larger touch targets' },
];

export const SettingsView: React.FC = () => {
  const osLabels = getOsLabels();
  const {
    preferences,
    projects,
    queues,
    serviceDesks,
    importedDashboards,
    workspaceMode,
    appUpdate,
    updatePreferences,
    checkForUpdates,
    downloadAppUpdate,
    installAppUpdate,
    openUpdateReleasePage,
    updateLiveWatch,
    toggleWatchQueue,
    toggleWatchDashboardGadget,
    triggerTestNotification,
    simulateIncomingTicket,
    resetDemoData,
    setShortcutsModalOpen,
    setActiveView,
  } = useAppStore();

  const [queueFilter, setQueueFilter] = useState('');
  const [dashQueueFilter, setDashQueueFilter] = useState('');
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplCategory, setTplCategory] = useState('Support');
  const [tplInternal, setTplInternal] = useState(false);
  const [tplBody, setTplBody] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const liveWatch = normalizeLiveWatch(preferences.liveWatch);
  const cannedTemplates = resolveCannedResponses(preferences);

  const openNewTemplateEditor = () => {
    setEditingTplId('__new__');
    setTplTitle('');
    setTplCategory('Support');
    setTplInternal(false);
    setTplBody('');
  };

  const openEditTemplateEditor = (tpl: CannedResponse) => {
    setEditingTplId(tpl.id);
    setTplTitle(tpl.title);
    setTplCategory(tpl.category ?? 'Support');
    setTplInternal(Boolean(tpl.isInternalDefault));
    setTplBody(tpl.body);
  };

  const saveTemplateEditor = () => {
    const title = tplTitle.trim();
    const body = tplBody.trim();
    if (!title || !body) return;
    const nowIso = new Date().toISOString();
    if (editingTplId === '__new__') {
      const created: CannedResponse = {
        id: `canned-${Date.now().toString(36)}`,
        title,
        category: tplCategory.trim() || 'Support',
        isInternalDefault: tplInternal,
        body,
        updatedAt: nowIso,
      };
      updatePreferences({ cannedResponses: [...cannedTemplates, created] });
    } else if (editingTplId) {
      updatePreferences({
        cannedResponses: cannedTemplates.map((t) =>
          t.id === editingTplId
            ? {
                ...t,
                title,
                category: tplCategory.trim() || 'Support',
                isInternalDefault: tplInternal,
                body,
                updatedAt: nowIso,
              }
            : t
        ),
      });
    }
    setEditingTplId(null);
  };

  const deleteTemplate = (id: string) => {
    updatePreferences({
      cannedResponses: cannedTemplates.filter((t) => t.id !== id),
    });
    if (editingTplId === id) setEditingTplId(null);
  };

  const resetDefaultTemplates = () => {
    updatePreferences({ cannedResponses: DEFAULT_CANNED_RESPONSES });
    setEditingTplId(null);
  };

  const toggleWatchedProject = (projectKey: string) => {
    const exists = liveWatch.watchedProjectKeys.includes(projectKey);
    const next = exists
      ? liveWatch.watchedProjectKeys.filter((k) => k !== projectKey)
      : [...liveWatch.watchedProjectKeys, projectKey];
    updateLiveWatch({
      watchedProjectKeys: next,
      ...(exists
        ? {}
        : {
            scopeMode:
              liveWatch.scopeMode === 'selected-queues-only'
                ? 'selected-queues-only'
                : 'selected-queues',
          }),
    });
  };

  const selectedScopeActive = isSelectedScopeMode(liveWatch.scopeMode);
  const watchableDashboardQueues = getWatchableDashboardQueues(importedDashboards);
  const filteredDashQueues = dashQueueFilter.trim()
    ? watchableDashboardQueues.filter(
        (dq) =>
          dq.name.toLowerCase().includes(dashQueueFilter.trim().toLowerCase()) ||
          dq.dashboardName.toLowerCase().includes(dashQueueFilter.trim().toLowerCase())
      )
    : watchableDashboardQueues;
  const totalSelectedSources =
    liveWatch.watchedDashboardGadgetIds.length +
    liveWatch.watchedQueueIds.length +
    liveWatch.watchedProjectKeys.length;

  const filteredQueues = queueFilter.trim()
    ? queues.filter((q) => q.name.toLowerCase().includes(queueFilter.trim().toLowerCase()))
    : queues;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
            Appearance & Desktop Preferences
          </h1>
          <p className="mt-0.5 text-xs text-txt-secondary">
            Customize themes, accent colors, information density, and workspace behavior
          </p>
        </div>

        {/* Theme */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-3">
          <h2 className="text-sm font-semibold text-txt-primary">Color Theme</h2>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['dark', 'Obsidian Dark', 'Precision dark workstation slate', <Moon key="m" className="h-4 w-4 text-accent" />],
                ['light', 'Porcelain Light', 'Crisp daylight enterprise surface', <Sun key="s" className="h-4 w-4 text-amber-500" />],
              ] as Array<[ThemeMode, string, string, React.ReactNode]>
            ).map(([id, title, desc, icon]) => {
              const active = preferences.theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => updatePreferences({ theme: id })}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                    active
                      ? 'border-accent bg-accent-subtle/40'
                      : 'border-subtle bg-canvas/50 hover:border-strong'
                  }`}
                >
                  <div className="mt-0.5">{icon}</div>
                  <div>
                    <div className="text-xs font-semibold text-txt-primary">{title}</div>
                    <div className="text-[11px] text-txt-muted mt-0.5">{desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Accent Palette */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-3">
          <h2 className="text-sm font-semibold text-txt-primary">Accent Color</h2>
          <div className="flex flex-wrap gap-2.5">
            {ACCENTS.map((acc) => {
              const active = preferences.accent === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => updatePreferences({ accent: acc.id })}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-all ${
                    active
                      ? 'border-accent bg-accent-subtle text-txt-primary'
                      : 'border-subtle bg-canvas/50 text-txt-secondary hover:border-strong'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full shadow-sm"
                    style={{ backgroundColor: acc.color }}
                  />
                  {acc.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Density */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-txt-primary">UI Information Density</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {DENSITIES.map((d) => {
              const active = preferences.density === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => updatePreferences({ density: d.id })}
                  className={`rounded-xl border p-3.5 text-left transition-all ${
                    active
                      ? 'border-accent bg-accent-subtle/40'
                      : 'border-subtle bg-canvas/50 hover:border-strong'
                  }`}
                >
                  <div className="text-xs font-semibold text-txt-primary">{d.label}</div>
                  <div className="mt-1 text-[11px] text-txt-muted">{d.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Shell & Startup */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <Monitor className="h-4 w-4 text-accent mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-txt-primary">
                Desktop Shell & Startup
              </h2>
              <p className="text-[11px] text-txt-muted">
                Control system tray behavior and session state continuity (window bounds &
                maximized state are saved automatically)
              </p>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-subtle pt-3">
            <label className="flex items-center justify-between rounded-xl border border-subtle bg-canvas/50 px-3.5 py-2.5 text-xs cursor-pointer hover:border-strong">
              <div>
                <div className="font-medium text-txt-primary">
                  {osLabels.minimizeToTrayTitle}
                </div>
                <div className="text-[11px] text-txt-muted">
                  {osLabels.minimizeToTrayDesc}
                </div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(preferences.minimizeToTray)}
                onChange={(e) => updatePreferences({ minimizeToTray: e.target.checked })}
                className="h-4 w-4 rounded border-subtle accent-[var(--accent)] shrink-0 ml-3"
              />
            </label>

            <label className="flex items-center justify-between rounded-xl border border-subtle bg-canvas/50 px-3.5 py-2.5 text-xs cursor-pointer hover:border-strong">
              <div>
                <div className="font-medium text-txt-primary">
                  Restore open tabs & last view on launch
                </div>
                <div className="text-[11px] text-txt-muted">
                  Re-open previously pinned issues, assets, and workspace view when launching JIRA
                  Desktop
                </div>
              </div>
              <input
                type="checkbox"
                checked={preferences.restoreTabsOnLaunch !== false}
                onChange={(e) => updatePreferences({ restoreTabsOnLaunch: e.target.checked })}
                className="h-4 w-4 rounded border-subtle accent-[var(--accent)] shrink-0 ml-3"
              />
            </label>
          </div>
        </div>

        {/* Software Updates (GitHub) */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ArrowDownToLine className="h-4 w-4 text-accent mt-0.5 shrink-0" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-txt-primary">Software Updates</h2>
                  {appUpdate.currentVersion && (
                    <span className="rounded-md border border-subtle bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold text-txt-secondary">
                      v{appUpdate.currentVersion}
                    </span>
                  )}
                  <span className="rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium text-txt-muted">
                    {appUpdate.mode === 'auto' ? 'Auto-Install (Windows)' : 'GitHub Releases'}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-txt-muted">
                  {appUpdate.lastCheckedAt
                    ? `Last checked ${formatRelativeTime(appUpdate.lastCheckedAt)}`
                    : 'Check GitHub Releases for new JIRA Desktop versions'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {appUpdate.phase === 'available' ? (
                <button
                  type="button"
                  onClick={() => void downloadAppUpdate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  Download Update
                </button>
              ) : appUpdate.phase === 'downloaded' ? (
                <button
                  type="button"
                  onClick={() => void installAppUpdate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {appUpdate.mode === 'auto' ? 'Restart & Install' : 'Open Installer'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={appUpdate.phase === 'checking' || appUpdate.phase === 'downloading'}
                  onClick={() => void checkForUpdates()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-txt-primary hover:bg-hover disabled:opacity-50"
                >
                  {appUpdate.phase === 'checking' || appUpdate.phase === 'downloading' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                      {appUpdate.phase === 'checking' ? 'Checking GitHub…' : 'Downloading…'}
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 text-accent" />
                      Check for Updates
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => void openUpdateReleasePage()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-txt-secondary hover:border-strong hover:text-txt-primary"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                View Releases on GitHub
              </button>
            </div>
          </div>

          <label className="flex items-center justify-between rounded-xl border border-subtle bg-canvas/50 px-3.5 py-2.5 text-xs cursor-pointer hover:border-strong">
            <div>
              <div className="font-medium text-txt-primary">
                Automatically check for updates on launch
              </div>
              <div className="text-[11px] text-txt-muted">
                Silently check GitHub Releases shortly after startup and notify when a newer
                version is available
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.checkUpdatesOnLaunch !== false}
              onChange={(e) => updatePreferences({ checkUpdatesOnLaunch: e.target.checked })}
              className="h-4 w-4 rounded border-subtle accent-[var(--accent)] shrink-0 ml-3"
            />
          </label>

          {appUpdate.phase === 'up-to-date' && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                You&apos;re up to date (v{appUpdate.currentVersion}). Running the latest GitHub
                release.
              </span>
            </div>
          )}

          {appUpdate.phase === 'error' && appUpdate.error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
              {appUpdate.error}
            </div>
          )}

          {appUpdate.phase === 'available' && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  New version available: v{appUpdate.latestVersion}
                  {appUpdate.releaseName && appUpdate.releaseName !== `v${appUpdate.latestVersion}`
                    ? ` — ${appUpdate.releaseName}`
                    : ''}
                </div>
                {appUpdate.publishedAt && (
                  <span className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                    Released {formatRelativeTime(appUpdate.publishedAt)}
                  </span>
                )}
              </div>
              {appUpdate.assetName && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-mono">
                  Installer: {appUpdate.assetName}
                  {appUpdate.assetSize ? ` (${formatFileSize(appUpdate.assetSize)})` : ''}
                </div>
              )}
              {!appUpdate.assetUrl && appUpdate.mode === 'github-release' && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  No direct installer matched this OS/architecture — clicking Download Update will
                  open the GitHub Release page.
                </div>
              )}
            </div>
          )}

          {appUpdate.phase === 'downloading' && (
            <div className="rounded-xl border border-subtle bg-canvas/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-txt-primary">
                  Downloading {appUpdate.assetName || `v${appUpdate.latestVersion ?? ''}`}…
                </span>
                <span className="font-mono text-txt-secondary tabular-nums">
                  {appUpdate.downloadPercent !== undefined
                    ? `${Math.round(appUpdate.downloadPercent)}%`
                    : ''}
                  {appUpdate.bytesTransferred !== undefined
                    ? ` (${formatFileSize(appUpdate.bytesTransferred)}${
                        appUpdate.totalBytes ? ` / ${formatFileSize(appUpdate.totalBytes)}` : ''
                      })`
                    : ''}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(4, appUpdate.downloadPercent ?? 15))}%` }}
                />
              </div>
            </div>
          )}

          {appUpdate.phase === 'downloaded' && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-1.5">
              <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                Update v{appUpdate.latestVersion} is downloaded and ready to install.
              </div>
              {appUpdate.downloadedFilePath && (
                <div className="truncate font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                  Saved to: {appUpdate.downloadedFilePath}
                </div>
              )}
            </div>
          )}

          {appUpdate.releaseNotes && (
            <details className="rounded-xl border border-subtle bg-canvas/50 px-3.5 py-2.5 text-xs">
              <summary className="cursor-pointer select-none font-medium text-txt-primary hover:text-accent">
                Release Notes {appUpdate.latestVersion ? `(v${appUpdate.latestVersion})` : ''}
              </summary>
              <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-txt-secondary">
                {appUpdate.releaseNotes}
              </pre>
            </details>
          )}
        </div>

        {/* Live Watch & Desktop Notifications */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Bell className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-txt-primary">
                  Live Watch & Desktop Notifications
                </h2>
                <p className="text-[11px] text-txt-muted">
                  Poll lightweight Jira Cloud deltas in the background and show clickable toast cards + {osLabels.notificationsName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 rounded-lg border border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-txt-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={liveWatch.enabled}
                  onChange={(e) => updateLiveWatch({ enabled: e.target.checked })}
                  className="rounded border-subtle accent-[var(--accent)]"
                />
                Enable Live Watch
              </label>

              <select
                value={liveWatch.intervalSeconds}
                onChange={(e) =>
                  updateLiveWatch({ intervalSeconds: Number(e.target.value) })
                }
                aria-label="Live Watch poll interval"
                className="rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-xs text-txt-primary"
              >
                <option value={15}>Every 15 seconds</option>
                <option value={30}>Every 30 seconds</option>
                <option value={60}>Every 1 minute</option>
                <option value={120}>Every 2 minutes</option>
              </select>
            </div>
          </div>

          {/* Notification Scope */}
          <div className="border-t border-subtle pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                Notification Scope
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] text-txt-muted">Minimum Priority:</label>
                <select
                  value={liveWatch.minPriority}
                  onChange={(e) =>
                    updateLiveWatch({ minPriority: e.target.value as LiveWatchMinPriority })
                  }
                  aria-label="Minimum alert priority"
                  className="rounded-lg border border-subtle bg-canvas px-2.5 py-1 text-xs text-txt-primary"
                >
                  <option value="Any">Any priority</option>
                  <option value="Medium">Medium & above</option>
                  <option value="High">High & Highest</option>
                  <option value="Highest">Highest only</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  [
                    'my-work-only',
                    'My Work Only',
                    'Assigned tickets, @mentions & comments on your tickets (no queue alerts)',
                  ],
                  [
                    'selected-queues-only',
                    'Selected Queues Only',
                    'Strictly ONLY alerts from the specific dashboard & service queues checked below — nothing else',
                  ],
                  [
                    'selected-queues',
                    'Selected Queues + My Work',
                    'Checked dashboard queues, JSM queues & projects plus your My Work alerts',
                  ],
                  [
                    'all-projects',
                    'All Projects & Queues',
                    'Alert for new tickets across every project & queue + My Work',
                  ],
                ] as Array<[LiveWatchScopeMode, string, string]>
              ).map(([mode, title, desc]) => {
                const active = liveWatch.scopeMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateLiveWatch({ scopeMode: mode })}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      active
                        ? 'border-accent bg-accent-subtle/40'
                        : 'border-subtle bg-canvas/50 hover:border-strong'
                    }`}
                  >
                    <div className="text-xs font-semibold text-txt-primary">{title}</div>
                    <div className="mt-1 text-[11px] text-txt-muted leading-snug">{desc}</div>
                  </button>
                );
              })}
            </div>

            {selectedScopeActive && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                  liveWatch.scopeMode === 'selected-queues-only' && totalSelectedSources === 0
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                    : 'border-subtle bg-canvas/60 text-txt-secondary'
                }`}
              >
                <span>
                  {liveWatch.scopeMode === 'selected-queues-only' && totalSelectedSources === 0 ? (
                    'No queues or projects selected — no live alerts will fire until you pick one below.'
                  ) : (
                    <>
                      Active filter:{' '}
                      <strong className="font-semibold text-txt-primary">
                        {liveWatch.watchedDashboardGadgetIds.length} dashboard queue
                        {liveWatch.watchedDashboardGadgetIds.length === 1 ? '' : 's'}
                      </strong>
                      ,{' '}
                      <strong className="font-semibold text-txt-primary">
                        {liveWatch.watchedQueueIds.length} service queue
                        {liveWatch.watchedQueueIds.length === 1 ? '' : 's'}
                      </strong>
                      ,{' '}
                      <strong className="font-semibold text-txt-primary">
                        {liveWatch.watchedProjectKeys.length} project
                        {liveWatch.watchedProjectKeys.length === 1 ? '' : 's'}
                      </strong>{' '}
                      (
                      {liveWatch.scopeMode === 'selected-queues-only'
                        ? 'strict — nothing else'
                        : '+ My Work'}
                      )
                    </>
                  )}
                </span>
                {totalSelectedSources > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      updateLiveWatch({
                        watchedDashboardGadgetIds: [],
                        watchedQueueIds: [],
                        watchedProjectKeys: [],
                      })
                    }
                    className="text-[11px] font-medium text-txt-secondary hover:text-txt-primary hover:underline"
                  >
                    Clear all
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-subtle pt-4">
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                Alert Delivery
              </div>
              <label className="flex items-center gap-2 text-xs text-txt-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={liveWatch.inAppToasts}
                  onChange={(e) => updateLiveWatch({ inAppToasts: e.target.checked })}
                  className="rounded border-subtle accent-[var(--accent)]"
                />
                In-app clickable notification cards
              </label>
              <label className="flex items-center gap-2 text-xs text-txt-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={liveWatch.desktopNotifications}
                  onChange={(e) =>
                    updateLiveWatch({ desktopNotifications: e.target.checked })
                  }
                  className="rounded border-subtle accent-[var(--accent)]"
                />
                {osLabels.notificationsToggle}
              </label>
              <label className="flex items-center gap-2 text-xs text-amber-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={liveWatch.muted}
                  onChange={(e) => updateLiveWatch({ muted: e.target.checked })}
                  className="rounded border-subtle accent-amber-500"
                />
                Do Not Disturb (Mute alerts)
              </label>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                Event Triggers
              </div>
              <label className="flex items-center gap-2 text-xs text-txt-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={liveWatch.notifyNewTickets}
                  onChange={(e) =>
                    updateLiveWatch({ notifyNewTickets: e.target.checked })
                  }
                  className="rounded border-subtle accent-[var(--accent)]"
                />
                New tickets (within selected scope)
              </label>
              <label className="flex items-center gap-2 text-xs text-txt-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={liveWatch.notifyAssignedToMe}
                  onChange={(e) =>
                    updateLiveWatch({ notifyAssignedToMe: e.target.checked })
                  }
                  className="rounded border-subtle accent-[var(--accent)]"
                />
                <span>
                  Tickets newly assigned to me
                  {liveWatch.scopeMode === 'selected-queues-only' && (
                    <span className="ml-1 text-[10px] text-txt-muted">(selected queues only)</span>
                  )}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-txt-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={liveWatch.notifyCommentsAndMentions}
                  onChange={(e) =>
                    updateLiveWatch({ notifyCommentsAndMentions: e.target.checked })
                  }
                  className="rounded border-subtle accent-[var(--accent)]"
                />
                <span>
                  New comments & @mentions on my tickets
                  {liveWatch.scopeMode === 'selected-queues-only' && (
                    <span className="ml-1 text-[10px] text-txt-muted">(selected queues only)</span>
                  )}
                </span>
              </label>
            </div>
          </div>

          {/* Watched Imported Dashboard Queues */}
          <div className="border-t border-subtle pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                  Watched Imported Dashboard Queues ({liveWatch.watchedDashboardGadgetIds.length}{' '}
                  selected)
                </div>
                <div className="text-[11px] text-txt-muted">
                  Pick specific JQL-backed queues/gadgets from your imported dashboards (switches to
                  Selected Queues Only if not already in a selected-queues scope)
                </div>
              </div>
              <div className="flex items-center gap-2">
                {watchableDashboardQueues.length > 8 && (
                  <div className="relative">
                    <Search className="absolute left-2 top-1.5 h-3 w-3 text-txt-muted" />
                    <input
                      value={dashQueueFilter}
                      onChange={(e) => setDashQueueFilter(e.target.value)}
                      placeholder="Filter dashboard queues..."
                      className="w-40 rounded-lg border border-subtle bg-canvas pl-6 pr-2 py-1 text-[11px] text-txt-primary focus:border-accent focus:outline-none"
                    />
                  </div>
                )}
                {liveWatch.watchedDashboardGadgetIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateLiveWatch({ watchedDashboardGadgetIds: [] })}
                    className="text-[11px] text-txt-secondary hover:text-txt-primary hover:underline"
                  >
                    Clear dashboard queues
                  </button>
                )}
              </div>
            </div>

            {watchableDashboardQueues.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-subtle bg-canvas/40 px-3.5 py-2.5 text-xs text-txt-muted">
                <span>
                  No imported dashboards with JQL queues yet. Import a Jira dashboard to watch
                  specific gadgets here.
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView('dashboard')}
                  className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-[11px] font-medium text-accent hover:border-accent/50"
                >
                  <LayoutDashboard className="h-3 w-3" />
                  Import Dashboard →
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {importedDashboards.map((dash) => {
                  const dashQs = filteredDashQueues.filter((dq) => dq.dashboardId === dash.id);
                  if (dashQs.length === 0) return null;
                  return (
                    <div key={dash.id} className="space-y-1.5">
                      <div className="text-[10px] font-semibold text-txt-muted">
                        {dash.name}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {dashQs.map((dq) => {
                          const watched =
                            selectedScopeActive &&
                            liveWatch.watchedDashboardGadgetIds.includes(dq.watchId);
                          return (
                            <button
                              key={dq.watchId}
                              type="button"
                              onClick={() =>
                                toggleWatchDashboardGadget(dq.dashboardId, dq.gadgetId)
                              }
                              title={dq.filterName ? `${dq.filterName} — ${dq.jql}` : dq.jql}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                                watched
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                              }`}
                            >
                              <Bell
                                className={`h-3 w-3 ${
                                  watched
                                    ? 'fill-current text-emerald-600 dark:text-emerald-400'
                                    : 'text-txt-muted'
                                }`}
                              />
                              <span>{dq.name}</span>
                              <span className="rounded bg-elevated px-1 py-0.5 font-mono text-[10px] text-txt-muted">
                                {dq.issueCount}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Watched Service Queues */}
          {queues.length > 0 && (
            <div className="border-t border-subtle pt-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                    Watched Service Queues ({liveWatch.watchedQueueIds.length} selected)
                  </div>
                  <div className="text-[11px] text-txt-muted">
                    Pick specific JSM queues to monitor (clicking a queue switches to Selected
                    Queues Only if not already in a selected-queues scope)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {queues.length > 8 && (
                    <div className="relative">
                      <Search className="absolute left-2 top-1.5 h-3 w-3 text-txt-muted" />
                      <input
                        value={queueFilter}
                        onChange={(e) => setQueueFilter(e.target.value)}
                        placeholder="Filter queues..."
                        className="w-36 rounded-lg border border-subtle bg-canvas pl-6 pr-2 py-1 text-[11px] text-txt-primary focus:border-accent focus:outline-none"
                      />
                    </div>
                  )}
                  {liveWatch.watchedQueueIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => updateLiveWatch({ watchedQueueIds: [] })}
                      className="text-[11px] text-txt-secondary hover:text-txt-primary hover:underline"
                    >
                      Clear queues
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                {(serviceDesks.length > 0
                  ? serviceDesks
                  : [{ id: '', projectKey: 'JSM', projectName: 'Service Queues' }]
                ).map((desk) => {
                  const deskQs = filteredQueues.filter(
                    (q) => !desk.id || q.serviceDeskId === desk.id
                  );
                  if (deskQs.length === 0) return null;
                  return (
                    <div key={desk.id || 'all'} className="space-y-1.5">
                      {serviceDesks.length > 1 && (
                        <div className="text-[10px] font-semibold text-txt-muted">
                          {desk.projectKey} — {desk.projectName}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        {deskQs.map((q) => {
                          const watched =
                            selectedScopeActive && liveWatch.watchedQueueIds.includes(q.id);
                          return (
                            <button
                              key={q.id}
                              type="button"
                              onClick={() => toggleWatchQueue(q.id)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                                watched
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                              }`}
                            >
                              <Bell
                                className={`h-3 w-3 ${
                                  watched
                                    ? 'fill-current text-emerald-600 dark:text-emerald-400'
                                    : 'text-txt-muted'
                                }`}
                              />
                              <span>{q.name}</span>
                              <span className="rounded bg-elevated px-1 py-0.5 font-mono text-[10px] text-txt-muted">
                                {q.issueCount}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Watched Whole Projects */}
          <div className="border-t border-subtle pt-4 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
              Watched Whole Projects (for Selected Queues scopes)
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => updateLiveWatch({ watchedProjectKeys: [] })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  liveWatch.watchedProjectKeys.length === 0
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                }`}
              >
                None (Queues Only)
              </button>
              {projects.map((proj) => {
                const selected =
                  selectedScopeActive && liveWatch.watchedProjectKeys.includes(proj.key);
                return (
                  <button
                    key={proj.key}
                    type="button"
                    onClick={() => toggleWatchedProject(proj.key)}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                      selected
                        ? 'border-accent bg-accent-subtle text-accent'
                        : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                    }`}
                  >
                    {proj.key}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-subtle pt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={triggerTestNotification}
              className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-2 text-xs font-medium text-txt-primary hover:bg-hover"
            >
              <Bell className="h-3.5 w-3.5 text-accent" />
              Send Test Alert
            </button>
            {workspaceMode === 'demo' && (
              <button
                type="button"
                onClick={() => {
                  simulateIncomingTicket();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Simulate Incoming Ticket
              </button>
            )}
          </div>
        </div>

        {/* Sync Interval & Demo Tools */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-txt-primary">
                Background Live Sync Interval
              </div>
              <div className="text-[11px] text-txt-muted">
                Automatically refresh connected Jira Cloud workspace
              </div>
            </div>
            <select
              value={preferences.autoRefreshMinutes}
              onChange={(e) =>
                updatePreferences({ autoRefreshMinutes: Number(e.target.value) })
              }
              className="rounded-lg border border-subtle bg-canvas px-3 py-1.5 text-xs text-txt-primary"
            >
              <option value={0}>Manual only</option>
              <option value={2}>Every 2 minutes</option>
              <option value={5}>Every 5 minutes</option>
              <option value={15}>Every 15 minutes</option>
            </select>
          </div>

          <div className="border-t border-subtle pt-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-txt-primary">
                Workspace Utilities & Shortcuts
              </div>
              <div className="text-[11px] text-txt-muted">
                Restore sample NovaCorp Enterprise demo state or inspect keyboard bindings
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShortcutsModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-2 text-xs font-medium text-txt-primary hover:bg-hover"
              >
                <Keyboard className="h-3.5 w-3.5 text-accent" />
                View Shortcuts
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Demo Data
              </button>
            </div>
          </div>
        </div>

        {/* Canned Responses & Comment Templates */}
        <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-accent" />
              <div>
                <h2 className="text-sm font-semibold text-txt-primary">
                  Canned Responses &amp; Comment Templates
                </h2>
                <p className="text-[11px] text-txt-muted">
                  Reusable reply snippets available under Templates in ticket comments
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetDefaultTemplates}
                className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-txt-secondary hover:bg-hover hover:text-txt-primary"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Defaults
              </button>
              <button
                type="button"
                onClick={openNewTemplateEditor}
                className="inline-flex items-center gap-1 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Template
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-subtle bg-canvas/60 px-3 py-2 text-[11px] text-txt-muted">
            Supported placeholders:{' '}
            <code className="font-mono text-txt-secondary">{'{{issueKey}}'}</code>,{' '}
            <code className="font-mono text-txt-secondary">{'{{summary}}'}</code>,{' '}
            <code className="font-mono text-txt-secondary">{'{{reporterName}}'}</code>,{' '}
            <code className="font-mono text-txt-secondary">{'{{assigneeName}}'}</code>,{' '}
            <code className="font-mono text-txt-secondary">{'{{currentUserName}}'}</code>
          </div>

          {editingTplId && (
            <div className="rounded-xl border border-accent/40 bg-canvas p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-txt-primary">
                  {editingTplId === '__new__' ? 'New Comment Template' : 'Edit Comment Template'}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingTplId(null)}
                  className="rounded p-1 text-txt-muted hover:text-txt-primary"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  placeholder="Template title (e.g. Request Logs)"
                  className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
                <input
                  value={tplCategory}
                  onChange={(e) => setTplCategory(e.target.value)}
                  placeholder="Category (e.g. Support, Internal)"
                  className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-xs text-txt-secondary">
                <input
                  type="checkbox"
                  checked={tplInternal}
                  onChange={(e) => setTplInternal(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-amber-400"
                />
                <span>Default to Internal Note when inserted into an empty comment draft</span>
              </label>
              <textarea
                rows={5}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                placeholder="Write reusable Markdown comment body..."
                className="w-full rounded-lg border border-subtle bg-surface p-3 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTplId(null)}
                  className="rounded-lg border border-subtle px-3 py-1.5 text-xs text-txt-secondary hover:bg-hover"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!tplTitle.trim() || !tplBody.trim()}
                  onClick={saveTemplateEditor}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
                >
                  <Check className="h-3.5 w-3.5" />
                  Save Template
                </button>
              </div>
            </div>
          )}

          {cannedTemplates.length === 0 ? (
            <p className="text-xs italic text-txt-muted py-2">
              No canned responses configured. Click &ldquo;Add Template&rdquo; or &ldquo;Reset
              Defaults&rdquo;.
            </p>
          ) : (
            <div className="space-y-2">
              {cannedTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-subtle bg-canvas/50 p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-txt-primary">{tpl.title}</span>
                      {tpl.category && (
                        <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-txt-muted">
                          {tpl.category}
                        </span>
                      )}
                      {tpl.isInternalDefault && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                          <Lock className="h-2.5 w-2.5" />
                          Internal Default
                        </span>
                      )}
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-[11px] text-txt-secondary line-clamp-3">
                      {tpl.body}
                    </pre>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditTemplateEditor(tpl)}
                      title="Edit template"
                      className="rounded-lg p-1.5 text-txt-muted hover:bg-hover hover:text-txt-primary"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteTemplate(tpl.id)}
                      title="Delete template"
                      className="rounded-lg p-1.5 text-txt-muted hover:bg-hover hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmResetOpen}
        tone="warning"
        title="Reset Demo Workspace Data?"
        description="This will erase any demo edits, comments, worklogs, and assets created in local demo storage and restore the default sample dataset."
        confirmLabel="Reset Demo Data"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          setConfirmResetOpen(false);
          resetDemoData();
        }}
      />
    </div>
  );
};
