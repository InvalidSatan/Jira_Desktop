import type { AssetObject } from '../shared/types';

export const GRAPH_NODE_W = 200;
export const GRAPH_NODE_H = 68;
export const GRAPH_COL_GAP = 240;
export const GRAPH_ROW_GAP = 92;
export const GRAPH_MIN_ZOOM = 0.25;
export const GRAPH_MAX_ZOOM = 2.0;

export type GraphScopeMode = 'full' | '1-hop' | '2-hop';

export interface PositionedGraphNode {
  obj: AssetObject;
  x: number;
  y: number;
  tier: number;
  subCol: number;
}

export interface GraphEdge {
  id: string;
  from: PositionedGraphNode;
  to: PositionedGraphNode;
  label: string;
}

export interface GraphTierHeader {
  tier: number;
  label: string;
  x: number;
  y: number;
  width: number;
}

export interface GraphBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export function getAssetTierInfo(obj: AssetObject): { rank: number; label: string } {
  const t = obj.objectTypeName.toLowerCase();
  if (t.includes('service') || t.includes('saas') || t.includes('app') || t.includes('api')) {
    return { rank: 0, label: 'Applications & Services' };
  }
  if (
    t.includes('edge') ||
    t.includes('network') ||
    t.includes('firewall') ||
    t.includes('workstation') ||
    t.includes('laptop') ||
    t.includes('key')
  ) {
    return { rank: 1, label: 'Edge & Endpoints' };
  }
  if (
    t.includes('kubernetes') ||
    t.includes('cluster') ||
    t.includes('compute') ||
    t.includes('server') ||
    t.includes('vm') ||
    t.includes('host')
  ) {
    return { rank: 2, label: 'Compute & Hosts' };
  }
  if (
    t.includes('database') ||
    t.includes('postgres') ||
    t.includes('cache') ||
    t.includes('redis') ||
    t.includes('storage')
  ) {
    return { rank: 3, label: 'Data & Storage' };
  }
  return { rank: 4, label: 'Infrastructure & Other' };
}

export function filterAssetsByNeighborhood(
  objects: AssetObject[],
  allObjects: AssetObject[],
  selectedAssetId: string | null,
  scopeMode: GraphScopeMode,
  includeCrossSchema: boolean
): AssetObject[] {
  const mergedPoolMap = new Map<string, AssetObject>();
  for (const o of allObjects) mergedPoolMap.set(o.id, o);
  for (const o of objects) {
    if (!mergedPoolMap.has(o.id)) mergedPoolMap.set(o.id, o);
  }
  const pool = Array.from(mergedPoolMap.values());
  const baseIds = new Set(objects.map((o) => o.id));

  if ((scopeMode === '1-hop' || scopeMode === '2-hop') && selectedAssetId) {
    const root = mergedPoolMap.get(selectedAssetId);
    if (root) {
      const maxHops = scopeMode === '1-hop' ? 1 : 2;
      const adjacency = new Map<string, Set<string>>();
      const addLink = (a: string, b: string) => {
        if (!adjacency.has(a)) adjacency.set(a, new Set());
        adjacency.get(a)!.add(b);
      };

      for (const obj of pool) {
        for (const ref of obj.references) {
          addLink(obj.id, ref.targetObjectId);
          addLink(ref.targetObjectId, obj.id);
        }
      }

      const visited = new Set<string>([root.id]);
      const queue: Array<{ id: string; dist: number }> = [{ id: root.id, dist: 0 }];

      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.dist >= maxHops) continue;
        const neighbors = adjacency.get(cur.id);
        if (!neighbors) continue;
        for (const nId of neighbors) {
          if (visited.has(nId)) continue;
          const neighborObj = mergedPoolMap.get(nId);
          if (!neighborObj) continue;
          if (!includeCrossSchema && !baseIds.has(nId) && neighborObj.schemaId !== root.schemaId) {
            continue;
          }
          visited.add(nId);
          queue.push({ id: nId, dist: cur.dist + 1 });
        }
      }

      return pool.filter((o) => visited.has(o.id));
    }
  }

  if (!includeCrossSchema) return objects;

  const neighborIds = new Set<string>(baseIds);
  for (const obj of objects) {
    for (const ref of obj.references) {
      neighborIds.add(ref.targetObjectId);
    }
  }
  return pool.filter((o) => neighborIds.has(o.id));
}

