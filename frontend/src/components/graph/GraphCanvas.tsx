import { useEffect, useRef, useState } from 'react';
import type { GraphNode, GraphEdge } from '../../types/graph';
import { getNodeColor } from '../../lib/graphConfig';
import { StaggeredMenu } from '../ui/StaggeredMenu';

interface SimNode {
  id: string;
  label: string;
  group: string;
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface SimEdge {
  from: SimNode;
  to: SimNode;
}

interface ContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  nodeId: string;
  nodeName: string;
  nodeLabel: string;
}

export interface GraphCanvasControls {
  zoomIn(): void;
  zoomOut(): void;
  fit(): void;
}

interface GraphCanvasProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  onNodeClick?: (nodeId: string) => void;
  onShowRelations?: (nodeId: string) => void;
  onBackgroundClick?: () => void;
  highlightedNodes?: Set<string>;
  centerNodeId?: string | null;
  controlsRef?: { current: GraphCanvasControls | null };
  className?: string;
}

interface CanvasApi {
  invalidate(): void;
  focus(nodeId: string): void;
}

// force layout tuning
const REPULSION = 15000;
const SPRING_LENGTH = 160;
const SPRING_STRENGTH = 0.02;
const CENTER_GRAVITY = 0.003;
const DAMPING = 0.55;
const MAX_VELOCITY = 10;
const BH_THETA = 0.9;

// rendering
const EDGE_COLOR = 'rgba(148, 163, 184, 0.4)';
const EDGE_COLOR_ACTIVE = '#64748B';
const EDGE_COLOR_DIMMED = 'rgba(203, 213, 225, 0.25)';
const NODE_COLOR_DIMMED = 'rgba(203, 213, 225, 0.35)';
const LABEL_COLOR = '#475569';
const ACCENT = '#F59E0B';
const LABEL_MIN_SCALE = 0.8;
const MAX_LABELS = 80;
const LABEL_FONT = '11px ui-sans-serif, system-ui, sans-serif';

// Barnes-Hut quadtree: O(n log n) repulsion so 1000+ nodes stay interactive.
class Quad {
  x: number;
  y: number;
  size: number;
  mass = 0;
  cx = 0;
  cy = 0;
  node: SimNode | null = null;
  children: Quad[] | null = null;

  constructor(x: number, y: number, size: number) {
    this.x = x;
    this.y = y;
    this.size = size;
  }

  contains(n: SimNode) {
    return n.x >= this.x && n.x < this.x + this.size && n.y >= this.y && n.y < this.y + this.size;
  }

  insert(n: SimNode) {
    if (!this.contains(n)) return;
    this.mass += 1;
    this.cx += (n.x - this.cx) / this.mass;
    this.cy += (n.y - this.cy) / this.mass;

    if (this.children) {
      for (const child of this.children) {
        if (child.contains(n)) {
          child.insert(n);
          return;
        }
      }
      return;
    }
    if (this.node === null) {
      this.node = n;
      return;
    }

    const half = this.size / 2;
    this.children = [
      new Quad(this.x, this.y, half),
      new Quad(this.x + half, this.y, half),
      new Quad(this.x, this.y + half, half),
      new Quad(this.x + half, this.y + half, half)
    ];
    const previous = this.node;
    this.node = null;
    for (const child of this.children) {
      if (child.contains(previous)) {
        child.insert(previous);
        break;
      }
    }
    for (const child of this.children) {
      if (child.contains(n)) {
        child.insert(n);
        return;
      }
    }
  }

  apply(n: SimNode, out: { fx: number; fy: number }) {
    if (this.mass === 0) return;
    const dx = this.cx - n.x;
    const dy = this.cy - n.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 1e-6) return;

    const holdsNode = this.contains(n);
    if (this.children && (holdsNode || (this.size * this.size) / d2 >= BH_THETA * BH_THETA)) {
      for (const child of this.children) child.apply(n, out);
      return;
    }
    if (!this.children && (this.node === n || this.node === null)) return;

