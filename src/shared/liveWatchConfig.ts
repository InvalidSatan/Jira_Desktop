import type {
  LiveWatchMinPriority,
  LiveWatchScopeMode,
  LiveWatchSettings,
} from './types';

export const DEFAULT_LIVE_WATCH: LiveWatchSettings = {
  enabled: true,
  intervalSeconds: 30,
  scopeMode: 'my-work-only',
  desktopNotifications: true,
  inAppToasts: true,
  muted: false,
  watchedProjectKeys: [],
  watchedQueueIds: [],
  watchedDashboardGadgetIds: [],
  minPriority: 'Any',
  notifyNewTickets: true,
  notifyAssignedToMe: true,
  notifyCommentsAndMentions: true,
};

const VALID_SCOPES = new Set<LiveWatchScopeMode>([
  'my-work-only',
  'selected-queues-only',
  'selected-queues',
  'all-projects',
]);

export function makeDashboardGadgetWatchId(dashboardId: string, gadgetId: string): string {
  return `dash:${encodeURIComponent(dashboardId)}:${encodeURIComponent(gadgetId)}`;
}

export function parseDashboardGadgetWatchId(
  watchId: string
): { dashboardId: string; gadgetId: string } | null {
  if (!watchId.startsWith('dash:')) return null;
  const parts = watchId.split(':');
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
  try {
    const dashboardId = decodeURIComponent(parts[1]);
    const gadgetId = decodeURIComponent(parts[2]);
    if (!dashboardId || !gadgetId) return null;
    return { dashboardId, gadgetId };
  } catch {
    return null;
  }
}

export function isSelectedScopeMode(scopeMode: LiveWatchScopeMode): boolean {
  return scopeMode === 'selected-queues' || scopeMode === 'selected-queues-only';
}

const VALID_MIN_PRIORITIES = new Set<LiveWatchMinPriority>([
  'Any',
  'Medium',
  'High',
  'Highest',
]);

export function normalizeLiveWatch(raw?: Partial<LiveWatchSettings>): LiveWatchSettings {
  const intervalRaw = Number(raw?.intervalSeconds ?? DEFAULT_LIVE_WATCH.intervalSeconds);
  const intervalSeconds =
    Number.isFinite(intervalRaw) && intervalRaw >= 10
      ? Math.min(Math.round(intervalRaw), 3600)
      : DEFAULT_LIVE_WATCH.intervalSeconds;

  const watchedProjectKeys = Array.isArray(raw?.watchedProjectKeys)
    ? Array.from(new Set(raw.watchedProjectKeys.map(String).filter(Boolean)))
    : [...DEFAULT_LIVE_WATCH.watchedProjectKeys];

  const watchedQueueIds = Array.isArray(raw?.watchedQueueIds)
    ? Array.from(new Set(raw.watchedQueueIds.map(String).filter(Boolean)))
    : [...DEFAULT_LIVE_WATCH.watchedQueueIds];

  const watchedDashboardGadgetIds = Array.isArray(raw?.watchedDashboardGadgetIds)
    ? Array.from(new Set(raw.watchedDashboardGadgetIds.map(String).filter(Boolean)))
    : [...DEFAULT_LIVE_WATCH.watchedDashboardGadgetIds];

  let scopeMode: LiveWatchScopeMode = DEFAULT_LIVE_WATCH.scopeMode;
  if (raw?.scopeMode && VALID_SCOPES.has(raw.scopeMode)) {
    scopeMode = raw.scopeMode;
  } else if (
    watchedQueueIds.length > 0 ||
    watchedDashboardGadgetIds.length > 0 ||
    watchedProjectKeys.length > 0
  ) {
    scopeMode = 'selected-queues';
  }

  const minPriority: LiveWatchMinPriority =
    raw?.minPriority && VALID_MIN_PRIORITIES.has(raw.minPriority)
      ? raw.minPriority
      : DEFAULT_LIVE_WATCH.minPriority;

  return {
    enabled: raw?.enabled ?? DEFAULT_LIVE_WATCH.enabled,
    intervalSeconds,
    scopeMode,
    desktopNotifications:
      raw?.desktopNotifications ?? DEFAULT_LIVE_WATCH.desktopNotifications,
    inAppToasts: raw?.inAppToasts ?? DEFAULT_LIVE_WATCH.inAppToasts,
    muted: raw?.muted ?? DEFAULT_LIVE_WATCH.muted,
    watchedProjectKeys,
    watchedQueueIds,
    watchedDashboardGadgetIds,
    minPriority,
    notifyNewTickets: raw?.notifyNewTickets ?? DEFAULT_LIVE_WATCH.notifyNewTickets,
    notifyAssignedToMe:
      raw?.notifyAssignedToMe ?? DEFAULT_LIVE_WATCH.notifyAssignedToMe,
    notifyCommentsAndMentions:
      raw?.notifyCommentsAndMentions ?? DEFAULT_LIVE_WATCH.notifyCommentsAndMentions,
  };
}