export function computeAssetGraphLayout(
  nodes: AssetObject[],
  options?: { maxRowsPerCol?: number }
): {
  positioned: PositionedGraphNode[];
  edges: GraphEdge[];
  tierHeaders: GraphTierHeader[];
  bounds: GraphBounds;
} {
  if (nodes.length === 0) {
    return {
      positioned: [],
      edges: [],
      tierHeaders: [],
      bounds: { minX: 0, minY: 0, maxX: 600, maxY: 400, width: 600, height: 400 },
    };
  }

  const maxRows =
    options?.maxRowsPerCol ??
    Math.max(4, Math.min(7, Math.ceil(Math.sqrt(Math.max(1, nodes.length)))));

  const lanes = new Map<number, { label: string; items: AssetObject[] }>();
  for (const obj of nodes) {
    const info = getAssetTierInfo(obj);
    const existing = lanes.get(info.rank);
    if (existing) {
      existing.items.push(obj);
    } else {
      lanes.set(info.rank, { label: info.label, items: [obj] });
    }
  }

  const sortedRanks = Array.from(lanes.keys()).sort((a, b) => a - b);
  const positioned: PositionedGraphNode[] = [];
  const tierHeaders: GraphTierHeader[] = [];

  let currentCol = 0;
  for (const rank of sortedRanks) {
    const lane = lanes.get(rank)!;
    const items = lane.items;
    const subColCount = Math.max(1, Math.ceil(items.length / maxRows));
    const startX = 40 + currentCol * GRAPH_COL_GAP;

    items.forEach((obj, idx) => {
      const subCol = Math.floor(idx / maxRows);
      const row = idx % maxRows;
      positioned.push({
        obj,
        x: 40 + (currentCol + subCol) * GRAPH_COL_GAP,
        y: 52 + row * GRAPH_ROW_GAP,
        tier: rank,
        subCol,
      });
    });

    tierHeaders.push({
      tier: rank,
      label: lane.label,
      x: startX,
      y: 26,
      width: subColCount * GRAPH_NODE_W + Math.max(0, subColCount - 1) * (GRAPH_COL_GAP - GRAPH_NODE_W),
    });

    currentCol += subColCount;
  }

  const nodeMap = new Map(positioned.map((n) => [n.obj.id, n]));
  const edges: GraphEdge[] = [];
  const seenEdges = new Set<string>();

  for (const node of positioned) {
    for (const ref of node.obj.references) {
      const other = nodeMap.get(ref.targetObjectId);
      if (!other) continue;
      const from = ref.direction === 'inbound' ? other : node;
      const to = ref.direction === 'inbound' ? node : other;
      const dedupKey = `${from.obj.id}->${to.obj.id}::${ref.label.toLowerCase()}`;
      if (seenEdges.has(dedupKey)) continue;
      seenEdges.add(dedupKey);
      edges.push({
        id: `${from.obj.id}->${to.obj.id}-${ref.label}-${edges.length}`,
        from,
        to,
        label: ref.label,
      });
    }
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const n of positioned) {
    if (n.x < minX) minX = n.x;
    if (n.y - 34 < minY) minY = n.y - 34;
    if (n.x + GRAPH_NODE_W > maxX) maxX = n.x + GRAPH_NODE_W;
    if (n.y + GRAPH_NODE_H > maxY) maxY = n.y + GRAPH_NODE_H;
  }

  return {
    positioned,
    edges,
    tierHeaders,
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    },
  };
}

export function clampGraphZoom(zoom: number): number {
  return Math.min(GRAPH_MAX_ZOOM, Math.max(GRAPH_MIN_ZOOM, Number(zoom.toFixed(3))));
}

export function computeZoomToCursorTransform(
  currentPan: { x: number; y: number },
  currentZoom: number,
  cursor: { x: number; y: number },
  rawNextZoom: number
): { pan: { x: number; y: number }; zoom: number } {
  const safeCurrentZoom = Math.max(GRAPH_MIN_ZOOM, currentZoom);
  const nextZoom = clampGraphZoom(rawNextZoom);
  const worldX = (cursor.x - currentPan.x) / safeCurrentZoom;
  const worldY = (cursor.y - currentPan.y) / safeCurrentZoom;
  return {
    zoom: nextZoom,
    pan: {
      x: cursor.x - worldX * nextZoom,
      y: cursor.y - worldY * nextZoom,
    },
  };
}

export function computeFitToScreenTransform(
  bounds: Pick<GraphBounds, 'minX' | 'minY' | 'width' | 'height'>,
  viewport: { width: number; height: number },
  padding = 56
): { pan: { x: number; y: number }; zoom: number } {
  const safeW = Math.max(120, viewport.width - padding * 2);
  const safeH = Math.max(120, viewport.height - padding * 2);
  const scaleX = safeW / Math.max(1, bounds.width);
  const scaleY = safeH / Math.max(1, bounds.height);
  const zoom = Math.min(1.15, Math.max(GRAPH_MIN_ZOOM, Number(Math.min(scaleX, scaleY).toFixed(3))));

  return {
    zoom,
    pan: {
      x: (viewport.width - bounds.width * zoom) / 2 - bounds.minX * zoom,
      y: (viewport.height - bounds.height * zoom) / 2 - bounds.minY * zoom,
    },
  };
}