    const distance = Math.sqrt(d2);
    const magnitude = REPULSION / Math.max(d2, 1);
    out.fx -= (dx / distance) * magnitude;
    out.fy -= (dy / distance) * magnitude;
  }
}

const radiusOf = (n: SimNode) => Math.min(10, 3 + Math.sqrt(n.degree) * 1.4);

export function GraphCanvas({ 
  nodes, 
  edges, 
  onNodeClick, 
  onShowRelations,
  onBackgroundClick,
  highlightedNodes,
  centerNodeId,
  controlsRef,
  className = '' 
}: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onNodeClickRef = useRef(onNodeClick);
  const onBackgroundClickRef = useRef(onBackgroundClick);
  const highlightedNodesRef = useRef(highlightedNodes);
  const centerNodeIdRef = useRef(centerNodeId);
  const apiRef = useRef<CanvasApi | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
    nodeId: '',
    nodeName: '',
    nodeLabel: ''
  });

  onNodeClickRef.current = onNodeClick;
  onBackgroundClickRef.current = onBackgroundClick;
  highlightedNodesRef.current = highlightedNodes;
  centerNodeIdRef.current = centerNodeId;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || nodes.length === 0) return;

    const ctx = canvas.getContext('2d');

    const simNodes: SimNode[] = nodes.map(node => ({
      id: String(node.id),
      label: node.properties.name || node.properties.title || String(node.id),
      group: node.label,
      degree: node.degree || 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0
    }));
    const byId = new Map(simNodes.map(n => [n.id, n]));
    const simEdges: SimEdge[] = [];
    const adjacency = new Map<string, Set<string>>();
    edges.forEach(edge => {
      const from = byId.get(String(edge.from));
      const to = byId.get(String(edge.to));
      if (!from || !to) return;
      simEdges.push({ from, to });
      if (!adjacency.has(from.id)) adjacency.set(from.id, new Set());
      if (!adjacency.has(to.id)) adjacency.set(to.id, new Set());
      adjacency.get(from.id)!.add(to.id);
      adjacency.get(to.id)!.add(from.id);
    });

    // Seed on a golden-angle spiral so the force layout starts spread out.
    const golden = Math.PI * (3 - Math.sqrt(5));
    simNodes.forEach((n, i) => {
      const r = 30 * Math.sqrt(i + 1);
      n.x = Math.cos(i * golden) * r;
      n.y = Math.sin(i * golden) * r;
    });

    let width = 0;
    let height = 0;
    let dpr = 1;
    const cam = { x: 0, y: 0, scale: 1 };
    let hoveredId: string | null = null;
    // Labels are the most expensive draw; skip them while panning/dragging.
    let interacting = false;

    const toScreenX = (x: number) => (x - cam.x) * cam.scale + width / 2;
    const toScreenY = (y: number) => (y - cam.y) * cam.scale + height / 2;
    const toWorldX = (px: number) => (px - width / 2) / cam.scale + cam.x;
    const toWorldY = (py: number) => (py - height / 2) / cam.scale + cam.y;

    const fitView = () => {
      if (!simNodes.length || width === 0 || height === 0) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of simNodes) {
        minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
        minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
      }
      const spanX = Math.max(maxX - minX, 1);
      const spanY = Math.max(maxY - minY, 1);
      cam.scale = Math.max(0.05, Math.min((width - 120) / spanX, (height - 120) / spanY, 2));
      cam.x = (minX + maxX) / 2;
      cam.y = (minY + maxY) / 2;
    };

    const step = (alpha: number) => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of simNodes) {
        minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
        minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
        n.vx = 0;
        n.vy = 0;
      }
      const span = Math.max(maxX - minX, maxY - minY, 1);
      const root = new Quad(minX - span * 0.01, minY - span * 0.01, span * 1.02);
      for (const n of simNodes) root.insert(n);

      const force = { fx: 0, fy: 0 };
      for (const n of simNodes) {
        force.fx = 0;
        force.fy = 0;
        root.apply(n, force);
        n.vx += (force.fx - n.x * CENTER_GRAVITY) * alpha;
        n.vy += (force.fy - n.y * CENTER_GRAVITY) * alpha;
      }

      for (const e of simEdges) {
        const dx = e.to.x - e.from.x;
        const dy = e.to.y - e.from.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - SPRING_LENGTH) * SPRING_STRENGTH * alpha;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        e.from.vx += fx;
        e.from.vy += fy;
        e.to.vx -= fx;
        e.to.vy -= fy;
      }

      for (const n of simNodes) {
        n.vx *= DAMPING;
        n.vy *= DAMPING;
        const speed = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
        if (speed > MAX_VELOCITY) {
          n.vx *= MAX_VELOCITY / speed;
          n.vy *= MAX_VELOCITY / speed;
        }
        n.x += n.vx;
        n.y += n.vy;
      }
    };

    const draw = () => {
      if (!ctx || width === 0 || height === 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const scale = cam.scale;
      const halfW = width / 2;
      const halfH = height / 2;
      const viewMinX = cam.x - halfW / scale;
      const viewMaxX = cam.x + halfW / scale;
      const viewMinY = cam.y - halfH / scale;
      const viewMaxY = cam.y + halfH / scale;
      const inView = (n: SimNode) => n.x >= viewMinX - 30 && n.x <= viewMaxX + 30 && n.y >= viewMinY - 30 && n.y <= viewMaxY + 30;

      const hovered = hoveredId;
      const neighbours = hovered ? adjacency.get(hovered) : undefined;
      const isActive = (id: string) => !!hovered && (id === hovered || !!neighbours?.has(id));

      // 选中节点后只展示它和它的邻居，其余节点完全隐藏
      const focusSet = highlightedNodesRef.current;
      const focusActive = !!focusSet && focusSet.size > 0;
      const isHidden = (id: string) => focusActive && !focusSet!.has(id);

      // 聚焦状态下忽略悬停淡化，保证已选状态不随鼠标移动变化
      const isDimmed = (id: string) => !focusActive && !!hovered && !isActive(id);

      // edges: normal, then active, then dimmed – each as one batched path
      ctx.lineWidth = 1;
      const edgePath = (predicate: (from: SimNode, to: SimNode) => boolean) => {
        ctx.beginPath();
        for (const e of simEdges) {
          if (isHidden(e.from.id) || isHidden(e.to.id)) continue;
          if (!inView(e.from) && !inView(e.to)) continue;
          if (!predicate(e.from, e.to)) continue;
          ctx.moveTo(toScreenX(e.from.x), toScreenY(e.from.y));
          ctx.lineTo(toScreenX(e.to.x), toScreenY(e.to.y));
        }
        ctx.stroke();
      };
      ctx.strokeStyle = EDGE_COLOR;
      edgePath((a, b) => !hovered || (!isDimmed(a.id) && !isDimmed(b.id) && !(isActive(a.id) && isActive(b.id))));
      if (hovered && !focusActive) {
        ctx.strokeStyle = EDGE_COLOR_ACTIVE;
        edgePath((a, b) => isActive(a.id) && isActive(b.id));
        ctx.strokeStyle = EDGE_COLOR_DIMMED;
        edgePath((a, b) => isDimmed(a.id) || isDimmed(b.id));
      }

      // nodes: bucket by fill color so each color is a single path + fill
      const buckets = new Map<string, Array<[number, number, number]>>();
      const dimmedNodes: Array<[number, number, number]> = [];
      for (const n of simNodes) {
        if (!inView(n) || isHidden(n.id)) continue;
        const r = Math.min(12, Math.max(1.5, radiusOf(n) * scale));
        const point: [number, number, number] = [toScreenX(n.x), toScreenY(n.y), r];
        if (hovered && isDimmed(n.id)) {
          dimmedNodes.push(point);
          continue;
        }
        const color = highlightedNodesRef.current?.has(n.id) ? ACCENT : getNodeColor(n.group);
        const bucket = buckets.get(color);
        if (bucket) bucket.push(point);
        else buckets.set(color, [point]);
      }
      for (const [color, points] of buckets) {
        ctx.fillStyle = color;
        ctx.beginPath();
        for (const [x, y, r] of points) {
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      if (dimmedNodes.length > 0) {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = NODE_COLOR_DIMMED;
        ctx.beginPath();
        for (const [x, y, r] of dimmedNodes) {
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (hovered && byId.has(hovered)) {
        const n = byId.get(hovered)!;
        const r = Math.min(12, Math.max(1.5, radiusOf(n) * scale)) + 2;
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(toScreenX(n.x), toScreenY(n.y), r, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (interacting) return;

      // labels: hovered/neighbours/highlighted always, everything else only
      // when zoomed in far enough; capped by priority to keep the frame cheap
      const candidates: Array<{ n: SimNode; priority: number }> = [];
      for (const n of simNodes) {
        if (!inView(n) || isHidden(n.id)) continue;
        if (hovered && isDimmed(n.id)) continue;
        const active = isActive(n.id) || !!highlightedNodesRef.current?.has(n.id);
        if (!active && scale < LABEL_MIN_SCALE) continue;
        candidates.push({ n, priority: (active ? 1e9 : 0) + n.degree });
      }
      candidates.sort((a, b) => b.priority - a.priority);
      ctx.font = LABEL_FONT;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = LABEL_COLOR;
      for (const { n } of candidates.slice(0, MAX_LABELS)) {
        const r = Math.min(12, Math.max(1.5, radiusOf(n) * scale));
        ctx.fillText(n.label, toScreenX(n.x) + r + 3, toScreenY(n.y));
      }
    };

    let frame = 0;
    const scheduleDraw = () => {
      if (frame || typeof requestAnimationFrame === 'undefined') return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (remaining > 0) {
          const iters = Math.min(itersPerFrame, remaining);
          for (let i = 0; i < iters; i++) {
            step(Math.max(0.05, remaining / totalIterations));
            remaining--;
          }
          if (remaining === 0 && !centerNodeIdRef.current) fitView();
        }
        draw();
        if (remaining > 0) scheduleDraw();
      });
    };

    const totalIterations = simNodes.length > 500 ? 220 : simNodes.length > 100 ? 300 : 400;
    const itersPerFrame = Math.max(1, Math.floor(20000 / Math.max(1, simNodes.length)));
    let remaining = totalIterations;

    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      width = container.clientWidth;
      height = container.clientHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      scheduleDraw();
    };

    const hitTest = (clientX: number, clientY: number): SimNode | null => {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const focus = highlightedNodesRef.current;
      const focusActive = !!focus && focus.size > 0;
      let best: SimNode | null = null;
      let bestDist = Infinity;
      for (const n of simNodes) {
        if (focusActive && !focus!.has(n.id)) continue;
        const dx = toScreenX(n.x) - px;
        const dy = toScreenY(n.y) - py;
        const d2 = dx * dx + dy * dy;
        const reach = Math.min(12, Math.max(1.5, radiusOf(n) * cam.scale)) + 4;
        if (d2 <= reach * reach && d2 < bestDist) {
          best = n;
          bestDist = d2;
        }
      }
      return best;
    };

    let pan: { startX: number; startY: number; camX: number; camY: number } | null = null;
    let dragNode: SimNode | null = null;
    let pointerStart = { x: 0, y: 0 };
    let moved = false;
    let reheated = false;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* not supported */ }
      pointerStart = { x: e.clientX, y: e.clientY };
      moved = false;
      reheated = false;
      interacting = true;
      const hit = hitTest(e.clientX, e.clientY);
      if (hit) {
        dragNode = hit;
      } else {
        pan = { startX: e.clientX, startY: e.clientY, camX: cam.x, camY: cam.y };
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) > 3) moved = true;
      if (dragNode) {
        // 只有真正拖动时才重加热布局，单纯点击不扰动视图
        if (moved && !reheated) {
          remaining = Math.max(remaining, 30);
          reheated = true;
        }
        const rect = canvas.getBoundingClientRect();
        dragNode.x = toWorldX(e.clientX - rect.left);
        dragNode.y = toWorldY(e.clientY - rect.top);
        dragNode.vx = 0;
        dragNode.vy = 0;
        scheduleDraw();
        return;
      }
      if (pan) {
        cam.x = pan.camX - (e.clientX - pan.startX) / cam.scale;
        cam.y = pan.camY - (e.clientY - pan.startY) / cam.scale;
        scheduleDraw();
        return;
      }
      const hit = hitTest(e.clientX, e.clientY);
      const id = hit ? hit.id : null;
      if (id !== hoveredId) {
        hoveredId = id;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
        scheduleDraw();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      try { canvas.releasePointerCapture(e.pointerId); } catch { /* not supported */ }
      if (!moved) {
        if (dragNode) onNodeClickRef.current?.(dragNode.id);
        else if (pan) onBackgroundClickRef.current?.();
      }
      dragNode = null;
      pan = null;
      interacting = false;
      scheduleDraw();
    };

    const onPointerLeave = () => {
      if (hoveredId) {
        hoveredId = null;
        scheduleDraw();
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left - width / 2;
      const my = e.clientY - rect.top - height / 2;
      const next = Math.min(8, Math.max(0.05, cam.scale * Math.exp(-e.deltaY * 0.0015)));
      cam.x += mx / cam.scale - mx / next;
      cam.y += my / cam.scale - my / next;
      cam.scale = next;
      scheduleDraw();
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const hit = hitTest(e.clientX, e.clientY);
      if (!hit) return;
      setContextMenu({
        visible: true,
        x: e.pageX,
        y: e.pageY,
        nodeId: hit.id,
        nodeName: hit.label,
        nodeLabel: hit.group
      });
    };

    const zoomBy = (factor: number) => {
      cam.scale = Math.min(8, Math.max(0.05, cam.scale * factor));
      scheduleDraw();
    };

    apiRef.current = {
      invalidate: scheduleDraw,
      focus: (nodeId: string) => {
        const n = byId.get(nodeId);
        if (!n) return;
        cam.x = n.x;
        cam.y = n.y;
        cam.scale = 1.5;
        scheduleDraw();
      }
    };
    if (controlsRef) {
      controlsRef.current = {
        zoomIn: () => zoomBy(1.2),
        zoomOut: () => zoomBy(1 / 1.2),
        fit: () => {
          fitView();
          scheduleDraw();
        }
      };
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);

    resize();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(container);
    } else {
      window.addEventListener('resize', resize);
    }
    scheduleDraw();

    return () => {
      apiRef.current = null;
      if (controlsRef) controlsRef.current = null;
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    };
  }, [nodes, edges]);

  useEffect(() => {
    apiRef.current?.invalidate();
  }, [highlightedNodes]);

  useEffect(() => {
    if (centerNodeId) apiRef.current?.focus(centerNodeId);
  }, [centerNodeId]);

  const handleCloseContextMenu = () => {
    setContextMenu(prev => ({ ...prev, visible: false }));
  };

  return (
    <>
      <div
        ref={containerRef}
        className={`relative w-full h-full overflow-hidden ${className}`}
        style={{ backgroundColor: '#FFFFFF' }}
      >
        <canvas
          ref={canvasRef}
          className="block w-full h-full touch-none select-none"
          style={{ cursor: 'grab' }}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>
      {contextMenu.visible && (
        <StaggeredMenu
          x={contextMenu.x}
          y={contextMenu.y}
          nodeId={contextMenu.nodeId}
          nodeName={contextMenu.nodeName}
          nodeLabel={contextMenu.nodeLabel}
          onShowRelations={onShowRelations || (() => {})}
          onClose={handleCloseContextMenu}
        />
      )}
    </>
  );
}
