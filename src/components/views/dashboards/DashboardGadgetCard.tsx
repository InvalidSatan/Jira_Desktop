import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, ExternalLink, SearchCode } from 'lucide-react';
import type { ImportedDashboardGadget, Issue } from '../../../shared/types';
import { dataService } from '../../../services/dataService';
import { useAppStore } from '../../../store/useAppStore';
import { IssueTypeIcon, PriorityBadge, StatusBadge, UserAvatar } from '../../common/Badges';

const CHART_COLORS = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#F43F5E',
  '#64748B',
];

function extractStatValue(issue: Issue, statType?: string): string {
  const key = (statType ?? 'statuses').toLowerCase();
  if (key.includes('assignee')) return issue.assignee?.displayName ?? 'Unassigned';
  if (key.includes('reporter')) return issue.reporter.displayName;
  if (key.includes('priorit')) return issue.priority;
  if (key.includes('type')) return issue.issueType;
  if (key.includes('project')) return issue.projectKey;
  if (key.includes('label')) return issue.labels[0] ?? 'None';
  return issue.status.name;
}

function groupIssuesByStat(
  issues: Issue[],
  statType?: string
): Array<{ name: string; value: number; color: string }> {
  const counts = new Map<string, number>();
  for (const iss of issues) {
    const label = extractStatValue(iss, statType);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name, value], idx) => ({
      name,
      value,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));
}

