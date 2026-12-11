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