/** Strips a top-level trailing `ORDER BY ...` clause outside quotes and parentheses. */
export function stripOrderBy(jql: string): string {
  const trimmed = jql.trim();
  if (!trimmed) return '';

  let quote: '"' | "'" | null = null;
  let parenDepth = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if ((ch === '"' || ch === "'") && trimmed[i - 1] !== '\\') {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
      continue;
    }
    if (quote) continue;
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (parenDepth === 0) {
      const prevChar = i > 0 ? trimmed[i - 1] : '';
      if (i === 0 || /\s|\)/.test(prevChar)) {
        const slice = trimmed.slice(i);
        if (/^ORDER\s+BY\b/i.test(slice)) {
          return trimmed.slice(0, i).trim();
        }
      }
    }
  }

  return trimmed;
}

export function computeDeltaMinutes(sinceIso: string, nowMs = Date.now()): number {
  const sinceMs = Date.parse(sinceIso);
  if (Number.isNaN(sinceMs)) return 5;
  return Math.min(Math.max(Math.ceil((nowMs - sinceMs) / 60000) + 1, 2), 60);
}

/** Personal-only delta JQL for My Work / assigned / watched / reported items. */
export function buildPersonalDeltaJql(sinceIso: string, nowMs = Date.now()): string {
  const deltaMinutes = computeDeltaMinutes(sinceIso, nowMs);
  return `(assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser()) AND updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
}

/** Wraps an arbitrary JSM queue JQL filter with a recent-update bound. */
export function buildQueueDeltaJql(
  queueJql: string,
  sinceIso: string,
  nowMs = Date.now()
): string {
  const deltaMinutes = computeDeltaMinutes(sinceIso, nowMs);
  const base = stripOrderBy(queueJql);
  return base
    ? `(${base}) AND updated >= "-${deltaMinutes}m" ORDER BY updated DESC`
    : `updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
}

/** Project-scoped delta JQL for whole-project watches without duplicating personal queries. */
export function buildProjectDeltaJql(
  watchedProjectKeys: string[],
  sinceIso: string,
  nowMs = Date.now()
): string {
  const deltaMinutes = computeDeltaMinutes(sinceIso, nowMs);
  const safeProjects = watchedProjectKeys
    .map((k) => k.trim().replace(/["'\\]/g, ''))
    .filter(Boolean);
  if (safeProjects.length === 0) {
    return `updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
  }
  const projectList = safeProjects.map((k) => `"${k}"`).join(', ');
  return `project IN (${projectList}) AND updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
}

/**
 * Builds a compact bounded Jira Cloud JQL query covering issues modified since `sinceIso`.
 */
export function buildDeltaPollJql(
  sinceIso: string,
  watchedProjectKeys: string[] = [],
  nowMs = Date.now()
): string {
  const deltaMinutes = computeDeltaMinutes(sinceIso, nowMs);
  const safeProjects = watchedProjectKeys
    .map((k) => k.trim().replace(/["'\\]/g, ''))
    .filter(Boolean);

  if (safeProjects.length > 0) {
    const projectList = safeProjects.map((k) => `"${k}"`).join(', ');
    return `(project IN (${projectList}) OR assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser()) AND updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
  }

  return `updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
}
