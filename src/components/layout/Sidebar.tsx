import React from 'react';
import {
  BarChart3,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Database,
  Headphones,
  Inbox,
  Kanban,
  Keyboard,
  ListTodo,
  Plug,
  SearchCode,
  Settings,
} from 'lucide-react';
import type { NavView } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { DemoModeChip, UserAvatar } from '../common/Badges';

interface NavItem {
  id: NavView;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  badge?: number;
  badgeTone?: 'default' | 'alert';
}

export const Sidebar: React.FC = () => {
  const {
    activeView,
    setActiveView,
    issues,
    assetObjects,
    currentUser,
    preferences,
    updatePreferences,
    workspaceMode,
    setShortcutsModalOpen,
  } = useAppStore();

  const collapsed = preferences.sidebarCollapsed;

  const myOpenCount = issues.filter(
    (i) => i.assignee?.accountId === currentUser.accountId && i.status.category !== 'done'
  ).length;

  const jsmUrgentCount = issues.filter(
    (i) =>
      i.projectKey === 'ITSD' &&
      i.status.category !== 'done' &&
      (i.approvals?.some((a) => a.finalDecision === 'pending') ||
        i.slas?.some((s) => s.ongoingCycle?.breached))
  ).length;

  const degradedAssetCount = assetObjects.filter((a) => a.status === 'Degraded').length;

  const groups: Array<{ title: string; items: NavItem[] }> = [
    {
      title: 'Command Center',
      items: [
        {
          id: 'my-work',
          label: 'My Work',
          icon: <Inbox className="h-4 w-4" />,
          shortcut: 'G M',
          badge: myOpenCount,
        },
        {
          id: 'dashboard',
          label: 'Analytics',
          icon: <BarChart3 className="h-4 w-4" />,
          shortcut: 'G D',
        },
        {
          id: 'explorer',
          label: 'JQL Explorer',
          icon: <SearchCode className="h-4 w-4" />,
          shortcut: 'G E',
        },
      ],
    },
    {
      title: 'Jira Software',
      items: [
        {
          id: 'boards',
          label: 'Boards',
          icon: <Kanban className="h-4 w-4" />,
          shortcut: 'G B',
        },
        {
          id: 'backlog',
          label: 'Backlog & Sprints',
          icon: <ListTodo className="h-4 w-4" />,
          shortcut: 'G S',
        },
        {
          id: 'timeline',
          label: 'Roadmap Timeline',
          icon: <CalendarRange className="h-4 w-4" />,
          shortcut: 'G T',
        },
      ],
    },
    {
      title: 'Service & Assets',
      items: [
        {
          id: 'queues',
          label: 'Service Queues',
          icon: <Headphones className="h-4 w-4" />,
          shortcut: 'G Q',
          badge: jsmUrgentCount > 0 ? jsmUrgentCount : undefined,
          badgeTone: 'alert',
        },
        {
          id: 'assets',
          label: 'Assets CMDB',
          icon: <Database className="h-4 w-4" />,
          shortcut: 'G A',
          badge: degradedAssetCount > 0 ? degradedAssetCount : assetObjects.length,
          badgeTone: degradedAssetCount > 0 ? 'alert' : 'default',
        },
      ],
    },
    {
      title: 'Workspace',
      items: [
        {
          id: 'connections',
          label: 'Connections',
          icon: <Plug className="h-4 w-4" />,
        },
        {
          id: 'settings',
          label: 'Appearance',
          icon: <Settings className="h-4 w-4" />,
        },
      ],
    },
  ];

  return (
    <aside
      className={`flex shrink-0 flex-col border-r border-subtle bg-sidebar transition-all duration-200 ${
        collapsed ? 'w-[60px]' : 'w-[228px]'
      }`}
    >
      <div className="flex-1 overflow-y-auto py-3 px-2 space-y-5">
        {groups.map((group) => (
          <div key={group.title}>
            {!collapsed && (
              <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveView(item.id)}
                    title={collapsed ? item.label : undefined}
                    className={`group relative flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      isActive
                        ? 'bg-accent-subtle text-txt-primary'
                        : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent" />
                    )}
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className={isActive ? 'text-accent' : 'text-txt-muted group-hover:text-txt-primary'}>
                        {item.icon}
                      </span>
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!collapsed && (
                      <span className="flex items-center gap-1.5 shrink-0">
                        {item.badge !== undefined && (
                          <span
                            className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono font-semibold tabular-nums ${
                              item.badgeTone === 'alert'
                                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                                : 'bg-elevated text-txt-secondary border border-subtle'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="border-t border-subtle p-2 space-y-2">
        {!collapsed && (
          <div className="flex items-center justify-between rounded-lg bg-surface px-2.5 py-2 border border-subtle">
            <div className="flex items-center gap-2 min-w-0">
              <UserAvatar user={currentUser} size="sm" />
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-txt-primary">
                  {currentUser.displayName}
                </div>
                <div className="mt-0.5">
                  <DemoModeChip mode={workspaceMode} />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-1">
          {!collapsed && (
            <button
              type="button"
              onClick={() => setShortcutsModalOpen(true)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-subtle bg-surface px-2 py-1.5 text-[11px] text-txt-secondary hover:bg-hover hover:text-txt-primary transition-colors"
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Shortcuts</span>
              <kbd className="rounded bg-canvas px-1 font-mono text-[10px] text-txt-muted">?</kbd>
            </button>
          )}
          <button
            type="button"
            onClick={() => updatePreferences({ sidebarCollapsed: !collapsed })}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex items-center justify-center rounded-lg border border-subtle bg-surface p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary transition-colors"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </aside>
  );
};
