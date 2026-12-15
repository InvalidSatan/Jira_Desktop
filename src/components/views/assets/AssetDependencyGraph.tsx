import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize, Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { AssetObject } from '../../../shared/types';
import {
  clampGraphZoom,
  computeAssetGraphLayout,
  computeFitToScreenTransform,
  computeZoomToCursorTransform,
  filterAssetsByNeighborhood,
  GRAPH_MAX_ZOOM,
  GRAPH_MIN_ZOOM,
  GRAPH_NODE_H,
  GRAPH_NODE_W,
  type GraphScopeMode,
} from '../../../utils/assetGraphLayout';
import { classifyAssetStatusTone } from '../../../utils/assetUtils';

interface Props {
  objects: AssetObject[];
  allObjects: AssetObject[];
  selectedAssetId: string | null;
  onSelectAsset: (id: string) => void;
}

export const AssetDependencyGraph: React.FC<Props> = ({
  objects,
  allObjects,
  selectedAssetId,
  onSelectAsset,
}) => {
  const [view, setView] = useState({ zoom: 0.72, pan: { x: 18, y: 46 } });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [includeCrossSchema, setIncludeCrossSchema] = useState(true);
  const [scopeMode, setScopeMode] = useState<GraphScopeMode>('full');

  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  const visibleNodes = useMemo(
    () =>
      filterAssetsByNeighborhood(
        objects,
        allObjects,
        selectedAssetId,
        scopeMode,
        includeCrossSchema
      ),
    [objects, allObjects, selectedAssetId, scopeMode, includeCrossSchema]
  );

  const { positioned, edges, tierHeaders, bounds } = useMemo(
    () => computeAssetGraphLayout(visibleNodes),
    [visibleNodes]
  );

  const handleFitToScreen = useCallback(() => {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    const viewport =
      rect && rect.width > 100 && rect.height > 100
        ? { width: rect.width, height: rect.height }
        : { width: 960, height: 600 };
    setView(computeFitToScreenTransform(bounds, viewport));
  }, [bounds]);

  // Fit graph neatly whenever neighborhood scope changes
  useEffect(() => {
    if (positioned.length === 0) return;
    handleFitToScreen();
  }, [scopeMode, positioned.length, handleFitToScreen]);

  // Attach non-passive native wheel listener for smooth zoom-to-cursor without page scroll interference
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const cursor = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setView((prev) => computeZoomToCursorTransform(prev.pan, prev.zoom, cursor, prev.zoom + delta));
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  // Blast radius traversal from hovered or selected node
  const focusId = hoveredId ?? selectedAssetId;
  const connectedIds = useMemo(() => {
    if (!focusId) return null;
    const objMap = new Map(visibleNodes.map((o) => [o.id, o]));
    if (!objMap.has(focusId)) return null;

    const adjacency = new Map<string, Set<string>>();
    const addAdj = (a: string, b: string) => {
      if (!adjacency.has(a)) adjacency.set(a, new Set());
      adjacency.get(a)!.add(b);
    };
    for (const o of visibleNodes) {
      for (const r of o.references) {
        if (objMap.has(r.targetObjectId)) {
          addAdj(o.id, r.targetObjectId);
          addAdj(r.targetObjectId, o.id);
        }
      }
    }

    const visited = new Set<string>([focusId]);
    const queue = [focusId];
    while (queue.length > 0) {
      const curId = queue.shift()!;
      const neighbors = adjacency.get(curId);
      if (!neighbors) continue;
      for (const nextId of neighbors) {
        if (!visited.has(nextId)) {
          visited.add(nextId);
          queue.push(nextId);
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
      origX: view.pan.x,
      origY: view.pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - draggingRef.current.startX;
    const dy = e.clientY - draggingRef.current.startY;
    const nextX = draggingRef.current.origX + dx;
    const nextY = draggingRef.current.origY + dy;
    setView((prev) => ({
      ...prev,
      pan: { x: nextX, y: nextY },
    }));
  };

  const handleMouseUp = () => {
    draggingRef.current = null;
  };

  const zoomCenter = (delta: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    const cursor = rect
      ? { x: rect.width / 2, y: rect.height / 2 }
      : { x: 480, y: 300 };
    setView((prev) => computeZoomToCursorTransform(prev.pan, prev.zoom, cursor, prev.zoom + delta));
  };

  const resetView = () => {
    setView({ zoom: clampGraphZoom(0.72), pan: { x: 18, y: 46 } });
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas select-none">
      {/* Top Graph Controls Overlay */}
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-strong bg-elevated/95 p-1 shadow-lg backdrop-blur">
          <button
            type="button"
            disabled={view.zoom >= GRAPH_MAX_ZOOM}
            onClick={() => zoomCenter(0.14)}
            title="Zoom in"
            className="rounded-lg p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary disabled:opacity-40"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <span className="px-1.5 font-mono text-[11px] text-txt-secondary tabular-nums">
            {Math.round(view.zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={view.zoom <= GRAPH_MIN_ZOOM}
            onClick={() => zoomCenter(-0.14)}
            title="Zoom out"
            className="rounded-lg p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary disabled:opacity-40"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitToScreen}
            title="Fit graph to screen"
            className="rounded-lg p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Reset zoom and pan"
            className="rounded-lg p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Neighborhood Scope Selector */}
        <div className="inline-flex rounded-xl border border-strong bg-elevated/95 p-0.5 text-[11px] shadow-lg backdrop-blur">
          {(
            [
              { id: 'full', label: 'Full Scope' },
              { id: '1-hop', label: '1-Hop Focus' },
              { id: '2-hop', label: '2-Hop Focus' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={opt.id !== 'full' && !selectedAssetId}
              onClick={() => setScopeMode(opt.id)}
              title={
                opt.id !== 'full' && !selectedAssetId
                  ? 'Select a node first to focus its neighborhood'
                  : opt.label
              }
              className={`rounded-lg px-2.5 py-1 font-medium transition-colors disabled:opacity-40 ${
                scopeMode === opt.id
                  ? 'bg-accent text-white'
                  : 'text-txt-secondary hover:text-txt-primary'
              }`}
            >
              {opt.label}
            </button>
          ))}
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
          Cross-Schema ({visibleNodes.length} nodes)
        </button>
      </div>

      {/* Legend */}
      <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-subtle bg-elevated/90 px-3 py-1.5 text-[11px] text-txt-secondary backdrop-blur">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Operational
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" /> Degraded / Blast Radius
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> Maintenance
        </span>
        <span className="text-txt-muted">· Drag to pan · Scroll to zoom · Click node to inspect</span>
      </div>

      <svg
        ref={svgRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <defs>
          <pattern id="cmdbGrid" width="28" height="28" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="var(--text-muted)" fillOpacity="0.22" />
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
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--text-muted)" fillOpacity="0.65" />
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
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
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

        <g transform={`translate(${view.pan.x}, ${view.pan.y}) scale(${view.zoom})`}>
          {/* Tier Column Labels */}
          {tierHeaders.map((hdr) => (
            <text
              key={`tier-${hdr.tier}`}
              x={hdr.x}
              y={hdr.y}
              fill="var(--text-muted)"
              fontSize="10.5"
              fontWeight="700"
              letterSpacing="0.06em"
              fontFamily="Inter, Segoe UI, sans-serif"
            >
              {hdr.label.toUpperCase()}
            </text>
          ))}

          {/* Edges */}
          {edges.map((edge) => {
            let d: string;
            let labelX: number;
            let labelY: number;

            if (edge.from.x < edge.to.x) {
              const x1 = edge.from.x + GRAPH_NODE_W;
              const y1 = edge.from.y + GRAPH_NODE_H / 2;
              const x2 = edge.to.x;
              const y2 = edge.to.y + GRAPH_NODE_H / 2;
              const midX = (x1 + x2) / 2;
              d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
              labelX = midX;
              labelY = (y1 + y2) / 2 - 6;
            } else if (edge.from.x === edge.to.x) {
              const x1 = edge.from.x + GRAPH_NODE_W;
              const y1 = edge.from.y + GRAPH_NODE_H / 2;
              const x2 = edge.to.x + GRAPH_NODE_W;
              const y2 = edge.to.y + GRAPH_NODE_H / 2;
              const arcX = x1 + 44;
              d = `M ${x1} ${y1} C ${arcX} ${y1}, ${arcX} ${y2}, ${x2} ${y2}`;
              labelX = arcX - 8;
              labelY = (y1 + y2) / 2 - 6;
            } else {
              const x1 = edge.from.x + GRAPH_NODE_W / 2;
              const y1 = edge.from.y;
              const x2 = edge.to.x + GRAPH_NODE_W / 2;
              const y2 = edge.to.y;
              const arcY = Math.min(y1, y2) - 42;
              d = `M ${x1} ${y1} C ${x1} ${arcY}, ${x2} ${arcY}, ${x2} ${y2}`;
              labelX = (x1 + x2) / 2;
              labelY = arcY - 4;
            }

            const isFocused =
              !connectedIds ||
              (connectedIds.has(edge.from.obj.id) && connectedIds.has(edge.to.obj.id));
            const touchesDegraded =
              classifyAssetStatusTone(edge.from.obj.status, edge.from.obj.statusCategory) ===
                'degraded' ||
              classifyAssetStatusTone(edge.to.obj.status, edge.to.obj.statusCategory) ===
                'degraded';

            const stroke =
              isFocused && touchesDegraded
                ? '#F43F5E'
                : isFocused && connectedIds
                ? 'var(--accent)'
                : 'var(--text-muted)';

            const markerEnd =
              isFocused && touchesDegraded
                ? 'url(#arrowAlert)'
                : isFocused && connectedIds
                ? 'url(#arrowHighlight)'
                : 'url(#arrowNormal)';

            return (
              <g key={edge.id} style={{ opacity: isFocused ? (connectedIds ? 1 : 0.65) : 0.16 }}>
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
                    x={labelX}
                    y={labelY}
                    textAnchor="middle"
                    fill="var(--text-secondary)"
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
            const tone = classifyAssetStatusTone(obj.status, obj.statusCategory);
            const isDegraded = tone === 'degraded';
            const isMaint = tone === 'maintenance';
            const isRetired = tone === 'retired';

            const borderStroke = isSelected
              ? 'var(--accent)'
              : isDegraded
              ? '#F43F5E'
              : isMaint
              ? '#F59E0B'
              : 'var(--border-strong)';

            const statusDot = isDegraded
              ? '#F43F5E'
              : isMaint
              ? '#F59E0B'
              : isRetired
              ? '#64748B'
              : tone === 'neutral'
              ? '#38BDF8'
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
                  width={GRAPH_NODE_W}
                  height={GRAPH_NODE_H}
                  rx={12}
                  ry={12}
                  fill={isSelected ? 'var(--bg-elevated)' : 'var(--bg-surface)'}
                  stroke={borderStroke}
                  strokeWidth={isSelected || isDegraded ? 2 : 1}
                />
                <circle cx={16} cy={20} r={4.5} fill={statusDot} />
                <text
                  x={28}
                  y={24}
                  fill="var(--accent)"
                  fontSize="11"
                  fontFamily="Cascadia Code, monospace"
                  fontWeight="600"
                >
                  {obj.objectKey}
                </text>
                {obj.connectedIssueKeys.length > 0 && (
                  <g transform={`translate(${GRAPH_NODE_W - 44}, 10)`}>
                    <rect
                      width={34}
                      height={18}
                      rx={9}
                      fill={isDegraded ? 'rgba(244,63,94,0.18)' : 'var(--accent-subtle)'}
                      stroke={isDegraded ? 'rgba(244,63,94,0.45)' : 'var(--accent)'}
                      strokeOpacity={isDegraded ? 1 : 0.45}
                    />
                    <text
                      x={17}
                      y={12.5}
                      textAnchor="middle"
                      fill={isDegraded ? '#F43F5E' : 'var(--accent)'}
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
                  fill="var(--text-primary)"
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="Inter, Segoe UI, sans-serif"
                >
                  {obj.label.length > 22 ? `${obj.label.slice(0, 21)}…` : obj.label}
                </text>
                <text
                  x={14}
                  y={58}
                  fill="var(--text-secondary)"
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

        <text x={bounds.maxX + 60} y={bounds.maxY + 60} fill="transparent">
          .
        </text>
      </svg>
    </div>
  );
};
