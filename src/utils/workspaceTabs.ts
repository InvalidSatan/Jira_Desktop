import type { NavView, WorkspaceTab } from '../shared/types';

export const WORKSPACE_TAB_ID = 'workspace';

export function makeIssueTabId(issueKey: string): string {
  return `issue:${issueKey}`;
}

export function makeAssetTabId(assetId: string): string {
  return `asset:${assetId}`;
}

export function makeViewTabId(view: NavView): string {
  return `view:${view}`;
}

/**
 * Insert a new workspace tab or update metadata and focus an existing tab with the same id.
 */
export function upsertWorkspaceTab(
  tabs: WorkspaceTab[],
  incoming: WorkspaceTab
): { tabs: WorkspaceTab[]; activeTabId: string } {
  const existingIdx = tabs.findIndex((t) => t.id === incoming.id);
  if (existingIdx >= 0) {
    const nextTabs = tabs.map((tab, idx) =>
      idx === existingIdx
        ? {
            ...tab,
            ...incoming,
            subtitle: incoming.subtitle ?? tab.subtitle,
          }
        : tab
    );
    return { tabs: nextTabs, activeTabId: incoming.id };
  }

  return {
    tabs: [...tabs, incoming],
    activeTabId: incoming.id,
  };
}

/**
 * Close a dynamic workspace tab and pick the adjacent neighbor (or workspace root) if it was active.
 */
export function closeWorkspaceTab(
  tabs: WorkspaceTab[],
  activeTabId: string,
  tabIdToClose: string
): { tabs: WorkspaceTab[]; activeTabId: string } {
  if (tabIdToClose === WORKSPACE_TAB_ID) {
    return { tabs, activeTabId };
  }

  const idx = tabs.findIndex((t) => t.id === tabIdToClose);
  if (idx < 0) {
    return { tabs, activeTabId };
  }

  const nextTabs = [...tabs.slice(0, idx), ...tabs.slice(idx + 1)];
  if (activeTabId !== tabIdToClose) {
    return { tabs: nextTabs, activeTabId };
  }

  const nextActiveTabId =
    nextTabs[idx]?.id ?? nextTabs[idx - 1]?.id ?? WORKSPACE_TAB_ID;
  return { tabs: nextTabs, activeTabId: nextActiveTabId };
}

/**
 * Close every dynamic tab except keepTabId (or all dynamic tabs if keeping the workspace root).
 */
export function closeOtherWorkspaceTabs(
  tabs: WorkspaceTab[],
  keepTabId: string
): { tabs: WorkspaceTab[]; activeTabId: string } {
  if (keepTabId === WORKSPACE_TAB_ID) {
    return { tabs: [], activeTabId: WORKSPACE_TAB_ID };
  }

  const kept = tabs.find((t) => t.id === keepTabId);
  if (!kept) {
    return { tabs: [], activeTabId: WORKSPACE_TAB_ID };
  }

  return { tabs: [kept], activeTabId: kept.id };
}

/**
 * Close all dynamic tabs and focus the pinned workspace tab.
 */
export function closeAllWorkspaceTabs(): { tabs: WorkspaceTab[]; activeTabId: string } {
  return { tabs: [], activeTabId: WORKSPACE_TAB_ID };
}

/**
 * Cycle across the pinned workspace tab and all open dynamic tabs with wrap-around.
 */
export function cycleWorkspaceTab(
  tabs: WorkspaceTab[],
  activeTabId: string,
  delta: 1 | -1
): string {
  const order = [WORKSPACE_TAB_ID, ...tabs.map((t) => t.id)];
  if (order.length <= 1) return WORKSPACE_TAB_ID;

  const currentIdx = order.indexOf(activeTabId);
  const startIdx = currentIdx >= 0 ? currentIdx : 0;
  const nextIdx = (startIdx + delta + order.length) % order.length;
  return order[nextIdx] ?? WORKSPACE_TAB_ID;
}

/**
 * Push closed dynamic tabs onto a bounded LIFO history stack, deduplicating by tab id.
 */
export function pushClosedTab(
  closedStack: WorkspaceTab[],
  closing: WorkspaceTab[],
  maxHistory = 20
): WorkspaceTab[] {
  const valid = closing.filter((t) => t && t.id !== WORKSPACE_TAB_ID);
  if (valid.length === 0) return closedStack;

  const closingIds = new Set(valid.map((t) => t.id));
  const merged = [...closedStack.filter((t) => !closingIds.has(t.id)), ...valid];
  if (merged.length <= maxHistory) return merged;
  return merged.slice(merged.length - maxHistory);
}

/**
 * Pop the most recently closed tab that is not currently open in `openTabs`.
 */
export function popClosedTab(
  closedStack: WorkspaceTab[],
  openTabs: WorkspaceTab[]
): { tab: WorkspaceTab | null; closedStack: WorkspaceTab[] } {
  if (closedStack.length === 0) {
    return { tab: null, closedStack: [] };
  }
  const openIds = new Set(openTabs.map((t) => t.id));
  const nextStack = [...closedStack];
  while (nextStack.length > 0) {
    const candidate = nextStack.pop()!;
    if (!openIds.has(candidate.id)) {
      return { tab: candidate, closedStack: nextStack };
    }
  }
  return { tab: null, closedStack: [] };
}

/**
 * Insert or move an item to the front of a bounded recently-viewed list by `id`.
 */
export function pushRecentItem<T extends { id: string }>(
  list: T[],
  item: T,
  max = 12
): T[] {
  const deduped = list.filter((x) => x.id !== item.id);
  return [item, ...deduped].slice(0, Math.max(1, max));
}
