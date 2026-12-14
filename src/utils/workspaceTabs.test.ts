import { describe, expect, it } from 'vitest';
import type { WorkspaceTab } from '../shared/types';
import {
  WORKSPACE_TAB_ID,
  closeAllWorkspaceTabs,
  closeOtherWorkspaceTabs,
  closeWorkspaceTab,
  cycleWorkspaceTab,
  makeAssetTabId,
  makeIssueTabId,
  makeViewTabId,
  popClosedTab,
  pushClosedTab,
  pushRecentItem,
  upsertWorkspaceTab,
} from './workspaceTabs';

const issueTab = (key: string, subtitle = `Summary for ${key}`): WorkspaceTab => ({
  id: makeIssueTabId(key),
  kind: 'issue',
  issueKey: key,
  title: key,
  subtitle,
});

const assetTab = (id: string, key = id): WorkspaceTab => ({
  id: makeAssetTabId(id),
  kind: 'asset',
  assetId: id,
  title: key,
  subtitle: `Asset ${key}`,
});

describe('workspaceTabs', () => {
  it('upserts tabs cleanly, deduplicating by id and updating metadata in place', () => {
    const first = upsertWorkspaceTab([], issueTab('ITSD-301', 'Initial summary'));
    expect(first.activeTabId).toBe('issue:ITSD-301');
    expect(first.tabs).toHaveLength(1);

    const second = upsertWorkspaceTab(first.tabs, assetTab('obj-109', 'INF-109'));
    expect(second.activeTabId).toBe('asset:obj-109');
    expect(second.tabs.map((t) => t.id)).toEqual(['issue:ITSD-301', 'asset:obj-109']);

    const third = upsertWorkspaceTab(second.tabs, issueTab('ITSD-301', 'Updated summary'));
    expect(third.activeTabId).toBe('issue:ITSD-301');
    expect(third.tabs).toHaveLength(2);
    expect(third.tabs[0]?.subtitle).toBe('Updated summary');
    expect(third.tabs[1]?.id).toBe('asset:obj-109');
  });

  it('picks adjacent neighbor or workspace root when closing tabs', () => {
    const tabs: WorkspaceTab[] = [
      issueTab('ITSD-301'),
      assetTab('obj-109', 'INF-109'),
      { id: makeViewTabId('assets'), kind: 'view', view: 'assets', title: 'Assets CMDB' },
    ];

    // Closing middle active tab selects right neighbor
    const closeMiddle = closeWorkspaceTab(tabs, 'asset:obj-109', 'asset:obj-109');
    expect(closeMiddle.tabs.map((t) => t.id)).toEqual(['issue:ITSD-301', 'view:assets']);
    expect(closeMiddle.activeTabId).toBe('view:assets');

    // Closing last active tab selects left neighbor
    const closeLast = closeWorkspaceTab(
      closeMiddle.tabs,
      closeMiddle.activeTabId,
      'view:assets'
    );
    expect(closeLast.tabs.map((t) => t.id)).toEqual(['issue:ITSD-301']);
    expect(closeLast.activeTabId).toBe('issue:ITSD-301');

    // Closing only active tab falls back to workspace root
    const closeOnly = closeWorkspaceTab(closeLast.tabs, closeLast.activeTabId, 'issue:ITSD-301');
    expect(closeOnly.tabs).toEqual([]);
    expect(closeOnly.activeTabId).toBe(WORKSPACE_TAB_ID);

    // Closing an inactive tab keeps the current active tab focused
    const closeInactive = closeWorkspaceTab(tabs, 'view:assets', 'issue:ITSD-301');
    expect(closeInactive.activeTabId).toBe('view:assets');
    expect(closeInactive.tabs).toHaveLength(2);

    // Attempting to close the pinned workspace root is a no-op
    const closeRoot = closeWorkspaceTab(tabs, WORKSPACE_TAB_ID, WORKSPACE_TAB_ID);
    expect(closeRoot.tabs).toEqual(tabs);
    expect(closeRoot.activeTabId).toBe(WORKSPACE_TAB_ID);
  });

  it('closes other tabs and closes all dynamic tabs', () => {
    const tabs: WorkspaceTab[] = [
      issueTab('ITSD-301'),
      assetTab('obj-109', 'INF-109'),
      issueTab('PLAT-103'),
    ];

    const keepAsset = closeOtherWorkspaceTabs(tabs, 'asset:obj-109');
    expect(keepAsset.tabs.map((t) => t.id)).toEqual(['asset:obj-109']);
    expect(keepAsset.activeTabId).toBe('asset:obj-109');

    const keepRoot = closeOtherWorkspaceTabs(tabs, WORKSPACE_TAB_ID);
    expect(keepRoot.tabs).toEqual([]);
    expect(keepRoot.activeTabId).toBe(WORKSPACE_TAB_ID);

    const closedAll = closeAllWorkspaceTabs();
    expect(closedAll.tabs).toEqual([]);
    expect(closedAll.activeTabId).toBe(WORKSPACE_TAB_ID);
  });

  it('cycles across workspace root and open tabs with wrap-around', () => {
    const tabs: WorkspaceTab[] = [issueTab('ITSD-301'), assetTab('obj-109', 'INF-109')];

    expect(cycleWorkspaceTab(tabs, WORKSPACE_TAB_ID, 1)).toBe('issue:ITSD-301');
    expect(cycleWorkspaceTab(tabs, 'issue:ITSD-301', 1)).toBe('asset:obj-109');
    expect(cycleWorkspaceTab(tabs, 'asset:obj-109', 1)).toBe(WORKSPACE_TAB_ID);

    expect(cycleWorkspaceTab(tabs, WORKSPACE_TAB_ID, -1)).toBe('asset:obj-109');
    expect(cycleWorkspaceTab(tabs, 'asset:obj-109', -1)).toBe('issue:ITSD-301');
    expect(cycleWorkspaceTab([], WORKSPACE_TAB_ID, 1)).toBe(WORKSPACE_TAB_ID);
  });

  it('tracks closed tab LIFO history, deduplicates, ignores already-open tabs, and bounds stack', () => {
    const t1 = issueTab('DEV-1');
    const t2 = issueTab('DEV-2');
    const t3 = assetTab('obj-1', 'SRV-1');

    let stack = pushClosedTab([], [t1, t2]);
    stack = pushClosedTab(stack, [t1, t3]);
    // t1 moved after t2, followed by t3
    expect(stack.map((t) => t.id)).toEqual(['DEV-2'.replace('DEV-2', 'issue:DEV-2'), 'issue:DEV-1', 'asset:obj-1']);

    // Skips asset:obj-1 if already open
    const popped = popClosedTab(stack, [t3]);
    expect(popped.tab?.id).toBe('issue:DEV-1');
    expect(popped.closedStack.map((t) => t.id)).toEqual(['issue:DEV-2']);

    // Ignores root workspace tab and caps history
    const oversized = pushClosedTab(
      [{ id: WORKSPACE_TAB_ID, kind: 'view', title: 'Workspace' }],
      [t1, t2, t3],
      2
    );
    expect(oversized.map((t) => t.id)).toEqual(['issue:DEV-2', 'asset:obj-1']);

    // Returns null when stack only contains currently open tabs
    expect(popClosedTab([t1], [t1])).toEqual({ tab: null, closedStack: [] });
  });

  it('deduplicates and caps recently viewed items with newest item first', () => {
    const a = { id: 'a', label: 'A' };
    const b = { id: 'b', label: 'B' };
    const c = { id: 'c', label: 'C' };

    let list = pushRecentItem([], a, 3);
    list = pushRecentItem(list, b, 3);
    list = pushRecentItem(list, a, 3);
    expect(list.map((x) => x.id)).toEqual(['a', 'b']);

    list = pushRecentItem(list, c, 2);
    expect(list.map((x) => x.id)).toEqual(['c', 'a']);
  });
});
