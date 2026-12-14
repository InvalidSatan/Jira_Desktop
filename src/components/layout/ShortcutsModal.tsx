import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getModifierLabels, isMacPlatform } from '../../utils/platform';

export const ShortcutsModal: React.FC = () => {
  const { shortcutsModalOpen, setShortcutsModalOpen } = useAppStore();

  if (!shortcutsModalOpen) return null;

  const isMac = isMacPlatform();
  const mods = getModifierLabels();

  const shortcuts: Array<{ keys: string[]; label: string }> = [
    { keys: [mods.modKeyToken, 'K'], label: 'Open Global Command Palette' },
    { keys: ['C'], label: 'Create New Issue' },
    ...(isMac
      ? [{ keys: [mods.modKeyToken, ','], label: 'Open Appearance & Desktop Preferences' }]
      : []),
    { keys: ['G', 'M'], label: 'Go to My Work Inbox' },
    { keys: ['G', 'D'], label: 'Go to Analytics Dashboard' },
    { keys: ['G', 'E'], label: 'Go to JQL Issue Explorer' },
    { keys: ['G', 'B'], label: 'Go to Kanban / Scrum Boards' },
    { keys: ['G', 'S'], label: 'Go to Backlog & Sprints' },
    { keys: ['G', 'T'], label: 'Go to Roadmap Timeline' },
    { keys: ['G', 'Q'], label: 'Go to Service Queues' },
    { keys: ['G', 'A'], label: 'Go to Assets CMDB' },
    { keys: mods.nextTabKeys, label: 'Switch to Next Open Tab' },
    { keys: mods.prevTabKeys, label: 'Switch to Previous Open Tab' },
    { keys: [mods.modKeyToken, 'W'], label: 'Close Active Ticket / Asset Tab' },
    { keys: [mods.modKeyToken, mods.shiftKeyToken, 'T'], label: 'Reopen Last Closed Tab' },
    { keys: ['?'], label: 'Show Keyboard Shortcuts' },
    { keys: ['Esc'], label: 'Close Modal / Return to Workspace Tab' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={() => setShortcutsModalOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-accent" />
            <h3 className="text-sm font-semibold text-txt-primary">Keyboard Shortcuts</h3>
          </div>
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(false)}
            className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-1.5 p-4 max-h-[70vh] overflow-y-auto">
          {shortcuts.map((s) => (
            <div
              key={s.label}
              className="flex items-center justify-between rounded-lg bg-surface px-3 py-2 border border-subtle"
            >
              <span className="text-xs text-txt-secondary">{s.label}</span>
              <div className="flex items-center gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded border border-strong bg-canvas px-1.5 py-0.5 font-mono text-[11px] font-medium text-txt-primary"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
