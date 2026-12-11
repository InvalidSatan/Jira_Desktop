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
  CheckCircle2,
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
import { useAppStore } from '../../store/useAppStore';
import { formatRelativeTime } from '../../utils/formatters';
import { DashboardGadgetCard } from './dashboards/DashboardGadgetCard';
import { ImportDashboardModal } from './dashboards/ImportDashboardModal';

export const DashboardView: React.FC = () => {
  const {
    issues,
    sprints,
    assetObjects,
    users,
    importedDashboards,
    activeDashboardId,
    setActiveDashboardId,
    refreshImportedDashboard,
    removeImportedDashboard,
    setActiveView,
    openIssue,
  } = useAppStore();

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  const selectedImported = importedDashboards.find((d) => d.id === activeDashboardId) ?? null;

  const openIssues = issues.filter((i) => i.status.category !== 'done');
  const criticalIncidents = openIssues.filter(
    (i) => i.priority === 'Highest' || i.issueType === 'Incident'
  );

  const activeSprint = sprints.find((s) => s.state === 'active');
  const sprintIssues = activeSprint
    ? issues.filter((i) => i.sprintId === activeSprint.id)
    : [];
  const totalSprintPts = sprintIssues.reduce((sum, i) => sum + (i.storyPoints ?? 0), 0);
  const doneSprintPts = sprintIssues
    .filter((i) => i.status.category === 'done')
    .reduce((sum, i) => sum + (i.storyPoints ?? 0), 0);
  const sprintPct = totalSprintPts > 0 ? Math.round((doneSprintPts / totalSprintPts) * 100) : 0;

  const operationalAssets = assetObjects.filter((a) => a.status === 'Operational').length;
  const assetHealthPct =
    assetObjects.length > 0 ? Math.round((operationalAssets / assetObjects.length) * 100) : 100;

  const slaIssues = issues.filter((i) => i.slas && i.slas.length > 0);
  const breachedSlaCount = slaIssues.filter((i) =>
    i.slas?.some((s) => s.ongoingCycle?.breached)
  ).length;
  const slaCompliancePct =
    slaIssues.length > 0
      ? Math.round(((slaIssues.length - breachedSlaCount) / slaIssues.length) * 100)
      : 100;

  // Burndown series anchored cleanly to active sprint story points
  const burndownData = useMemo(() => {
    const startPts = Math.max(totalSprintPts, 31);
    const currentRem = Math.max(startPts - doneSprintPts, 0);
    return [
      { day: 'Day 1', ideal: startPts, actual: startPts },
      { day: 'Day 3', ideal: Math.round(startPts * 0.8), actual: Math.round(startPts * 0.9) },
      { day: 'Day 5', ideal: Math.round(startPts * 0.6), actual: Math.round(startPts * 0.72) },
      { day: 'Day 7', ideal: Math.round(startPts * 0.42), actual: Math.round((startPts + currentRem) / 2) },
      { day: 'Day 9', ideal: Math.round(startPts * 0.25), actual: currentRem },
      { day: 'Day 12', ideal: Math.round(startPts * 0.1), actual: null },
      { day: 'Day 14', ideal: 0, actual: null },
    ];
  }, [totalSprintPts, doneSprintPts]);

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
    () =>
      users.map((u) => {
        const assigned = issues.filter((i) => i.assignee?.accountId === u.accountId);
        return {
          name: u.displayName.split(' ')[0],
          open: assigned.filter((i) => i.status.category !== 'done').length,
          done: assigned.filter((i) => i.status.category === 'done').length,
        };
      }),
    [users, issues]
  );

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
                {selectedImported.description || 'Imported Jira Cloud Dashboard'} ·{' '}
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
                onClick={() => removeImportedDashboard(selectedImported.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            </div>
          </div>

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
          <div className="mt-2 text-2xl font-semibold tabular-nums">{openIssues.length}</div>
          <div className="mt-1 text-[11px] text-txt-muted">{issues.length} total tracked</div>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <div className="flex items-center justify-between text-[11px] text-txt-muted">
            <span>Sprint Progress</span>
            <Activity className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-sky-400">
            {sprintPct}%
          </div>
          <div className="mt-1 text-[11px] text-txt-muted">
            {doneSprintPts}/{totalSprintPts} story pts
          </div>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <div className="flex items-center justify-between text-[11px] text-txt-muted">
            <span>SLA Compliance</span>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-emerald-400">
            {slaCompliancePct}%
          </div>
          <div className="mt-1 text-[11px] text-txt-muted">{breachedSlaCount} breached active</div>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <div className="flex items-center justify-between text-[11px] text-txt-muted">
            <span>Asset Health</span>
            <Database className="h-3.5 w-3.5 text-amber-400" />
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
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-rose-400">
            {criticalIncidents.length}
          </div>
          <div className="mt-1 text-[11px] text-txt-muted">Active urgent items</div>
        </div>
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-subtle bg-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-txt-primary">
                Sprint Burndown — {activeSprint?.name ?? 'Current Sprint'}
              </h3>
              <p className="text-[11px] text-txt-muted">
                Ideal guideline vs remaining story points
              </p>
            </div>
            <span className="rounded-full bg-accent-subtle px-2.5 py-0.5 text-[11px] font-medium text-accent">
              {totalSprintPts - doneSprintPts} pts remaining
            </span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={burndownData}>
                <defs>
                  <linearGradient id="actualGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="day" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#151923',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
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
                  contentStyle={{
                    backgroundColor: '#151923',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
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

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-subtle bg-surface p-5">
          <h3 className="text-sm font-semibold text-txt-primary">Team Workload Balance</h3>
          <p className="text-[11px] text-txt-muted mb-4">Open vs completed issues per engineer</p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={workloadData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="name" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#151923',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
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
                    <span className="font-mono text-xs font-semibold text-rose-400">{iss.key}</span>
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
        </div>
      </div>
      </div>
      )}

      <ImportDashboardModal open={importModalOpen} onClose={() => setImportModalOpen(false)} />
    </div>
  );
};
