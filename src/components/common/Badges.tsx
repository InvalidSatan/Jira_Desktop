import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bookmark,
  Bug,
  CheckCircle2,
  Clock,
  Flame,
  GitPullRequest,
  Headphones,
  Layers,
  Minus,
  PauseCircle,
  ShieldAlert,
  Sparkles,
  SquareCheck,
  Zap,
} from 'lucide-react';
import type {
  AssetCriticality,
  AssetStatus,
  IssueStatus,
  IssueTypeName,
  PriorityName,
  SlaMetric,
  UserRef,
} from '../../shared/types';
import { classifyAssetStatusTone, type AssetStatusTone } from '../../utils/assetUtils';
import { formatSlaRemaining, getInitials } from '../../utils/formatters';

export const StatusBadge: React.FC<{ status: IssueStatus; compact?: boolean }> = ({
  status,
  compact = false,
}) => {
  const styles =
    status.category === 'done'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
      : status.category === 'indeterminate'
      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30'
      : 'bg-slate-500/15 text-txt-secondary border-strong';

  const dotColor =
    status.category === 'done'
      ? 'bg-emerald-400'
      : status.category === 'indeterminate'
      ? 'bg-sky-400'
      : 'bg-slate-400';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      } ${styles}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
      {status.name}
    </span>
  );
};

export const PriorityBadge: React.FC<{ priority: PriorityName; showLabel?: boolean }> = ({
  priority,
  showLabel = true,
}) => {
  const config: Record<PriorityName, { icon: React.ReactNode; cls: string }> = {
    Highest: {
      icon: <Flame className="h-3.5 w-3.5 text-rose-500" />,
      cls: 'text-rose-700 dark:text-rose-400',
    },
    High: {
      icon: <ArrowUp className="h-3.5 w-3.5 text-amber-500" />,
      cls: 'text-amber-700 dark:text-amber-400',
    },
    Medium: {
      icon: <Minus className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />,
      cls: 'text-sky-700 dark:text-sky-400',
    },
    Low: {
      icon: <ArrowDown className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
      cls: 'text-emerald-700 dark:text-emerald-400',
    },
    Lowest: {
      icon: <ArrowDown className="h-3.5 w-3.5 text-slate-400" />,
      cls: 'text-txt-muted',
    },
  };

  const c = config[priority] ?? config.Medium;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${c.cls}`} title={`Priority: ${priority}`}>
      {c.icon}
      {showLabel && <span>{priority}</span>}
    </span>
  );
};

export const IssueTypeIcon: React.FC<{ type: IssueTypeName; className?: string }> = ({
  type,
  className = 'h-3.5 w-3.5',
}) => {
  const normalized = (type || 'Task').trim().toLowerCase();
  if (normalized.includes('epic')) {
    return <Zap className={`${className} text-violet-400`} />;
  }
  if (normalized.includes('story')) {
    return <Bookmark className={`${className} text-emerald-400`} />;
  }
  if (normalized.includes('bug')) {
    return <Bug className={`${className} text-rose-400`} />;
  }
  if (normalized.includes('incident') || normalized.includes('problem')) {
    return <ShieldAlert className={`${className} text-red-400`} />;
  }
  if (normalized.includes('service') || normalized.includes('request')) {
    return <Headphones className={`${className} text-cyan-400`} />;
  }
  if (normalized.includes('change')) {
    return <GitPullRequest className={`${className} text-amber-400`} />;
  }
  if (normalized.includes('sub')) {
    return <Layers className={`${className} text-sky-400`} />;
  }
  return <SquareCheck className={`${className} text-blue-400`} />;
};

export const AssetStatusBadge: React.FC<{ status: AssetStatus; category?: number }> = ({
  status,
  category,
}) => {
  const label = status?.trim();
  if (!label) return null;

  const tone = classifyAssetStatusTone(label, category);
  const styles: Record<AssetStatusTone, string> = {
    operational: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    degraded: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/35',
    maintenance: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
    retired: 'bg-slate-500/15 text-txt-muted border-subtle',
    neutral: 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30',
  };

  const dot: Record<AssetStatusTone, string> = {
    operational: 'bg-emerald-400',
    degraded: 'bg-rose-500 animate-pulse',
    maintenance: 'bg-amber-400',
    retired: 'bg-slate-400',
    neutral: 'bg-sky-400',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${styles[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot[tone]}`} />
      {label}
    </span>
  );
};