export const DashboardGadgetCard: React.FC<{
  gadget: ImportedDashboardGadget;
  dashboardViewUrl?: string;
}> = ({ gadget, dashboardViewUrl }) => {
  const { openIssue, openExplorerWithJql } = useAppStore();

  const pieOrStatsData = useMemo(
    () => groupIssuesByStat(gadget.issues, gadget.statType),
    [gadget.issues, gadget.statType]
  );

  const twoDimMatrix = useMemo(() => {
    if (gadget.kind !== 'two-dimensional') return null;
    const xBuckets = new Map<string, number>();
    const yBuckets = new Map<string, number>();
    const cells = new Map<string, number>();

    for (const iss of gadget.issues) {
      const xVal = extractStatValue(iss, gadget.xStatType ?? 'priorities');
      const yVal = extractStatValue(iss, gadget.yStatType ?? 'statuses');
      xBuckets.set(xVal, (xBuckets.get(xVal) ?? 0) + 1);
      yBuckets.set(yVal, (yBuckets.get(yVal) ?? 0) + 1);
      const cellKey = `${yVal}|||${xVal}`;
      cells.set(cellKey, (cells.get(cellKey) ?? 0) + 1);
    }

    const xKeys = Array.from(xBuckets.keys()).slice(0, 6);
    const yKeys = Array.from(yBuckets.keys()).slice(0, 8);
    return { xKeys, yKeys, xBuckets, yBuckets, cells };
  }, [gadget.kind, gadget.issues, gadget.xStatType, gadget.yStatType]);

  const createdVsResolvedData = useMemo(() => {
    if (gadget.kind !== 'created-vs-resolved') return [];
    const buckets = new Map<string, { day: string; created: number; resolved: number }>();
    const ensureBucket = (dateKey: string) => {
      let entry = buckets.get(dateKey);
      if (!entry) {
        entry = { day: dateKey.slice(5), created: 0, resolved: 0 };
        buckets.set(dateKey, entry);
      }
      return entry;
    };
    for (const iss of gadget.issues) {
      const createdKey = iss.created?.slice(0, 10);
      if (createdKey) {
        ensureBucket(createdKey).created += 1;
      }
      if (iss.status.category === 'done') {
        const resolvedKey = (iss.resolutionDate ?? iss.updated)?.slice(0, 10);
        if (resolvedKey) {
          ensureBucket(resolvedKey).resolved += 1;
        }
      }
    }
    return Array.from(buckets.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14)
      .map(([, v]) => v);
  }, [gadget.kind, gadget.issues]);

  const accentBorder =
    gadget.color === 'red'
      ? 'border-t-rose-500'
      : gadget.color === 'yellow'
      ? 'border-t-amber-500'
      : gadget.color === 'green'
      ? 'border-t-emerald-500'
      : gadget.color === 'purple'
      ? 'border-t-violet-500'
      : 'border-t-accent';

  return (
    <div
      className={`flex flex-col rounded-2xl border border-subtle border-t-2 ${accentBorder} bg-surface overflow-hidden`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-subtle bg-elevated/50 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-semibold text-txt-primary">{gadget.title}</h3>
            <span className="rounded-full bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold text-txt-muted border border-subtle shrink-0">
              {gadget.totalCount}
            </span>
          </div>
          {(gadget.filterName || gadget.resolvedJql) && (
            <p className="mt-0.5 truncate font-mono text-[10px] text-txt-muted">
              {gadget.filterName ? `${gadget.filterName} · ` : ''}
              {gadget.resolvedJql}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {gadget.resolvedJql && (
            <button
              type="button"
              onClick={() => openExplorerWithJql(gadget.resolvedJql!)}
              title="Open in JQL Explorer"
              className="inline-flex items-center gap-1 rounded-md border border-subtle bg-canvas px-2 py-1 text-[11px] text-txt-secondary hover:text-accent"
            >
              <SearchCode className="h-3 w-3" />
              JQL
            </button>
          )}
          {dashboardViewUrl && (
            <button
              type="button"
              onClick={() => void dataService.openExternal(dashboardViewUrl)}
              title="Open Dashboard in Jira Web"
              className="rounded-md border border-subtle bg-canvas p-1 text-txt-muted hover:text-txt-primary"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 p-4">
        {gadget.error ? (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{gadget.error}</span>
          </div>
        ) : gadget.kind === 'pie-chart' ? (
          pieOrStatsData.length === 0 ? (
            <div className="py-10 text-center text-xs text-txt-muted">No matching issues.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieOrStatsData}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={76}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {pieOrStatsData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                      itemStyle={{ color: 'var(--text-primary)' }}
                      labelStyle={{ color: 'var(--text-secondary)' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {pieOrStatsData.map((d) => {
                  const pct =
                    gadget.totalCount > 0 ? Math.round((d.value / gadget.totalCount) * 100) : 0;
                  return (
                    <div key={d.name} className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-2 min-w-0 text-txt-secondary">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: d.color }}
                        />
                        <span className="truncate">{d.name}</span>
                      </span>
                      <span className="font-mono text-txt-primary shrink-0 tabular-nums">
                        {d.value} <span className="text-txt-muted">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        ) : gadget.kind === 'issue-stats' ? (
          pieOrStatsData.length === 0 ? (
            <div className="py-10 text-center text-xs text-txt-muted">No matching issues.</div>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {pieOrStatsData.map((d) => {
                const pct =
                  gadget.totalCount > 0 ? Math.round((d.value / gadget.totalCount) * 100) : 0;
                return (
                  <div key={d.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-txt-primary">{d.name}</span>
                      <span className="font-mono text-txt-secondary tabular-nums">
                        {d.value} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: d.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : gadget.kind === 'two-dimensional' && twoDimMatrix ? (
          twoDimMatrix.yKeys.length === 0 ? (
            <div className="py-10 text-center text-xs text-txt-muted">No matching issues.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-subtle text-[11px] text-txt-muted">
                    <th className="py-2 pr-3 text-left font-semibold">
                      {gadget.yStatType ?? 'Row'} \ {gadget.xStatType ?? 'Col'}
                    </th>
                    {twoDimMatrix.xKeys.map((x) => (
                      <th key={x} className="px-2 py-2 text-center font-semibold">
                        {x}
                      </th>
                    ))}
                    <th className="pl-2 py-2 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {twoDimMatrix.yKeys.map((y) => (
                    <tr key={y} className="hover:bg-hover/40">
                      <td className="py-2 pr-3 font-medium text-txt-primary whitespace-nowrap">
                        {y}
                      </td>
                      {twoDimMatrix.xKeys.map((x) => {
                        const count = twoDimMatrix.cells.get(`${y}|||${x}`) ?? 0;
                        return (
                          <td
                            key={x}
                            className={`px-2 py-2 text-center font-mono tabular-nums ${
                              count > 0 ? 'font-semibold text-accent' : 'text-txt-muted'
                            }`}
                          >
                            {count}
                          </td>
                        );
                      })}
                      <td className="pl-2 py-2 text-right font-mono font-semibold text-txt-primary tabular-nums">
                        {twoDimMatrix.yBuckets.get(y) ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : gadget.kind === 'created-vs-resolved' ? (
          createdVsResolvedData.length === 0 ? (
            <div className="py-10 text-center text-xs text-txt-muted">No issue history data.</div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={createdVsResolvedData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                  <XAxis dataKey="day" stroke="var(--text-muted)" fontSize={11} />
                  <YAxis stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                    itemStyle={{ color: 'var(--text-primary)' }}
                    labelStyle={{ color: 'var(--text-secondary)' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="created"
                    name="Created"
                    stroke="#F43F5E"
                    fill="rgba(244,63,94,0.18)"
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
          )
        ) : gadget.issues.length > 0 ? (
          <div className="max-h-72 overflow-y-auto divide-y divide-subtle -mx-4 px-4">
            {gadget.issues.slice(0, gadget.num ?? 25).map((iss) => (
              <button
                key={iss.key}
                type="button"
                onClick={() => openIssue(iss.key)}
                className="flex w-full items-center justify-between gap-3 py-2 text-left hover:bg-hover/50 rounded-lg px-2 -mx-2 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <IssueTypeIcon type={iss.issueType} className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-mono text-xs font-semibold text-accent shrink-0">
                    {iss.key}
                  </span>
                  <span className="truncate text-xs font-medium text-txt-primary">
                    {iss.summary}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={iss.status} compact />
                  <PriorityBadge priority={iss.priority} showLabel={false} />
                  <UserAvatar user={iss.assignee} size="xs" />
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-subtle bg-canvas/50 p-4 text-xs text-txt-secondary space-y-2">
            <div>
              Gadget type: <span className="font-mono text-txt-primary">{gadget.moduleKey || gadget.uri || gadget.kind}</span>
            </div>
            {gadget.rawConfig && (
              <pre className="overflow-x-auto rounded bg-canvas p-2 font-mono text-[11px] text-txt-muted">
                {JSON.stringify(gadget.rawConfig, null, 2)}
              </pre>
            )}
            {dashboardViewUrl && (
              <button
                type="button"
                onClick={() => void dataService.openExternal(dashboardViewUrl)}
                className="inline-flex items-center gap-1 text-accent hover:underline"
              >
                Open full gadget in Jira Web <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
