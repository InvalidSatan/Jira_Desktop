import type { LiveWatchSettings } from './types';

export const DEFAULT_LIVE_WATCH: LiveWatchSettings = {
  enabled: true,
  intervalSeconds: 30,
  desktopNotifications: true,
  inAppToasts: true,
  muted: false,
  watchedProjectKeys: [],
  notifyNewTickets: true,
  notifyAssignedToMe: true,
  notifyCommentsAndMentions: true,
};

export function normalizeLiveWatch(raw?: Partial<LiveWatchSettings>): LiveWatchSettings {
  const intervalRaw = Number(raw?.intervalSeconds ?? DEFAULT_LIVE_WATCH.intervalSeconds);
  const intervalSeconds =
    Number.isFinite(intervalRaw) && intervalRaw >= 10
      ? Math.min(Math.round(intervalRaw), 3600)
      : DEFAULT_LIVE_WATCH.intervalSeconds;

  return {
    enabled: raw?.enabled ?? DEFAULT_LIVE_WATCH.enabled,
    intervalSeconds,
    desktopNotifications:
      raw?.desktopNotifications ?? DEFAULT_LIVE_WATCH.desktopNotifications,
    inAppToasts: raw?.inAppToasts ?? DEFAULT_LIVE_WATCH.inAppToasts,
    muted: raw?.muted ?? DEFAULT_LIVE_WATCH.muted,
    watchedProjectKeys: Array.isArray(raw?.watchedProjectKeys)
      ? raw.watchedProjectKeys.map(String).filter(Boolean)
      : [...DEFAULT_LIVE_WATCH.watchedProjectKeys],
    notifyNewTickets: raw?.notifyNewTickets ?? DEFAULT_LIVE_WATCH.notifyNewTickets,
    notifyAssignedToMe:
      raw?.notifyAssignedToMe ?? DEFAULT_LIVE_WATCH.notifyAssignedToMe,
    notifyCommentsAndMentions:
      raw?.notifyCommentsAndMentions ?? DEFAULT_LIVE_WATCH.notifyCommentsAndMentions,
  };
}

/**
 * Builds a compact bounded Jira Cloud JQL query covering only issues modified since `sinceIso`
 * (using relative Jira `-Xm` time syntax to avoid timezone drift).
 */
export function buildDeltaPollJql(
  sinceIso: string,
  watchedProjectKeys: string[] = [],
  nowMs = Date.now()
): string {
  const sinceMs = Date.parse(sinceIso);
  const deltaMinutes = Number.isNaN(sinceMs)
    ? 5
    : Math.min(Math.max(Math.ceil((nowMs - sinceMs) / 60000) + 1, 2), 60);

  const safeProjects = watchedProjectKeys
    .map((k) => k.trim().replace(/["'\\]/g, ''))
    .filter(Boolean);

  if (safeProjects.length > 0) {
    const projectList = safeProjects.map((k) => `"${k}"`).join(', ');
    return `(project IN (${projectList}) OR assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser()) AND updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
  }

  return `updated >= "-${deltaMinutes}m" ORDER BY updated DESC`;
}
