import React from 'react';
import { Keyboard, Moon, RotateCcw, Sliders, Sun } from 'lucide-react';
import type { AccentPalette, DensityMode, ThemeMode } from '../../shared/types';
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
    updatePreferences,
    resetDemoData,
    setShortcutsModalOpen,
  } = useAppStore();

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
