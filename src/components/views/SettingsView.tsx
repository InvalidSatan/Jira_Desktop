import React, { useState } from 'react';
import { Bell, Keyboard, Moon, RotateCcw, Search, Sliders, Sparkles, Sun } from 'lucide-react';
import { normalizeLiveWatch } from '../../shared/liveWatchConfig';
import type {
  AccentPalette,
  DensityMode,
  LiveWatchMinPriority,
  LiveWatchScopeMode,
  ThemeMode,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';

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
  const {
    preferences,
    projects,
    queues,
    serviceDesks,
    workspaceMode,
    updatePreferences,
    updateLiveWatch,
    toggleWatchQueue,
    triggerTestNotification,
    simulateIncomingTicket,
    resetDemoData,
    setShortcutsModalOpen,
  } = useAppStore();

  const [queueFilter, setQueueFilter] = useState('');
  const liveWatch = normalizeLiveWatch(preferences.liveWatch);

  const toggleWatchedProject = (projectKey: string) => {
    const exists = liveWatch.watchedProjectKeys.includes(projectKey);
    const next = exists
      ? liveWatch.watchedProjectKeys.filter((k) => k !== projectKey)
      : [...liveWatch.watchedProjectKeys, projectKey];
    updateLiveWatch({
      watchedProjectKeys: next,
      ...(exists ? {} : { scopeMode: 'selected-queues' }),
    });
  };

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
                  Poll lightweight Jira Cloud deltas in the background and show clickable toast cards + native Windows alerts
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  [
                    'my-work-only',
                    'My Work Only',
                    'Assigned tickets, @mentions & comments on your tickets (quietest)',
                  ],
                  [
                    'selected-queues',
                    'Selected Queues & Projects',
                    'Only the specific queues & projects checked below + My Work',
                  ],
                  [
                    'all-projects',
                    'All Projects & Queues',
                    'Alert for new tickets across every project & queue',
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
                Native Windows desktop notifications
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
                Tickets newly assigned to me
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
                New comments & @mentions on my tickets
              </label>
            </div>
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
                    Pick specific JSM queues to monitor (clicking a queue switches scope to Selected Queues & Projects)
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
                            liveWatch.scopeMode === 'selected-queues' &&
                            liveWatch.watchedQueueIds.includes(q.id);
                          return (
                            <button
                              key={q.id}
                              type="button"
                              onClick={() => toggleWatchQueue(q.id)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                                watched
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                  : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                              }`}
                            >
                              <Bell
                                className={`h-3 w-3 ${
                                  watched ? 'fill-current text-emerald-400' : 'text-txt-muted'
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
              Watched Whole Projects (for Selected Queues & Projects scope)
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
                  liveWatch.scopeMode === 'selected-queues' &&
                  liveWatch.watchedProjectKeys.includes(proj.key);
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
                onClick={resetDemoData}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Demo Data
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
