import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Database,
  Download,
  ExternalLink,
  Layers,
  LayoutDashboard,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import {
  isSelectedScopeMode,
  normalizeLiveWatch,
  parseDashboardGadgetWatchId,
} from '../../shared/liveWatchConfig';
import { useAppStore } from '../../store/useAppStore';
import { classifyAssetStatusTone } from '../../utils/assetUtils';
import {
  buildSlaAnalytics,
  buildSprintBurndownSeries,
  buildThroughputSeries,
  buildWorkloadSeries,
} from '../../utils/dashboardAnalytics';
import { formatRelativeTime, formatSlaRemaining } from '../../utils/formatters';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { DashboardGadgetCard } from './dashboards/DashboardGadgetCard';
import { ImportDashboardModal } from './dashboards/ImportDashboardModal';

const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface)',
  borderColor: 'var(--border-strong)',
  color: 'var(--text-primary)',
  borderRadius: 10,
  fontSize: 12,
};

export const DashboardView: React.FC = () => {
  const {
    issues,
    sprints,
    assetObjects,
    users,
    importedDashboards,
    activeDashboardId,
    preferences,
    setActiveDashboardId,
    refreshImportedDashboard,
    removeImportedDashboard,
    updateLiveWatch,
    setActiveView,
    openIssue,
  } = useAppStore();

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [selectedSprintId, setSelectedSprintId] = useState<string>('');
  const [pendingDeleteDashboard, setPendingDeleteDashboard] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const selectedImported = importedDashboards.find((d) => d.id === activeDashboardId) ?? null;
  const liveWatch = normalizeLiveWatch(preferences.liveWatch);

  const watchedDashCountById = useMemo(() => {
    const map = new Map<string, number>();
    if (!isSelectedScopeMode(liveWatch.scopeMode)) return map;
    for (const watchId of liveWatch.watchedDashboardGadgetIds) {
      const parsed = parseDashboardGadgetWatchId(watchId);
      if (!parsed) continue;
      map.set(parsed.dashboardId, (map.get(parsed.dashboardId) ?? 0) + 1);
    }
    return map;
  }, [liveWatch.scopeMode, liveWatch.watchedDashboardGadgetIds]);

  const selectedDashWatchedCount = selectedImported
    ? watchedDashCountById.get(selectedImported.id) ?? 0
    : 0;

  const openIssues = useMemo(
    () => issues.filter((i) => i.status.category !== 'done'),
    [issues]
  );
  const criticalIncidents = useMemo(
    () =>
      openIssues.filter(
        (i) => i.priority === 'Highest' || i.issueType === 'Incident'
      ),
    [openIssues]
  );

  const defaultSprint = useMemo(
    () =>
      sprints.find((s) => s.state === 'active') ??
      sprints.find((s) => s.state === 'closed') ??
      sprints[0],
    [sprints]
  );

  const selectedSprint = useMemo(
    () => sprints.find((s) => s.id === selectedSprintId) ?? defaultSprint,
    [sprints, selectedSprintId, defaultSprint]
  );

  const burndownResult = useMemo(
    () => buildSprintBurndownSeries(selectedSprint, issues),
    [selectedSprint, issues]
  );

  const throughputData = useMemo(
    () => buildThroughputSeries(issues, 14),
    [issues]
  );

  const slaAnalytics = useMemo(() => buildSlaAnalytics(issues), [issues]);

  const operationalAssets = assetObjects.filter(
    (a) => classifyAssetStatusTone(a.status, a.statusCategory) === 'operational'
  ).length;
  const assetHealthPct =
    assetObjects.length > 0 ? Math.round((operationalAssets / assetObjects.length) * 100) : 100;

  const statusDistData = useMemo(() => {
    const todo = issues.filter((i) => i.status.category === 'todo').length;
    const prog = issues.filter((i) => i.status.category === 'indeterminate').length;
    const done = issues.filter((i) => i.status.category === 'done').length;
    return [
      { name: 'To Do / Queued', value: todo, color: '#64748B' },
      { name: 'In Progress', value: prog, color: '#3B82F6' },
      { name: 'Completed', value: done, color: '#10B981' },
    ];
  }, [issues]);

  const workloadData = useMemo(
    () => buildWorkloadSeries(issues, users),
    [issues, users]
  );

  const totalThroughputCreated = throughputData.reduce((sum, pt) => sum + pt.created, 0);
  const totalThroughputResolved = throughputData.reduce((sum, pt) => sum + pt.resolved, 0);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Dashboard Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-sidebar/70 px-6 py-2.5 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveDashboardId('overview')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              !selectedImported
                ? 'bg-accent-subtle text-accent font-semibold'
                : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
            }`}
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            Executive Overview
          </button>

          {importedDashboards.map((dash) => {
            const active = selectedImported?.id === dash.id;
            const watchedCount = watchedDashCountById.get(dash.id) ?? 0;
            return (
              <button
                key={dash.id}
                type="button"
                onClick={() => setActiveDashboardId(dash.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-accent-subtle text-accent font-semibold'
                    : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                }`}
              >
                {watchedCount > 0 && (
                  <Bell
                    aria-label={`${watchedCount} watched queue${watchedCount === 1 ? '' : 's'}`}
                    className="h-3 w-3 fill-current text-emerald-500 dark:text-emerald-400 shrink-0"
                  />
                )}
                <span>{dash.name}</span>
                <span className="rounded-full bg-canvas px-1.5 py-0.2 font-mono text-[10px] text-txt-muted">
                  {dash.gadgets.length}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setImportModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Import Jira Dashboard
        </button>
      </div>

      {selectedImported ? (
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
                {selectedImported.name}
              </h1>
              <p className="mt-0.5 text-xs text-txt-secondary">
                {selectedImported.description || 'Imported Jira Dashboard'} ·{' '}
                {selectedImported.ownerName ? `Owner: ${selectedImported.ownerName} · ` : ''}
                Synced {formatRelativeTime(selectedImported.importedAt)}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={refreshingId === selectedImported.id}
                onClick={async () => {
                  setRefreshingId(selectedImported.id);
                  await refreshImportedDashboard(selectedImported.id);
                  setRefreshingId(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-primary hover:bg-hover disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    refreshingId === selectedImported.id ? 'animate-spin text-accent' : ''
                  }`}
                />
                Refresh Gadgets
              </button>
              {selectedImported.viewUrl && (
                <button
                  type="button"
                  onClick={() => void dataService.openExternal(selectedImported.viewUrl!)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-secondary hover:text-txt-primary"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in Jira Web
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setPendingDeleteDashboard({
                    id: selectedImported.id,
                    name: selectedImported.name,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            </div>
          </div>

          {(selectedDashWatchedCount > 0 ||
            (isSelectedScopeMode(liveWatch.scopeMode) &&
              liveWatch.watchedDashboardGadgetIds.length > 0)) && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
                <Bell className="h-3.5 w-3.5 fill-current text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  Notifications:{' '}
                  <strong className="font-semibold">
                    {selectedDashWatchedCount} queue{selectedDashWatchedCount === 1 ? '' : 's'}
                  </strong>{' '}
                  watched on this dashboard
                  {liveWatch.watchedDashboardGadgetIds.length > selectedDashWatchedCount
                    ? ` (${liveWatch.watchedDashboardGadgetIds.length} total dashboard queues)`
                    : ''}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-subtle bg-canvas p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => updateLiveWatch({ scopeMode: 'selected-queues-only' })}
                    className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                      liveWatch.scopeMode === 'selected-queues-only'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'text-txt-secondary hover:text-txt-primary'
                    }`}
                  >
                    Only Selected
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLiveWatch({ scopeMode: 'selected-queues' })}
                    className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                      liveWatch.scopeMode === 'selected-queues'
                        ? 'bg-accent-subtle text-accent'
                        : 'text-txt-secondary hover:text-txt-primary'
                    }`}
                  >
                    + My Work
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveView('settings')}
                  className="text-[11px] font-medium text-accent hover:underline"
                >
                  Live Watch Settings →
                </button>
              </div>
            </div>
          )}

          {selectedImported.gadgets.length === 0 ? (
            <div className="rounded-2xl border border-subtle bg-surface p-12 text-center text-xs text-txt-muted">
              This Jira dashboard has no readable gadgets.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {selectedImported.gadgets.map((g) => (
                <DashboardGadgetCard
                  key={g.id}
                  gadget={g}
                  dashboardId={selectedImported.id}
                  dashboardViewUrl={selectedImported.viewUrl}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
                Executive Engineering Telemetry
              </h1>
              <p className="mt-0.5 text-xs text-txt-secondary">
                Live synthesis across Jira Software sprints, Service Management SLAs & CMDB assets
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveView('queues')}
                className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-secondary hover:bg-hover hover:text-txt-primary"
              >
                Inspect JSM Queues
              </button>
              <button
                type="button"
                onClick={() => setActiveView('assets')}
                className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Open Asset Topology
              </button>
            </div>
          </div>

          {/* 5 KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
            <div className="rounded-xl border border-subtle bg-surface p-4">
              <div className="flex items-center justify-between text-[11px] text-txt-muted">
                <span>Open Backlog</span>
                <Layers className="h-3.5 w-3.5 text-accent" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-txt-primary">
                {openIssues.length}
              </div>
              <div className="mt-1 text-[11px] text-txt-muted">{issues.length} total tracked</div>
            </div>

            <div className="rounded-xl border border-subtle bg-surface p-4">
              <div className="flex items-center justify-between text-[11px] text-txt-muted">
                <span>Sprint Progress</span>
                <Activity className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                {burndownResult.sprintPct}%
              </div>
              <div className="mt-1 text-[11px] text-txt-muted">
                {burndownResult.completedPoints}/{burndownResult.totalPoints}{' '}
                {burndownResult.unit === 'pts' ? 'story pts' : 'issues'}
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-surface p-4">
              <div className="flex items-center justify-between text-[11px] text-txt-muted">
                <span>SLA Compliance</span>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {slaAnalytics.compliancePct}%
              </div>
              <div className="mt-1 text-[11px] text-txt-muted">
                {slaAnalytics.breachedIssueCount} breached ({slaAnalytics.trackedIssueCount} tracked)
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-surface p-4">
              <div className="flex items-center justify-between text-[11px] text-txt-muted">
                <span>Asset Health</span>
                <Database className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-txt-primary">
                {assetHealthPct}%
              </div>
              <div className="mt-1 text-[11px] text-txt-muted">
                {operationalAssets}/{assetObjects.length} operational
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-surface p-4">
              <div className="flex items-center justify-between text-[11px] text-txt-muted">
                <span>Critical & Sev-1</span>
                <AlertTriangle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                {criticalIncidents.length}
              </div>
              <div className="mt-1 text-[11px] text-txt-muted">Active urgent items</div>
            </div>
          </div>

          {/* Charts Row 1: Sprint Burndown + Issue Lifecycle */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-2xl border border-subtle bg-surface p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-txt-primary">
                    Sprint Burndown — {selectedSprint?.name ?? 'No Sprint Selected'}
                  </h3>
                  <p className="text-[11px] text-txt-muted">
                    {burndownResult.hasRealSchedule
                      ? 'Computed from sprint schedule dates & resolved timestamps'
                      : 'Computed from sprint issue completion history'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {sprints.length > 0 && (
                    <select
                      aria-label="Select sprint for burndown"
                      value={selectedSprint?.id ?? ''}
                      onChange={(e) => setSelectedSprintId(e.target.value)}
                      className="rounded-lg border border-subtle bg-canvas px-2.5 py-1 text-xs text-txt-primary outline-none focus:border-accent"
                    >
                      {sprints.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.name} ({sp.state})
                        </option>
                      ))}
                    </select>
                  )}
                  <span className="rounded-full bg-accent-subtle px-2.5 py-0.5 text-[11px] font-medium text-accent">
                    {burndownResult.remainingPoints}{' '}
                    {burndownResult.unit === 'pts' ? 'pts' : 'issues'} remaining
                  </span>
                </div>
              </div>

              {burndownResult.points.length === 0 ? (
                <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-subtle bg-canvas/40 text-xs text-txt-muted">
                  No issues assigned to {selectedSprint?.name ?? 'an active sprint'} yet.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={burndownResult.points}>
                      <defs>
                        <linearGradient id="actualGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                      <XAxis dataKey="day" stroke="var(--text-muted)" fontSize={11} />
                      <YAxis stroke="var(--text-muted)" fontSize={11} />
                      <Tooltip
                        contentStyle={CHART_TOOLTIP_STYLE}
                        itemStyle={{ color: 'var(--text-primary)' }}
                        labelStyle={{ color: 'var(--text-secondary)' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="ideal"
                        name="Ideal Remaining"
                        stroke="#64748B"
                        strokeDasharray="4 4"
                        fill="transparent"
                      />
                      <Area
                        type="monotone"
                        dataKey="actual"
                        name="Actual Remaining"
                        stroke="#3B82F6"
                        strokeWidth={2.5}
                        fill="url(#actualGrad)"
                        connectNulls={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-subtle bg-surface p-5 flex flex-col">
              <h3 className="text-sm font-semibold text-txt-primary">Issue Lifecycle Distribution</h3>
              <p className="text-[11px] text-txt-muted mb-2">Breakdown across all tracked projects</p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusDistData}
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={4}
                      dataKey="value"
                    >
                      {statusDistData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      itemStyle={{ color: 'var(--text-primary)' }}
                      labelStyle={{ color: 'var(--text-secondary)' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 pt-2 border-t border-subtle">
                {statusDistData.map((d) => (
                  <div key={d.name} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-txt-secondary">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                      {d.name}
                    </span>
                    <span className="font-mono font-semibold text-txt-primary">{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Charts Row 2: 14-Day Created vs Resolved Throughput + JSM SLA Analytics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-subtle bg-surface p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-txt-primary">
                    14-Day Delivery Throughput
                  </h3>
                  <p className="text-[11px] text-txt-muted">
                    Daily issues created vs resolved across synced projects
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-medium">
                  <span className="rounded-md bg-rose-500/10 px-2 py-0.5 text-rose-700 dark:text-rose-300">
                    +{totalThroughputCreated} created
                  </span>
                  <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                    {totalThroughputResolved} resolved
                  </span>
                </div>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={throughputData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                    <XAxis dataKey="day" stroke="var(--text-muted)" fontSize={11} />
                    <YAxis stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      itemStyle={{ color: 'var(--text-primary)' }}
                      labelStyle={{ color: 'var(--text-secondary)' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="created"
                      name="Created"
                      stroke="#F43F5E"
                      fill="rgba(244,63,94,0.16)"
                    />
                    <Area
                      type="monotone"
                      dataKey="resolved"
                      name="Resolved"
                      stroke="#10B981"
                      fill="rgba(16,185,129,0.22)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-subtle bg-surface p-5 flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-txt-primary">
                    JSM SLA Performance Breakdown
                  </h3>
                  <p className="text-[11px] text-txt-muted">
                    Target attainment and active clock pressure
                  </p>
                </div>
                <Clock className="h-4 w-4 text-accent" />
              </div>

              {slaAnalytics.metrics.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-subtle bg-canvas/40 py-10 text-xs text-txt-muted">
                  No SLA metrics tracked in the current workspace.
                </div>
              ) : (
                <div className="space-y-3 overflow-y-auto max-h-60 pr-1">
                  {slaAnalytics.metrics.map((metric) => (
                    <div
                      key={metric.name}
                      className="rounded-xl border border-subtle bg-canvas/60 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-txt-primary">{metric.name}</span>
                        <span
                          className={`font-mono font-semibold ${
                            metric.compliancePct >= 90
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : metric.compliancePct >= 75
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {metric.compliancePct}% met ({metric.met}/{metric.total})
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                        <div
                          className={`h-full rounded-full ${
                            metric.compliancePct >= 90
                              ? 'bg-emerald-500'
                              : metric.compliancePct >= 75
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                          }`}
                          style={{ width: `${metric.compliancePct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-txt-muted">
                        <span>Avg elapsed: {metric.avgElapsedMinutes}m</span>
                        <span>Goal avg: {metric.avgGoalMinutes}m</span>
                      </div>
                    </div>
                  ))}

                  {slaAnalytics.atRiskIssues.length > 0 && (
                    <div className="pt-1 space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-txt-muted">
                        Urgent Open SLA Clocks
                      </div>
                      {slaAnalytics.atRiskIssues.slice(0, 3).map((iss) => {
                        const primaryCycle = iss.slas?.find((s) => s.ongoingCycle)?.ongoingCycle;
                        const remainingLabel = primaryCycle
                          ? formatSlaRemaining(primaryCycle.remainingMillis)
                          : 'Active';
                        return (
                          <button
                            key={iss.key}
                            type="button"
                            onClick={() => openIssue(iss.key)}
                            className="flex w-full items-center justify-between rounded-lg border border-subtle bg-canvas/40 px-2.5 py-1.5 text-left text-xs hover:bg-hover transition-colors"
                          >
                            <span className="truncate font-medium text-txt-primary">
                              <span className="font-mono font-semibold text-accent mr-2">
                                {iss.key}
                              </span>
                              {iss.summary}
                            </span>
                            <span
                              className={`ml-2 shrink-0 font-mono text-[11px] font-semibold ${
                                primaryCycle?.breached
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {remainingLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Charts Row 3: Team Workload + Critical Escalations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-subtle bg-surface p-5">
              <h3 className="text-sm font-semibold text-txt-primary">Team Workload Balance</h3>
              <p className="text-[11px] text-txt-muted mb-4">Open vs completed issues per engineer</p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={workloadData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                    <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={11} />
                    <YAxis stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      itemStyle={{ color: 'var(--text-primary)' }}
                      labelStyle={{ color: 'var(--text-secondary)' }}
                    />
                    <Bar dataKey="open" name="Open" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="done" name="Completed" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-txt-primary">Critical Escalations</h3>
                  <p className="text-[11px] text-txt-muted">Highest priority & active incidents</p>
                </div>
                <CheckCircle2 className="h-4 w-4 text-accent" />
              </div>
              {criticalIncidents.length === 0 ? (
                <div className="flex h-52 items-center justify-center rounded-xl border border-dashed border-subtle bg-canvas/40 text-xs text-txt-muted">
                  No active Highest priority or Sev-1 incidents.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {criticalIncidents.map((iss) => (
                    <button
                      key={iss.key}
                      type="button"
                      onClick={() => openIssue(iss.key)}
                      className="flex w-full items-center justify-between rounded-xl border border-subtle bg-canvas/60 px-3 py-2.5 text-left hover:border-accent/40 hover:bg-hover transition-colors"
                    >
                      <div className="min-w-0 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-rose-600 dark:text-rose-400">
                            {iss.key}
                          </span>
                          <span className="text-[11px] text-txt-muted">{iss.issueType}</span>
                        </div>
                        <div className="truncate text-xs font-medium text-txt-primary mt-0.5">
                          {iss.summary}
                        </div>
                      </div>
                      <span className="rounded bg-elevated px-2 py-0.5 text-[11px] text-txt-secondary shrink-0">
                        {iss.status.name}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ImportDashboardModal open={importModalOpen} onClose={() => setImportModalOpen(false)} />

      <ConfirmDialog
        open={pendingDeleteDashboard !== null}
        tone="danger"
        title="Remove imported dashboard?"
        description={
          pendingDeleteDashboard
            ? `"${pendingDeleteDashboard.name}" will be removed from your saved dashboards in this workspace.`
            : ''
        }
        confirmLabel="Remove Dashboard"
        onCancel={() => setPendingDeleteDashboard(null)}
        onConfirm={() => {
          if (pendingDeleteDashboard) {
            removeImportedDashboard(pendingDeleteDashboard.id);
            setPendingDeleteDashboard(null);
          }
        }}
      />
    </div>
  );
};
