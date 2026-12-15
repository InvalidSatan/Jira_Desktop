import type {
  AssetObject,
  AssetSchema,
  Issue,
  ServiceDesk,
  ServiceQueue,
  WorkspaceMode,
} from '../shared/types';
import { classifyAssetStatusTone } from './assetUtils';

export function formatCompactCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 10000) {
    const roundedTenths = Math.round(count / 100) / 10;
    return `${roundedTenths.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return count.toLocaleString();
}

export function computeMyWorkOpenCount(
  issues: Issue[],
  currentUserAccountId: string
): number {
  return issues.filter(
    (i) => i.assignee?.accountId === currentUserAccountId && i.status.category !== 'done'
  ).length;
}

export function computeServiceQueuesBadge(params: {
  issues: Issue[];
  serviceDesks: ServiceDesk[];
  queues: ServiceQueue[];
  workspaceMode: WorkspaceMode;
}): { count?: number; tone: 'default' | 'alert'; tooltip?: string } {
  const { issues, serviceDesks, queues, workspaceMode } = params;
  const sdKeys = new Set(serviceDesks.map((d) => d.projectKey));

  const isJsmIssue = (i: Issue): boolean =>
    sdKeys.has(i.projectKey) ||
    Boolean(i.serviceDeskId) ||
    (sdKeys.size === 0 && i.projectKey === 'ITSD');

  const openJsmIssues = issues.filter(
    (i) => isJsmIssue(i) && i.status.category !== 'done'
  );

  const urgentCount = openJsmIssues.filter(
    (i) =>
      i.approvals?.some((a) => a.finalDecision === 'pending') ||
      i.slas?.some((s) => s.ongoingCycle?.breached)
  ).length;

  if (urgentCount > 0) {
    return {
      count: urgentCount,
      tone: 'alert',
      tooltip: `${urgentCount} urgent JSM requests (breached SLA or pending approval)`,
    };
  }

  let openTotal = 0;
  if (queues.length > 0) {
    const desksToCount =
      serviceDesks.length > 0
        ? serviceDesks.map((d) =>
            queues.filter((q) => q.serviceDeskId === d.id)
          )
        : [queues];

    for (const deskQueues of desksToCount) {
      if (deskQueues.length === 0) continue;
      const allOpenQueue = deskQueues.find(
        (q) =>
          q.id === 'q-all' ||
          /\ball\s*open\b/i.test(q.name) ||
          /\bopen\s*(requests|tickets|issues)\b/i.test(q.name)
      );
      if (allOpenQueue) {
        openTotal += Math.max(0, Number(allOpenQueue.issueCount || 0));
      } else {
        openTotal += Math.max(
          0,
          ...deskQueues.map((q) => Math.max(0, Number(q.issueCount || 0)))
        );
      }
    }
  }

  if (queues.length === 0 || (openTotal === 0 && workspaceMode === 'demo')) {
    openTotal = openJsmIssues.length;
  }

  return {
    count: openTotal > 0 ? openTotal : undefined,
    tone: 'default',
    tooltip:
      openTotal > 0
        ? `${openTotal.toLocaleString()} open requests in Service Queues`
        : undefined,
  };
}

export function computeAssetsSidebarBadge(params: {
  assetSchemas: AssetSchema[];
  assetObjects: AssetObject[];
  assetsTotalCount: number;
  workspaceMode: WorkspaceMode;
}): { count?: number; degradedCount: number; tone: 'default'; tooltip?: string } {
  const { assetSchemas, assetObjects, assetsTotalCount, workspaceMode } = params;
  const degradedCount = assetObjects.filter(
    (a) => classifyAssetStatusTone(a.status, a.statusCategory) === 'degraded'
  ).length;

  let total = assetObjects.length;
  if (workspaceMode === 'live') {
    const schemaSum = assetSchemas.reduce(
      (sum, s) => sum + Math.max(0, Number(s.objectCount || 0)),
      0
    );
    total = schemaSum > 0 ? schemaSum : Math.max(assetsTotalCount, assetObjects.length);
  }

  const tooltip =
    total > 0
      ? degradedCount > 0
        ? `${total.toLocaleString()} total assets (${degradedCount} degraded)`
        : `${total.toLocaleString()} total assets`
      : undefined;

  return {
    count: total > 0 ? total : undefined,
    degradedCount,
    tone: 'default',
    tooltip,
  };
}

export function resolveAuthoritativeAssetScopeTotal(params: {
  workspaceMode: WorkspaceMode;
  isSearchActive: boolean;
  assetsTotalCount: number;
  displayedCount: number;
  selectedTypeObjectCount?: number;
  currentSchemaObjectCount?: number;
}): number {
  const {
    workspaceMode,
    isSearchActive,
    assetsTotalCount,
    displayedCount,
    selectedTypeObjectCount,
    currentSchemaObjectCount,
  } = params;

  if (workspaceMode !== 'live') {
    return displayedCount;
  }

  if (isSearchActive) {
    return Math.max(assetsTotalCount, displayedCount);
  }

  if (assetsTotalCount > 0) {
    return Math.max(assetsTotalCount, displayedCount);
  }

  const scopeFallback =
    selectedTypeObjectCount !== undefined
      ? selectedTypeObjectCount > 0
        ? selectedTypeObjectCount
        : displayedCount
      : currentSchemaObjectCount ?? 0;

  return Math.max(scopeFallback, displayedCount);
}