export const CriticalityBadge: React.FC<{ criticality?: AssetCriticality }> = ({ criticality }) => {
  if (!criticality) return null;
  const cls =
    criticality === 'Tier 0'
      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
      : criticality === 'Tier 1'
      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
      : 'bg-elevated text-txt-secondary border-subtle';

  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono border ${cls}`}>
      {criticality}
    </span>
  );
};

export const UserAvatar: React.FC<{
  user?: UserRef;
  size?: 'xs' | 'sm' | 'md';
  showName?: boolean;
}> = ({ user, size = 'sm', showName = false }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [user?.avatarUrl]);

  const dims =
    size === 'xs'
      ? 'h-5 w-5 text-[10px]'
      : size === 'md'
      ? 'h-7 w-7 text-xs'
      : 'h-6 w-6 text-[10px]';

  if (!user) {
    return (
      <span className="inline-flex items-center gap-1.5 text-txt-muted text-xs">
        <span
          className={`inline-flex items-center justify-center rounded-full border border-dashed border-strong bg-elevated ${dims}`}
        >
          ?
        </span>
        {showName && <span>Unassigned</span>}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2 min-w-0" title={user.displayName}>
      {user.avatarUrl && !imgFailed ? (
        <img
          src={user.avatarUrl}
          alt={user.displayName}
          onError={() => setImgFailed(true)}
          className={`${dims} rounded-full object-cover shrink-0 border border-subtle`}
        />
      ) : (
        <span
          className={`${dims} inline-flex items-center justify-center rounded-full font-semibold text-white shrink-0 shadow-sm`}
          style={{ backgroundColor: user.avatarColor ?? '#3B82F6' }}
        >
          {getInitials(user.displayName)}
        </span>
      )}
      {showName && <span className="truncate text-xs text-txt-primary">{user.displayName}</span>}
    </span>
  );
};

export const SlaCountdownBadge: React.FC<{ sla: SlaMetric; compact?: boolean }> = ({
  sla,
  compact = false,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  if (!sla.ongoingCycle) {
    const completed = sla.completedCycles?.[0];
    if (!completed) return null;
    return (
      <span className="inline-flex items-center gap-1 rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3 w-3" />
        Met
      </span>
    );
  }

  const cycle = sla.ongoingCycle;
  const elapsedSinceStart =
    !cycle.paused && cycle.startedAtMs ? Math.max(0, nowMs - cycle.startedAtMs) : 0;
  const liveRemaining = cycle.remainingMillis - elapsedSinceStart;
  const breached = cycle.breached || liveRemaining < 0;
  const atRisk = !breached && liveRemaining < 45 * 60 * 1000;

  const badgeCls = breached
    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/35'
    : cycle.paused
    ? 'bg-slate-500/15 text-txt-secondary border-strong'
    : atRisk
    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/35'
    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border font-mono tabular-nums whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      } ${badgeCls}`}
      title={sla.name}
    >
      {breached ? (
        <AlertCircle className="h-3 w-3 shrink-0" />
      ) : cycle.paused ? (
        <PauseCircle className="h-3 w-3 shrink-0" />
      ) : (
        <Clock className="h-3 w-3 shrink-0" />
      )}
      <span>{formatSlaRemaining(liveRemaining)}</span>
    </span>
  );
};

export const DemoModeChip: React.FC<{ mode: 'demo' | 'live' }> = ({ mode }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border ${
      mode === 'live'
        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
        : 'bg-accent-subtle text-accent border-accent/30'
    }`}
  >
    {mode === 'live' ? (
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
    ) : (
      <Sparkles className="h-2.5 w-2.5" />
    )}
    {mode === 'live' ? 'Live Cloud' : 'Demo Workspace'}
  </span>
);
