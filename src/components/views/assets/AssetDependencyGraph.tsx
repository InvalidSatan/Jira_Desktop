import React, { useMemo, useRef, useState } from 'react';
import { Maximize, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { AssetObject } from '../../../shared/types';

interface Props {
  objects: AssetObject[];
  allObjects: AssetObject[];
  selectedAssetId: string | null;
  onSelectAsset: (id: string) => void;
}

interface PositionedNode {
  obj: AssetObject;
  x: number;
  y: number;
}

const NODE_W = 200;
const NODE_H = 68;

function getTierRank(obj: AssetObject): number {
  const t = obj.objectTypeName.toLowerCase();
  if (t.includes('service') || t.includes('saas') || t.includes('app')) return 0;
  if (t.includes('edge') || t.includes('network') || t.includes('workstation') || t.includes('key')) return 1;
  if (t.includes('kubernetes') || t.includes('cluster') || t.includes('compute')) return 2;
  if (t.includes('database') || t.includes('cache')) return 3;
  return 4; // Data Centers
}

export const AssetDependencyGraph: React.FC<Props> = ({
  objects,
  allObjects,
  selectedAssetId,
  onSelectAsset,
}) => {
  const [zoom, setZoom] = useState(0.72);
  const [pan, setPan] = useState({ x: 14, y: 42 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [includeCrossSchema, setIncludeCrossSchema] = useState(true);
  const draggingRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  // Build visible node set (optionally including immediate 1-hop neighbors across schemas)
  const visibleNodes = useMemo(() => {
    const baseIds = new Set(objects.map((o) => o.id));
    if (!includeCrossSchema) return objects;

    const neighborIds = new Set<string>(baseIds);
    for (const obj of objects) {
      for (const ref of obj.references) {
        neighborIds.add(ref.targetObjectId);
      }
    }
    return allObjects.filter((o) => neighborIds.has(o.id));
  }, [objects, allObjects, includeCrossSchema]);

  const { positioned, edges, canvasWidth, canvasHeight } = useMemo(() => {
    const lanes = new Map<number, AssetObject[]>();
    for (const obj of visibleNodes) {
      const rank = getTierRank(obj);
      const arr = lanes.get(rank) ?? [];
      arr.push(obj);
      lanes.set(rank, arr);
    }

    const sortedRanks = Array.from(lanes.keys()).sort((a, b) => a - b);
    const colGap = 240;
    const rowGap = 90;
    const nodes: PositionedNode[] = [];
    let maxRows = 1;

    sortedRanks.forEach((rank, colIdx) => {
      const colItems = lanes.get(rank) ?? [];
      maxRows = Math.max(maxRows, colItems.length);
      colItems.forEach((obj, rowIdx) => {
        nodes.push({
          obj,
          x: 40 + colIdx * colGap,
          y: 40 + rowIdx * rowGap,
        });
      });
    });

    const nodeMap = new Map(nodes.map((n) => [n.obj.id, n]));
    const edgeList: Array<{
      id: string;
      from: PositionedNode;
      to: PositionedNode;
      label: string;
    }> = [];

    for (const node of nodes) {
      for (const ref of node.obj.references) {
        if (ref.direction !== 'outbound') continue;
        const target = nodeMap.get(ref.targetObjectId);
        if (target) {
          edgeList.push({
            id: `${node.obj.id}->${target.obj.id}-${ref.label}`,
            from: node,
            to: target,
            label: ref.label,
          });
        }
      }
    }

    return {
      positioned: nodes,
      edges: edgeList,
      canvasWidth: Math.max(920, sortedRanks.length * colGap + 120),
      canvasHeight: Math.max(540, maxRows * rowGap + 100),
    };
  }, [visibleNodes]);

  // Blast radius traversal from hovered or selected node
  const focusId = hoveredId ?? selectedAssetId;
  const connectedIds = useMemo(() => {
    if (!focusId) return null;
    const visited = new Set<string>([focusId]);
    const queue = [focusId];
    const objMap = new Map(visibleNodes.map((o) => [o.id, o]));

    while (queue.length > 0) {
      const curId = queue.shift()!;
      const cur = objMap.get(curId);
      if (!cur) continue;
      for (const ref of cur.references) {
        if (objMap.has(ref.targetObjectId) && !visited.has(ref.targetObjectId)) {
          visited.add(ref.targetObjectId);
          queue.push(ref.targetObjectId);
        }
      }
    }
    return visited;
  }, [focusId, visibleNodes]);

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest('[data-node="true"]')) return;
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - draggingRef.current.startX;
    const dy = e.clientY - draggingRef.current.startY;
    setPan({ x: draggingRef.current.origX + dx, y: draggingRef.current.origY + dy });
  };

  const handleMouseUp = () => {
    draggingRef.current = null;
  };

  const resetView = () => {
    setZoom(0.72);
    setPan({ x: 14, y: 42 });
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas select-none">
      {/* Top Graph Controls Overlay */}
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-strong bg-elevated/95 p-1 shadow-lg backdrop-blur">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.12).toFixed(2))))}
            title="Zoom in"
            className="rounded-lg p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <span className="px-1.5 font-mono text-[11px] text-txt-secondary tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.12).toFixed(2))))}
            title="Zoom out"
            className="rounded-lg p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Reset layout view"
            className="rounded-lg p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setIncludeCrossSchema((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium shadow-lg backdrop-blur transition-colors ${
            includeCrossSchema
              ? 'border-accent/50 bg-accent-subtle text-accent'
              : 'border-strong bg-elevated/95 text-txt-secondary'
          }`}
        >
          <Maximize className="h-3.5 w-3.5" />
          Cross-Schema Impact ({visibleNodes.length} nodes)
        </button>
      </div>

      {/* Legend */}
      <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-subtle bg-elevated/90 px-3 py-1.5 text-[11px] text-txt-secondary backdrop-blur">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400" /> Operational
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" /> Degraded / Blast Radius
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-400" /> Maintenance
        </span>
        <span className="text-txt-muted">· Drag canvas to pan · Click node to inspect</span>
      </div>

      <svg
        className="h-full w-full cursor-grab active:cursor-grabbing"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          setZoom((z) => Math.min(1.8, Math.max(0.45, Number((z + delta).toFixed(2)))));
        }}
      >
        <defs>
          <pattern id="cmdbGrid" width="28" height="28" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="rgba(148,163,184,0.14)" />
          </pattern>
          <marker
            id="arrowNormal"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="rgba(148,163,184,0.55)" />
          </marker>
          <marker
            id="arrowHighlight"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#3B82F6" />
          </marker>
          <marker
            id="arrowAlert"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#F43F5E" />
          </marker>
        </defs>

        <rect width="100%" height="100%" fill="url(#cmdbGrid)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Edges */}
          {edges.map((edge) => {
            const x1 = edge.from.x + NODE_W;
            const y1 = edge.from.y + NODE_H / 2;
            const x2 = edge.to.x;
            const y2 = edge.to.y + NODE_H / 2;
            const midX = (x1 + x2) / 2;
            const d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;

            const isFocused =
              !connectedIds ||
              (connectedIds.has(edge.from.obj.id) && connectedIds.has(edge.to.obj.id));
            const touchesDegraded =
              edge.from.obj.status === 'Degraded' || edge.to.obj.status === 'Degraded';

            const stroke =
              isFocused && touchesDegraded
                ? '#F43F5E'
                : isFocused && connectedIds
                ? '#3B82F6'
                : 'rgba(148,163,184,0.32)';

            const markerEnd =
              isFocused && touchesDegraded
                ? 'url(#arrowAlert)'
                : isFocused && connectedIds
                ? 'url(#arrowHighlight)'
                : 'url(#arrowNormal)';

            return (
              <g key={edge.id} style={{ opacity: isFocused ? 1 : 0.18 }}>
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isFocused && connectedIds ? 2 : 1.4}
                  strokeDasharray={touchesDegraded ? '5 3' : undefined}
                  markerEnd={markerEnd}
                />
                {isFocused && connectedIds && (
                  <text
                    x={midX}
                    y={(y1 + y2) / 2 - 6}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="Inter, sans-serif"
                  >
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Nodes */}
          {positioned.map(({ obj, x, y }) => {
            const isSelected = obj.id === selectedAssetId;
            const isFocused = !connectedIds || connectedIds.has(obj.id);
            const isDegraded = obj.status === 'Degraded';
            const isMaint = obj.status === 'Maintenance';

            const borderStroke = isSelected
              ? '#3B82F6'
              : isDegraded
              ? '#F43F5E'
              : isMaint
              ? '#F59E0B'
              : 'rgba(255,255,255,0.13)';

            const statusDot = isDegraded
              ? '#F43F5E'
              : isMaint
              ? '#F59E0B'
              : obj.status === 'Retired'
              ? '#64748B'
              : '#10B981';

            return (
              <g
                key={obj.id}
                data-node="true"
                transform={`translate(${x}, ${y})`}
                onClick={() => onSelectAsset(obj.id)}
                onMouseEnter={() => setHoveredId(obj.id)}
                onMouseLeave={() => setHoveredId(null)}
                style={{
                  cursor: 'pointer',
                  opacity: isFocused ? 1 : 0.28,
                  transition: 'opacity 150ms ease',
                }}
              >
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={12}
                  ry={12}
                  fill={isSelected ? '#1E293B' : '#151923'}
                  stroke={borderStroke}
                  strokeWidth={isSelected || isDegraded ? 2 : 1}
                />
                <circle cx={16} cy={20} r={4.5} fill={statusDot} />
                <text
                  x={28}
                  y={24}
                  fill="#60A5FA"
                  fontSize="11"
                  fontFamily="Cascadia Code, monospace"
                  fontWeight="600"
                >
                  {obj.objectKey}
                </text>
                {obj.connectedIssueKeys.length > 0 && (
                  <g transform={`translate(${NODE_W - 44}, 10)`}>
                    <rect
                      width={34}
                      height={18}
                      rx={9}
                      fill={isDegraded ? 'rgba(244,63,94,0.2)' : 'rgba(59,130,246,0.18)'}
                      stroke={isDegraded ? 'rgba(244,63,94,0.45)' : 'rgba(59,130,246,0.35)'}
                    />
                    <text
                      x={17}
                      y={12.5}
                      textAnchor="middle"
                      fill={isDegraded ? '#FDA4AF' : '#93C5FD'}
                      fontSize="10"
                      fontFamily="monospace"
                      fontWeight="600"
                    >
                      {obj.connectedIssueKeys.length} tk
                    </text>
                  </g>
                )}

                <text
                  x={14}
                  y={43}
                  fill="#F1F5F9"
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="Inter, Segoe UI, sans-serif"
                >
                  {obj.label.length > 22 ? `${obj.label.slice(0, 21)}…` : obj.label}
                </text>
                <text
                  x={14}
                  y={58}
                  fill="#94A3B8"
                  fontSize="10.5"
                  fontFamily="Inter, Segoe UI, sans-serif"
                >
                  {obj.objectTypeName}
                  {obj.criticality ? ` · ${obj.criticality}` : ''}
                </text>
              </g>
            );
          })}
        </g>

        <text x={canvasWidth} y={canvasHeight} fill="transparent">
          .
        </text>
      </svg>
    </div>
  );
};
