import { describe, expect, it } from 'vitest';
import type { AssetObject } from '../shared/types';
import {
  computeAssetGraphLayout,
  computeFitToScreenTransform,
  computeZoomToCursorTransform,
  filterAssetsByNeighborhood,
} from './assetGraphLayout';

function makeAsset(
  id: string,
  objectTypeName: string,
  schemaId = 'sch-1',
  references: AssetObject['references'] = []
): AssetObject {
  return {
    id,
    objectKey: `INF-${id}`,
    label: `Asset ${id}`,
    schemaId,
    objectTypeId: `ot-${objectTypeName.toLowerCase()}`,
    objectTypeName,
    status: 'Operational',
    attributes: [],
    references,
    connectedIssueKeys: [],
    updated: '2026-12-14T10:00:00.000Z',
  };
}

describe('assetGraphLayout neighborhood & multi-column topology helpers', () => {
  it('filters 1-hop and 2-hop neighborhoods across both outbound and inbound references', () => {
    const app = makeAsset('app', 'Service', 'sch-1', [
      { targetObjectId: 'k8s', label: 'Hosted On', direction: 'outbound' },
    ]);
    const k8s = makeAsset('k8s', 'Kubernetes Cluster', 'sch-1', [
      { targetObjectId: 'db', label: 'Reads From', direction: 'outbound' },
    ]);
    const db = makeAsset('db', 'Database', 'sch-2', [
      { targetObjectId: 'dc', label: 'Located In', direction: 'outbound' },
    ]);
    const dc = makeAsset('dc', 'Data Center', 'sch-2', []);
    const unrelated = makeAsset('other', 'Laptop', 'sch-1', []);

    const all = [app, k8s, db, dc, unrelated];

    // 1-hop from k8s includes app (via inbound on app->k8s) and db (via outbound k8s->db), excludes dc & unrelated
    const oneHop = filterAssetsByNeighborhood(all, all, 'k8s', '1-hop', true);
    expect(oneHop.map((o) => o.id).sort()).toEqual(['app', 'db', 'k8s']);

    // 2-hop from app reaches app -> k8s -> db, excludes dc (3 hops away)
    const twoHop = filterAssetsByNeighborhood([app, k8s, unrelated], all, 'app', '2-hop', true);
    expect(twoHop.map((o) => o.id).sort()).toEqual(['app', 'db', 'k8s']);

    // With includeCrossSchema = false, 2-hop from app skips db in sch-2 when base only has sch-1
    const sameSchemaTwoHop = filterAssetsByNeighborhood(
      [app, k8s, unrelated],
      all,
      'app',
      '2-hop',
      false
    );
    expect(sameSchemaTwoHop.map((o) => o.id).sort()).toEqual(['app', 'k8s']);
  });

  it('wraps dense tiers into multiple non-overlapping sub-columns', () => {
    const servers = Array.from({ length: 11 }, (_, idx) =>
      makeAsset(`srv-${idx + 1}`, 'Compute Server')
    );
    const db = makeAsset('db-1', 'Database');
    const layout = computeAssetGraphLayout([...servers, db], { maxRowsPerCol: 4 });

    const serverPositions = layout.positioned.filter((p) => p.obj.id.startsWith('srv-'));
    const distinctServerXs = Array.from(new Set(serverPositions.map((p) => p.x)));
    // 11 servers with max 4 per column -> 3 wrapped sub-columns
    expect(distinctServerXs).toHaveLength(3);

    // Every node has a unique (x, y) coordinate pair
    const coords = new Set(layout.positioned.map((p) => `${p.x}:${p.y}`));
    expect(coords.size).toBe(12);

    // Database tier sits cleanly to the right of the wrapped Compute sub-columns
    const dbNode = layout.positioned.find((p) => p.obj.id === 'db-1')!;
    expect(dbNode.x).toBeGreaterThan(Math.max(...distinctServerXs));
  });

  it('keeps the world point under cursor invariant during zoom-to-cursor', () => {
    const startPan = { x: 40, y: 80 };
    const startZoom = 0.8;
    const cursor = { x: 420, y: 260 };

    const worldBeforeX = (cursor.x - startPan.x) / startZoom;
    const worldBeforeY = (cursor.y - startPan.y) / startZoom;

    const next = computeZoomToCursorTransform(startPan, startZoom, cursor, 1.35);

    const worldAfterX = (cursor.x - next.pan.x) / next.zoom;
    const worldAfterY = (cursor.y - next.pan.y) / next.zoom;

    expect(worldAfterX).toBeCloseTo(worldBeforeX, 5);
    expect(worldAfterY).toBeCloseTo(worldBeforeY, 5);
  });

  it('computes fit-to-screen zoom and pan within viewport bounds', () => {
    const fit = computeFitToScreenTransform(
      { minX: 40, minY: 20, width: 1200, height: 600 },
      { width: 800, height: 500 },
      40
    );
    expect(fit.zoom).toBeGreaterThan(0.25);
    expect(fit.zoom).toBeLessThanOrEqual(1.15);
    expect(40 * fit.zoom + fit.pan.x).toBeGreaterThanOrEqual(39);
    expect((40 + 1200) * fit.zoom + fit.pan.x).toBeLessThanOrEqual(800 - 39);
  });
});
