import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Compass,
  Focus,
  Maximize2,
  Minimize2,
  Move,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  BlastRadiusResponse,
  CallPathResponse,
  GraphLink,
  GraphNode,
  NodeRole,
  OnboardingPath,
} from '../types/repo';

interface NeuralGraphCanvasProps {
  nodes: GraphNode[];
  links: GraphLink[];
  selectedNodeId: string | null;
  activeRoleFilter: NodeRole | 'all';
  searchQuery: string;
  activeOnboardingPath: OnboardingPath | null;
  activeOnboardingStepIndex: number;
  blastRadius: BlastRadiusResponse | null;
  callPath: CallPathResponse | null;
  activeCallPathStepIndex: number;
  focusTrigger: { nodeId: string; nonce: number } | null;
  isDark?: boolean;
  onSelectNode: (node: GraphNode) => void;
  onClearOverlay?: () => void;
}

interface SimNode extends GraphNode, d3.SimulationNodeDatum {
  x: number;
  y: number;
  z: number;
  projX: number;
  projY: number;
  projZ: number;
  projScale: number;
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  source: SimNode | string;
  target: SimNode | string;
  kind: 'hierarchy' | 'import';
  weight: number;
}

const getRoleColors = (isDark: boolean): Record<NodeRole, string> => ({
  root: isDark ? '#F4F4F2' : '#111111',
  directory: isDark ? '#8F8F8A' : '#6B6B6B',
  entry: isDark ? '#4193F5' : '#0070E0',
  api: isDark ? '#22C55E' : '#15B042',
  core: isDark ? '#818CF8' : '#4F46E5',
  ui: isDark ? '#F59E0B' : '#D97706',
  config: isDark ? '#2DD4BF' : '#0D9488',
  docs: isDark ? '#A1A1AA' : '#52525B',
  test: isDark ? '#F97066' : '#D92D20',
  asset: isDark ? '#71717A' : '#8A8A8A',
});

const ROLE_LABELS: Record<NodeRole, string> = {
  root: 'Repository Root',
  directory: 'Directory',
  entry: 'Entry Point',
  api: 'API / Route',
  core: 'Core Module',
  ui: 'UI / View',
  config: 'Configuration',
  docs: 'Documentation',
  test: 'Test Spec',
  asset: 'Asset',
};

export function NeuralGraphCanvas({
  nodes,
  links,
  selectedNodeId,
  activeRoleFilter,
  searchQuery,
  activeOnboardingPath,
  activeOnboardingStepIndex,
  blastRadius,
  callPath,
  activeCallPathStepIndex,
  focusTrigger,
  isDark = false,
  onSelectNode,
  onClearOverlay,
}: NeuralGraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [is3DMode, setIs3DMode] = useState(true);
  const [interactionMode, setInteractionMode] = useState<'pan' | 'orbit'>('pan');
  const [isPhysicsPaused, setIsPhysicsPaused] = useState(false);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);
  const [angles, setAngles] = useState({ yaw: 0.34, pitch: -0.22 });
  const [zoomScale, setZoomScale] = useState(1);

  const roleColors = useMemo(() => getRoleColors(isDark), [isDark]);

  const anglesRef = useRef(angles);
  anglesRef.current = angles;

  const is3DRef = useRef(is3DMode);
  is3DRef.current = is3DMode;

  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const selectedIdRef = useRef(selectedNodeId);
  selectedIdRef.current = selectedNodeId;

  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const simNodesRef = useRef<SimNode[]>([]);
  const simLinksRef = useRef<SimLink[]>([]);
  const simulationRef = useRef<d3.Simulation<SimNode, SimLink> | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const zoomLevelRef = useRef(1);
  const renderPositionsRef = useRef<(() => void) | null>(null);

  const onboardingStepMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeOnboardingPath) return map;
    activeOnboardingPath.steps.forEach((step, idx) => {
      if (!map.has(step.filePath)) {
        map.set(step.filePath, idx + 1);
      }
    });
    return map;
  }, [activeOnboardingPath]);

  const activeOnboardingFile =
    activeOnboardingPath?.steps[activeOnboardingStepIndex]?.filePath ?? null;

  const blastLookup = useMemo(() => {
    const map = new Map<string, 'epicenter' | 'critical' | 'warning'>();
    if (!blastRadius) return map;
    for (const ep of blastRadius.epicenterPaths) {
      map.set(ep, 'epicenter');
    }
    for (const imp of blastRadius.impactedNodes) {
      if (!map.has(imp.filePath)) {
        map.set(imp.filePath, imp.severity);
      }
    }
    return map;
  }, [blastRadius]);

  const callPathStepMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!callPath) return map;
    callPath.steps.forEach((step, idx) => {
      if (!map.has(step.filePath)) {
        map.set(step.filePath, idx + 1);
      }
    });
    return map;
  }, [callPath]);

  const activeCallPathFile = callPath?.steps[activeCallPathStepIndex]?.filePath ?? null;

  const matchedNodeIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const set = new Set<string>();
    for (const n of nodes) {
      const roleMatch =
        activeRoleFilter === 'all' ||
        n.role === activeRoleFilter ||
        n.role === 'root' ||
        (activeRoleFilter !== 'directory' && n.role === 'directory');
      const queryMatch =
        !q || n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q);
      if (roleMatch && queryMatch) {
        set.add(n.id);
      }
    }
    return set;
  }, [nodes, activeRoleFilter, searchQuery]);

  // Build D3 force simulation whenever graph nodes/links change
  useEffect(() => {
    const svgEl = svgRef.current;
    const containerEl = containerRef.current;
    if (!svgEl || !containerEl || nodes.length === 0) return;

    const width = containerEl.clientWidth || 960;
    const height = containerEl.clientHeight || 680;
    const cx = width / 2;
    const cy = height / 2;
    const dark = isDarkRef.current;
    const colors = getRoleColors(dark);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const defs = svg.append('defs');

    defs
      .append('marker')
      .attr('id', 'import-arrow')
      .attr('viewBox', '0 -4 8 8')
      .attr('refX', 12)
      .attr('refY', 0)
      .attr('markerWidth', 5)
      .attr('markerHeight', 5)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-3.5L7,0L0,3.5')
      .attr('fill', dark ? 'rgba(65, 147, 245, 0.72)' : 'rgba(0, 112, 224, 0.68)');

    const rootGroup = svg.append('g').attr('class', 'graph-viewport');

    // Architectural blueprint spatial rings & crosshairs around center
    const ringsGroup = rootGroup.append('g').attr('class', 'spatial-rings').attr('pointer-events', 'none');
    [140, 270, 400].forEach((radius) => {
      ringsGroup
        .append('circle')
        .attr('class', 'spatial-ring')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', radius)
        .attr('fill', 'none')
        .attr('stroke', dark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(17, 17, 17, 0.07)')
        .attr('stroke-dasharray', '3 5');
    });

    // Subtle blueprint crosshair at center
    ringsGroup
      .append('path')
      .attr('class', 'spatial-crosshair')
      .attr('d', `M${cx - 10},${cy} H${cx + 10} M${cx},${cy - 10} V${cy + 10}`)
      .attr('stroke', dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(17, 17, 17, 0.12)')
      .attr('stroke-width', 1);

    const edgesGroup = rootGroup.append('g').attr('class', 'neural-edges');
    const blastArcsGroup = rootGroup.append('g').attr('class', 'blast-arcs').attr('pointer-events', 'none');
    const onboardingPathGroup = rootGroup.append('g').attr('class', 'onboarding-trail').attr('pointer-events', 'none');
    const callPathGroup = rootGroup.append('g').attr('class', 'call-trail').attr('pointer-events', 'none');
    const nodesGroup = rootGroup.append('g').attr('class', 'neural-nodes');

    const simNodes: SimNode[] = nodes.map((n) => {
      const angle = (Math.abs(n.path.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % 360) * (Math.PI / 180);
      const r = n.role === 'root' ? 0 : 60 + n.depth * 55;
      return {
        ...n,
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r,
        z: n.zLayer * 190,
        projX: cx,
        projY: cy,
        projZ: 0,
        projScale: 1,
      };
    });

    const nodeById = new Map(simNodes.map((n) => [n.id, n]));
    const simLinks: SimLink[] = links
      .filter((l) => nodeById.has(l.source) && nodeById.has(l.target))
      .map((l) => ({
        source: l.source,
        target: l.target,
        kind: l.kind,
        weight: l.weight,
      }));

    simNodesRef.current = simNodes;
    simLinksRef.current = simLinks;

    const nodeRadius = (d: SimNode): number => {
      if (d.role === 'root') return 14;
      if (d.role === 'directory') return 6 + Math.min(5, Math.sqrt(d.size));
      const base = d.role === 'entry' ? 8.5 : 5.5;
      return base + Math.min(5.5, d.degree * 0.75);
    };

    const linkSelection = edgesGroup
      .selectAll<SVGPathElement, SimLink>('path')
      .data(simLinks)
      .join('path')
      .attr('fill', 'none')
      .attr('stroke-linecap', 'round')
      .attr('stroke', (d) =>
        d.kind === 'import'
          ? dark
            ? 'rgba(65, 147, 245, 0.36)'
            : 'rgba(0, 112, 224, 0.34)'
          : dark
          ? 'rgba(255, 255, 255, 0.14)'
          : 'rgba(17, 17, 17, 0.14)'
      )
      .attr('stroke-width', (d) => (d.kind === 'import' ? 1.35 : 0.9))
      .attr('stroke-dasharray', (d) => (d.kind === 'import' ? '4 3' : 'none'))
      .attr('marker-end', (d) => (d.kind === 'import' ? 'url(#import-arrow)' : null));

    const nodeSelection = nodesGroup
      .selectAll<SVGGElement, SimNode>('g.node-item')
      .data(simNodes, (d) => d.id)
      .join('g')
      .attr('class', 'node-item')
      .style('cursor', 'pointer');

    // Outer selection / halo ring
    nodeSelection
      .append('circle')
      .attr('class', 'node-halo')
      .attr('r', (d) => nodeRadius(d) + 5)
      .attr('fill', 'none')
      .attr('stroke', 'transparent')
      .attr('stroke-width', 1.75);

    // Primary neuron body
    nodeSelection
      .append('circle')
      .attr('class', 'node-core')
      .attr('r', (d) => nodeRadius(d))
      .attr('fill', (d) =>
        d.role === 'directory' ? (dark ? '#111113' : '#FAFAFA') : colors[d.role]
      )
      .attr('fill-opacity', 0.96)
      .attr('stroke', (d) =>
        d.role === 'directory'
          ? colors.directory
          : dark
          ? 'rgba(10, 10, 11, 0.9)'
          : '#FFFFFF'
      )
      .attr('stroke-width', (d) => (d.role === 'directory' ? 1.6 : 1.5));

    // Step / alert badge inside node when active in a trace or path
    nodeSelection
      .append('text')
      .attr('class', 'node-step-num')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('font-family', 'Geist Mono, ui-monospace, monospace')
      .attr('font-size', '9px')
      .attr('font-weight', '600')
      .attr('fill', '#FFFFFF')
      .attr('pointer-events', 'none')
      .text('');

    // Crisp node label with canvas-colored paint-order halo for AA readability
    nodeSelection
      .append('text')
      .attr('class', 'node-label')
      .attr('x', (d) => nodeRadius(d) + 6)
      .attr('dy', '0.32em')
      .attr('font-family', 'Geist Mono, ui-monospace, monospace')
      .attr('font-size', (d) => (d.role === 'root' ? '12px' : '10.5px'))
      .attr('font-weight', (d) => (d.role === 'root' || d.role === 'entry' ? '600' : '500'))
      .attr('fill', dark ? '#F4F4F2' : '#111111')
      .attr('stroke', dark ? '#0A0A0B' : '#FFFFFF')
      .attr('stroke-width', 3)
      .attr('paint-order', 'stroke')
      .attr('pointer-events', 'none')
      .text((d) => d.name);

    const projectAllNodes = () => {
      const { yaw, pitch } = anglesRef.current;
      const use3D = is3DRef.current;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      const fov = 760;

      for (const n of simNodes) {
        if (!use3D) {
          n.projX = n.x;
          n.projY = n.y;
          n.projZ = 0;
          n.projScale = 1;
          continue;
        }
        const dx = n.x - cx;
        const dy = n.y - cy;
        const dz = n.z;

        const x1 = dx * cosY - dz * sinY;
        const z1 = dx * sinY + dz * cosY;
        const y2 = dy * cosP - z1 * sinP;
        const z2 = dy * sinP + z1 * cosP;

        const scale = fov / Math.max(240, fov - z2);
        n.projX = cx + x1 * scale;
        n.projY = cy + y2 * scale;
        n.projZ = z2;
        n.projScale = scale;
      }

      nodeSelection.sort((a, b) => a.projZ - b.projZ);

      nodeSelection.attr(
        'transform',
        (d) => `translate(${d.projX.toFixed(2)}, ${d.projY.toFixed(2)}) scale(${d.projScale.toFixed(3)})`
      );

      linkSelection.attr('d', (d) => {
        const s = d.source as SimNode;
        const t = d.target as SimNode;
        if (d.kind === 'import') {
          const mx = (s.projX + t.projX) / 2;
          const my = (s.projY + t.projY) / 2;
          const dx = t.projX - s.projX;
          const dy = t.projY - s.projY;
          const cxCtrl = mx - dy * 0.14;
          const cyCtrl = my + dx * 0.14;
          return `M${s.projX.toFixed(1)},${s.projY.toFixed(1)} Q${cxCtrl.toFixed(1)},${cyCtrl.toFixed(1)} ${t.projX.toFixed(1)},${t.projY.toFixed(1)}`;
        }
        return `M${s.projX.toFixed(1)},${s.projY.toFixed(1)} L${t.projX.toFixed(1)},${t.projY.toFixed(1)}`;
      });

      onboardingPathGroup.selectAll<SVGPathElement, SimNode[]>('path.trail-line').attr('d', (pts) => {
        if (pts.length < 2) return '';
        let pathStr = `M${pts[0].projX.toFixed(1)},${pts[0].projY.toFixed(1)}`;
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const mx = (prev.projX + curr.projX) / 2;
          const my = (prev.projY + curr.projY) / 2;
          const dx = curr.projX - prev.projX;
          const dy = curr.projY - prev.projY;
          pathStr += ` Q${(mx - dy * 0.18).toFixed(1)},${(my + dx * 0.18).toFixed(1)} ${curr.projX.toFixed(1)},${curr.projY.toFixed(1)}`;
        }
        return pathStr;
      });

      blastArcsGroup
        .selectAll<SVGPathElement, { s: SimNode; t: SimNode; severity: 'critical' | 'warning' }>('path.blast-arc')
        .attr('d', (item) => {
          const mx = (item.s.projX + item.t.projX) / 2;
          const my = (item.s.projY + item.t.projY) / 2;
          const dx = item.t.projX - item.s.projX;
          const dy = item.t.projY - item.s.projY;
          return `M${item.s.projX.toFixed(1)},${item.s.projY.toFixed(1)} Q${(mx - dy * 0.16).toFixed(1)},${(my + dx * 0.16).toFixed(1)} ${item.t.projX.toFixed(1)},${item.t.projY.toFixed(1)}`;
        });

      callPathGroup.selectAll<SVGPathElement, SimNode[]>('path.call-line').attr('d', (pts) => {
        if (pts.length < 2) return '';
        let pathStr = `M${pts[0].projX.toFixed(1)},${pts[0].projY.toFixed(1)}`;
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const mx = (prev.projX + curr.projX) / 2;
          const my = (prev.projY + curr.projY) / 2;
          const dx = curr.projX - prev.projX;
          const dy = curr.projY - prev.projY;
          pathStr += ` Q${(mx - dy * 0.2).toFixed(1)},${(my + dx * 0.2).toFixed(1)} ${curr.projX.toFixed(1)},${curr.projY.toFixed(1)}`;
        }
        return pathStr;
      });
    };

    renderPositionsRef.current = projectAllNodes;

    const simulation = d3
      .forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance((d) => {
            if (d.kind === 'import') return 115;
            const sId = typeof d.source === 'string' ? d.source : d.source.id;
            return sId === '__root__' ? 95 : 52;
          })
          .strength((d) => (d.kind === 'import' ? 0.25 : 0.72))
      )
      .force(
        'charge',
        d3.forceManyBody<SimNode>().strength((d) => (d.role === 'root' ? -520 : d.role === 'directory' ? -240 : -135))
      )
      .force('center', d3.forceCenter(cx, cy))
      .force('x', d3.forceX<SimNode>(cx).strength(0.04))
      .force('y', d3.forceY<SimNode>(cy).strength(0.04))
      .force(
        'collide',
        d3.forceCollide<SimNode>().radius((d) => nodeRadius(d) + 10)
      )
      .alphaDecay(0.028)
      .on('tick', projectAllNodes);

    simulationRef.current = simulation;

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.25, 4.5])
      .filter((event) => {
        if (event.type === 'wheel') return true;
        if (event.shiftKey) return false;
        return !containerEl.dataset.orbitMode || containerEl.dataset.orbitMode !== 'true';
      })
      .on('zoom', (event) => {
        rootGroup.attr('transform', event.transform.toString());
        zoomLevelRef.current = event.transform.k;
        setZoomScale(Number(event.transform.k.toFixed(2)));
        nodeSelection.selectAll<SVGTextElement, SimNode>('text.node-label').style('opacity', (d) => {
          if (d.id === selectedIdRef.current || d.role === 'root' || d.role === 'entry' || (d.role === 'directory' && d.depth <= 1)) {
            return '1';
          }
          if (event.transform.k > 1.35) return '0.94';
          if (event.transform.k > 0.95 && d.degree >= 3) return '0.82';
          return '0';
        });
      });

    svg.call(zoomBehavior);
    zoomBehaviorRef.current = zoomBehavior;

    const dragBehavior = d3
      .drag<SVGGElement, SimNode>()
      .on('start', (event, d) => {
        event.sourceEvent.stopPropagation();
        if (!event.active) simulation.alphaTarget(0.25).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });

    nodeSelection.call(dragBehavior);

    nodeSelection
      .on('click', (event, d) => {
        event.stopPropagation();
        onSelectNodeRef.current(d);
      })
      .on('mouseenter', (_event, d) => {
        setHoveredNode(d);
      })
      .on('mouseleave', () => {
        setHoveredNode(null);
      });

    svg.call(zoomBehavior.transform, d3.zoomIdentity.translate(0, 0).scale(0.95));

    return () => {
      simulation.stop();
    };
  }, [nodes, links]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.dataset.orbitMode = interactionMode === 'orbit' ? 'true' : 'false';
    }
  }, [interactionMode]);

  useEffect(() => {
    const sim = simulationRef.current;
    if (!sim) return;
    if (isPhysicsPaused) {
      sim.stop();
    } else {
      sim.alpha(0.18).restart();
    }
  }, [isPhysicsPaused]);

  useEffect(() => {
    if (!autoOrbit || !is3DMode) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    const tick = () => {
      setAngles((prev) => ({
        yaw: prev.yaw + 0.0045,
        pitch: prev.pitch,
      }));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [autoOrbit, is3DMode]);

  useEffect(() => {
    renderPositionsRef.current?.();
  }, [angles, is3DMode]);

  // Highlight selected node, theme colors, filters, blast-radius, call-path trace, and onboarding trajectory
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);
    const colors = getRoleColors(isDark);

    const connectedToSelected = new Set<string>();
    if (selectedNodeId) {
      connectedToSelected.add(selectedNodeId);
      for (const l of simLinksRef.current) {
        const sId = typeof l.source === 'string' ? l.source : l.source.id;
        const tId = typeof l.target === 'string' ? l.target : l.target.id;
        if (sId === selectedNodeId) connectedToSelected.add(tId);
        if (tId === selectedNodeId) connectedToSelected.add(sId);
      }
    }

    const hasBlast = Boolean(blastRadius && blastLookup.size > 0);
    const hasCallPath = Boolean(callPath && callPathStepMap.size > 0);
    const hasActiveFilter = activeRoleFilter !== 'all' || searchQuery.trim().length > 0;

    svg
      .selectAll<SVGCircleElement, unknown>('circle.spatial-ring')
      .attr('stroke', isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(17, 17, 17, 0.07)');

    svg
      .selectAll<SVGPathElement, unknown>('path.spatial-crosshair')
      .attr('stroke', isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(17, 17, 17, 0.12)');

    svg
      .selectAll<SVGPathElement, unknown>('#import-arrow path')
      .attr('fill', isDark ? 'rgba(65, 147, 245, 0.72)' : 'rgba(0, 112, 224, 0.68)');

    svg
      .selectAll<SVGGElement, SimNode>('g.node-item')
      .transition()
      .duration(160)
      .style('opacity', (d) => {
        if (hasBlast) {
          return blastLookup.has(d.id) ? '1' : '0.16';
        }
        if (hasCallPath) {
          return callPathStepMap.has(d.id) ? '1' : '0.16';
        }
        if (selectedNodeId) {
          if (connectedToSelected.has(d.id)) return '1';
          if (onboardingStepMap.has(d.id)) return '0.92';
          return '0.2';
        }
        if (hasActiveFilter) {
          return matchedNodeIds.has(d.id) ? '1' : '0.14';
        }
        if (is3DMode) {
          const depthAlpha = 0.58 + Math.max(0, Math.min(0.42, (d.projZ + 180) / 400));
          return depthAlpha.toFixed(2);
        }
        return '1';
      });

    svg
      .selectAll<SVGCircleElement, SimNode>('circle.node-halo')
      .attr('stroke', (d) => {
        if (hasBlast) {
          const bStatus = blastLookup.get(d.id);
          if (bStatus === 'epicenter' || bStatus === 'critical') return '#D92D20';
          if (bStatus === 'warning') return '#D97706';
          return 'transparent';
        }
        if (hasCallPath) {
          if (d.id === activeCallPathFile) return isDark ? '#F4F4F2' : '#111111';
          if (callPathStepMap.has(d.id)) return isDark ? '#4193F5' : '#0070E0';
          return 'transparent';
        }
        if (d.id === selectedNodeId) return isDark ? '#4193F5' : '#0070E0';
        if (d.id === activeOnboardingFile) return '#D97706';
        if (onboardingStepMap.has(d.id)) return 'rgba(217, 119, 6, 0.55)';
        return 'transparent';
      })
      .attr('stroke-width', (d) => {
        if (hasBlast && blastLookup.has(d.id)) return blastLookup.get(d.id) === 'epicenter' ? 2.8 : 2;
        if (hasCallPath && callPathStepMap.has(d.id)) return d.id === activeCallPathFile ? 2.6 : 1.8;
        return d.id === selectedNodeId || d.id === activeOnboardingFile ? 2.2 : 1.5;
      });

    svg
      .selectAll<SVGCircleElement, SimNode>('circle.node-core')
      .attr('fill', (d) => {
        if (hasBlast) {
          const bStatus = blastLookup.get(d.id);
          if (bStatus === 'epicenter' || bStatus === 'critical') return '#D92D20';
          if (bStatus === 'warning') return '#D97706';
        }
        if (hasCallPath && callPathStepMap.has(d.id)) {
          return d.id === activeCallPathFile ? (isDark ? '#4193F5' : '#0070E0') : isDark ? '#2563EB' : '#005FC2';
        }
        return d.role === 'directory' ? (isDark ? '#111113' : '#FAFAFA') : colors[d.role];
      })
      .attr('stroke', (d) => {
        if (d.role === 'directory' && !(hasBlast && blastLookup.has(d.id)) && !(hasCallPath && callPathStepMap.has(d.id))) {
          return colors.directory;
        }
        return isDark ? '#0A0A0B' : '#FFFFFF';
      });

    svg
      .selectAll<SVGTextElement, SimNode>('text.node-step-num')
      .attr('fill', (d) => {
        if (!hasBlast && !hasCallPath && d.role === 'root' && isDark) return '#0A0A0B';
        return '#FFFFFF';
      })
      .text((d) => {
        if (hasCallPath) {
          const cNum = callPathStepMap.get(d.id);
          return cNum ? String(cNum) : '';
        }
        if (hasBlast) {
          return blastLookup.get(d.id) === 'epicenter' ? '!' : '';
        }
        const stepNum = onboardingStepMap.get(d.id);
        return stepNum ? String(stepNum) : '';
      });

    svg
      .selectAll<SVGTextElement, SimNode>('text.node-label')
      .attr('fill', isDark ? '#F4F4F2' : '#111111')
      .attr('stroke', isDark ? '#0A0A0B' : '#FFFFFF')
      .style('opacity', (d) => {
        if (hasBlast && blastLookup.has(d.id)) return '1';
        if (hasCallPath && callPathStepMap.has(d.id)) return '1';
        if (
          d.id === selectedNodeId ||
          d.id === activeOnboardingFile ||
          onboardingStepMap.has(d.id) ||
          d.role === 'root' ||
          d.role === 'entry' ||
          (d.role === 'directory' && d.depth <= 1)
        ) {
          return '1';
        }
        if (searchQuery.trim() && matchedNodeIds.has(d.id)) return '1';
        if (selectedNodeId && connectedToSelected.has(d.id)) return '0.96';
        if (zoomLevelRef.current > 1.35) return '0.92';
        return '0';
      });

    svg
      .selectAll<SVGPathElement, SimLink>('g.neural-edges path')
      .attr('stroke', (d) => {
        const sId = typeof d.source === 'string' ? d.source : d.source.id;
        const tId = typeof d.target === 'string' ? d.target : d.target.id;
        if (hasBlast) {
          const sBlast = blastLookup.get(sId);
          const tBlast = blastLookup.get(tId);
          if (sBlast && tBlast) {
            return sBlast === 'critical' || tBlast === 'critical' || sBlast === 'epicenter' || tBlast === 'epicenter'
              ? 'rgba(217, 45, 32, 0.85)'
              : 'rgba(217, 119, 6, 0.78)';
          }
          return isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(17, 17, 17, 0.06)';
        }
        if (hasCallPath) {
          if (callPathStepMap.has(sId) && callPathStepMap.has(tId)) {
            return isDark ? 'rgba(65, 147, 245, 0.85)' : 'rgba(0, 112, 224, 0.85)';
          }
          return isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(17, 17, 17, 0.06)';
        }
        if (selectedNodeId && (sId === selectedNodeId || tId === selectedNodeId)) {
          return d.kind === 'import'
            ? isDark
              ? 'rgba(65, 147, 245, 0.95)'
              : 'rgba(0, 112, 224, 0.95)'
            : isDark
            ? 'rgba(244, 244, 242, 0.52)'
            : 'rgba(17, 17, 17, 0.45)';
        }
        return d.kind === 'import'
          ? isDark
            ? 'rgba(65, 147, 245, 0.34)'
            : 'rgba(0, 112, 224, 0.32)'
          : isDark
          ? 'rgba(255, 255, 255, 0.14)'
          : 'rgba(17, 17, 17, 0.14)';
      })
      .attr('stroke-width', (d) => {
        const sId = typeof d.source === 'string' ? d.source : d.source.id;
        const tId = typeof d.target === 'string' ? d.target : d.target.id;
        if (hasBlast && blastLookup.has(sId) && blastLookup.has(tId)) return 2;
        if (hasCallPath && callPathStepMap.has(sId) && callPathStepMap.has(tId)) return 1.8;
        if (selectedNodeId && (sId === selectedNodeId || tId === selectedNodeId)) {
          return d.kind === 'import' ? 2.2 : 1.5;
        }
        return d.kind === 'import' ? 1.25 : 0.9;
      })
      .style('opacity', (d) => {
        const sId = typeof d.source === 'string' ? d.source : d.source.id;
        const tId = typeof d.target === 'string' ? d.target : d.target.id;
        if (hasBlast) return blastLookup.has(sId) && blastLookup.has(tId) ? '1' : '0.18';
        if (hasCallPath) return callPathStepMap.has(sId) && callPathStepMap.has(tId) ? '1' : '0.18';
        if (!selectedNodeId) return '1';
        return sId === selectedNodeId || tId === selectedNodeId ? '1' : '0.22';
      });

    // Render Blast-Radius radial arcs
    const blastArcsGroup = svg.select<SVGGElement>('g.blast-arcs');
    blastArcsGroup.selectAll('*').remove();
    if (hasBlast && blastRadius) {
      const nodeMap = new Map(simNodesRef.current.map((n) => [n.id, n]));
      const epicenterNodes = blastRadius.epicenterPaths
        .map((p) => nodeMap.get(p))
        .filter((n): n is SimNode => Boolean(n));
      const fallbackEpicenter = epicenterNodes[0];

      if (fallbackEpicenter) {
        const arcData = blastRadius.impactedNodes
          .map((imp) => {
            const targetNode = nodeMap.get(imp.filePath);
            if (!targetNode) return null;
            return {
              s: fallbackEpicenter,
              t: targetNode,
              severity: imp.severity,
            };
          })
          .filter(
            (x): x is { s: SimNode; t: SimNode; severity: 'critical' | 'warning' } =>
              x !== null
          );

        blastArcsGroup
          .selectAll<SVGPathElement, { s: SimNode; t: SimNode; severity: 'critical' | 'warning' }>('path.blast-arc')
          .data(arcData)
          .join('path')
          .attr('class', 'blast-arc')
          .attr('fill', 'none')
          .attr('stroke', (d) => (d.severity === 'critical' ? '#D92D20' : '#D97706'))
          .attr('stroke-width', (d) => (d.severity === 'critical' ? 2.1 : 1.5))
          .attr('stroke-opacity', 0.88)
          .attr('stroke-dasharray', '5 4');
      }
    }

    // Render active onboarding trajectory
    const trailGroup = svg.select<SVGGElement>('g.onboarding-trail');
    trailGroup.selectAll('*').remove();
    if (!hasBlast && !hasCallPath && activeOnboardingPath && activeOnboardingPath.steps.length >= 2) {
      const nodeMap = new Map(simNodesRef.current.map((n) => [n.id, n]));
      const stepNodes = activeOnboardingPath.steps
        .map((s) => nodeMap.get(s.filePath))
        .filter((n): n is SimNode => Boolean(n));

      if (stepNodes.length >= 2) {
        trailGroup
          .selectAll<SVGPathElement, SimNode[]>('path.trail-line')
          .data([stepNodes])
          .join('path')
          .attr('class', 'trail-line')
          .attr('fill', 'none')
          .attr('stroke', '#D97706')
          .attr('stroke-width', 2.2)
          .attr('stroke-opacity', 0.88)
          .attr('stroke-dasharray', '6 4');
      }
    }

    // Render traced Call-Path trajectory & traveling pulse
    const callPathGroup = svg.select<SVGGElement>('g.call-trail');
    callPathGroup.selectAll('*').remove();
    let pulseRafId = 0;

    if (hasCallPath && callPath && callPath.steps.length >= 2) {
      const nodeMap = new Map(simNodesRef.current.map((n) => [n.id, n]));
      const stepNodes = callPath.steps
        .map((s) => nodeMap.get(s.filePath))
        .filter((n): n is SimNode => Boolean(n));

      if (stepNodes.length >= 2) {
        const strokeColor = isDark ? '#4193F5' : '#0070E0';
        const pathSel = callPathGroup
          .selectAll<SVGPathElement, SimNode[]>('path.call-line')
          .data([stepNodes])
          .join('path')
          .attr('class', 'call-line')
          .attr('fill', 'none')
          .attr('stroke', strokeColor)
          .attr('stroke-width', 2.6)
          .attr('stroke-opacity', 0.92)
          .attr('stroke-linecap', 'round');

        renderPositionsRef.current?.();

        const prefersReduced =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const pathNode = pathSel.node();

        if (pathNode && !prefersReduced) {
          const pulseCircle = callPathGroup
            .append('circle')
            .attr('class', 'call-pulse')
            .attr('r', 4.5)
            .attr('fill', '#FFFFFF')
            .attr('stroke', strokeColor)
            .attr('stroke-width', 2.2);

          const startTime = performance.now();
          const animatePulse = (now: number) => {
            const totalLen = pathNode.getTotalLength();
            if (totalLen > 0) {
              const progress = ((now - startTime) % 2800) / 2800;
              const pt = pathNode.getPointAtLength(progress * totalLen);
              pulseCircle.attr('cx', pt.x).attr('cy', pt.y);
            }
            pulseRafId = requestAnimationFrame(animatePulse);
          };
          pulseRafId = requestAnimationFrame(animatePulse);
        }
      }
    }

    renderPositionsRef.current?.();

    return () => {
      if (pulseRafId) cancelAnimationFrame(pulseRafId);
    };
  }, [
    selectedNodeId,
    activeRoleFilter,
    searchQuery,
    matchedNodeIds,
    onboardingStepMap,
    activeOnboardingFile,
    activeOnboardingPath,
    blastRadius,
    blastLookup,
    callPath,
    callPathStepMap,
    activeCallPathFile,
    is3DMode,
    isDark,
  ]);

  // Smoothly pan & zoom camera to a focused node
  useEffect(() => {
    if (!focusTrigger) return;
    const svgEl = svgRef.current;
    const containerEl = containerRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!svgEl || !containerEl || !zoomBehavior) return;

    const target = simNodesRef.current.find((n) => n.id === focusTrigger.nodeId);
    if (!target) return;

    const width = containerEl.clientWidth || 960;
    const height = containerEl.clientHeight || 680;
    const scale = Math.max(1.35, zoomLevelRef.current);
    const tx = width / 2 - target.projX * scale;
    const ty = height / 2 - target.projY * scale;

    d3.select(svgEl)
      .transition()
      .duration(420)
      .ease(d3.easeCubicOut)
      .call(zoomBehavior.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
  }, [focusTrigger]);

  const orbitDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((interactionMode === 'orbit' || e.shiftKey) && is3DMode) {
      orbitDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!orbitDragRef.current.active) return;
    const dx = e.clientX - orbitDragRef.current.lastX;
    const dy = e.clientY - orbitDragRef.current.lastY;
    orbitDragRef.current.lastX = e.clientX;
    orbitDragRef.current.lastY = e.clientY;
    setAutoOrbit(false);
    setAngles((prev) => ({
      yaw: prev.yaw + dx * 0.007,
      pitch: Math.max(-1.25, Math.min(1.25, prev.pitch + dy * 0.007)),
    }));
  };

  const handlePointerUp = () => {
    orbitDragRef.current.active = false;
  };

  const handleZoomBy = (factor: number) => {
    const svgEl = svgRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!svgEl || !zoomBehavior) return;
    d3.select(svgEl).transition().duration(200).call(zoomBehavior.scaleBy, factor);
  };

  const handleResetView = () => {
    const svgEl = svgRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!svgEl || !zoomBehavior) return;
    setAngles({ yaw: 0.34, pitch: -0.22 });
    setAutoOrbit(false);
    d3.select(svgEl)
      .transition()
      .duration(300)
      .call(zoomBehavior.transform, d3.zoomIdentity.translate(0, 0).scale(0.95));
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      className={`blueprint-grid relative h-full w-full overflow-hidden select-none touch-none ${
        interactionMode === 'orbit' && is3DMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
      }`}
    >
      <svg
        ref={svgRef}
        className="h-full w-full block"
        role="img"
        aria-label="Interactive repository dependency and architecture graph"
      />

      {/* Top-left active overlay banner or hovered node readout */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 sm:right-auto z-10 flex flex-col gap-2 sm:max-w-md">
        {(blastRadius || callPath) && (
          <div className="glass-chrome pointer-events-auto flex items-center justify-between gap-3 px-3 py-2 rounded-[12px]">
            {blastRadius ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-danger-fill)] px-2 text-xs font-medium text-[var(--color-on-danger)]">
                  Blast radius active
                </span>
                <span className="inline-flex h-5 items-center gap-1.5 rounded-[6px] bg-[var(--color-surface-2)] px-2 text-xs font-medium text-[var(--color-ink)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-danger)]" />
                  Critical
                </span>
                <span className="inline-flex h-5 items-center gap-1.5 rounded-[6px] bg-[var(--color-warning-fill)] px-2 text-xs font-medium text-[var(--color-on-warning)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-warning)]" />
                  Medium
                </span>
              </div>
            ) : callPath ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-info-fill)] px-2 text-xs font-medium text-[var(--color-on-info)]">
                  Call path lit
                </span>
                <span className="text-[var(--color-ink-subtle)] tabular-nums font-medium">
                  {callPath.steps.length} steps
                </span>
              </div>
            ) : null}
            {onClearOverlay && (
              <button
                type="button"
                onClick={onClearOverlay}
                className="ui-control flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--color-ink-subtle)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)]"
                aria-label="Clear graph overlay"
                title="Clear overlay"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}
          </div>
        )}

        {hoveredNode && (
          <div className="glass-chrome px-3 py-2 rounded-[12px]">
            <div className="flex items-center gap-2 text-xs text-[var(--color-ink-subtle)]">
              <span
                className="inline-block h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: roleColors[hoveredNode.role] }}
              />
              <span className="font-medium text-[var(--color-ink-strong)]">
                {ROLE_LABELS[hoveredNode.role]}
              </span>
              <span aria-hidden="true">·</span>
              <span>{hoveredNode.language}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{hoveredNode.degree} links</span>
            </div>
            <div className="mt-0.5 font-mono text-xs font-medium text-[var(--color-link)] truncate">
              {hoveredNode.path || hoveredNode.name}
            </div>
          </div>
        )}
      </div>

      {/* Top-right compact legend */}
      <div className="glass-chrome pointer-events-none absolute top-4 right-4 z-10 hidden xl:flex items-center gap-4 px-3.5 py-2 text-xs font-medium text-[var(--color-ink-subtle)] rounded-[12px]">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: roleColors.entry }} />
          Entry
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: roleColors.api }} />
          API
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: roleColors.core }} />
          Core
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: roleColors.ui }} />
          UI
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: roleColors.config }} />
          Config
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-2 w-2 rounded-full border"
            style={{ borderColor: roleColors.directory }}
          />
          Folder
        </span>
      </div>

      {/* Bottom controls bar (responsive layout prevents overlap at 320-1440px) */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-4 z-10 flex flex-wrap items-end justify-between gap-2">
        {/* Bottom-left manipulation modes */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="glass-chrome flex items-center gap-1 p-1 rounded-[12px]">
            <button
              type="button"
              aria-pressed={interactionMode === 'pan'}
              onClick={() => setInteractionMode('pan')}
              className={`ui-control flex h-9 sm:h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap shrink-0 ${
                interactionMode === 'pan'
                  ? 'bg-[var(--color-surface-2)] text-[var(--color-ink-strong)]'
                  : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
              }`}
              title="Pan and zoom canvas"
            >
              <Move className="h-4 w-4" strokeWidth={1.75} />
              <span>Pan</span>
            </button>
            <button
              type="button"
              aria-pressed={interactionMode === 'orbit' && is3DMode}
              onClick={() => {
                setIs3DMode(true);
                setInteractionMode('orbit');
              }}
              className={`ui-control flex h-9 sm:h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap shrink-0 ${
                interactionMode === 'orbit' && is3DMode
                  ? 'bg-[var(--color-info-fill)] text-[var(--color-on-info)]'
                  : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
              }`}
              title="Drag to rotate 3D perspective (or hold Shift + Drag)"
            >
              <Orbit className="h-4 w-4" strokeWidth={1.75} />
              <span>3D Orbit</span>
            </button>
          </div>

          <div className="glass-chrome flex items-center gap-1 p-1 rounded-[12px]">
            <button
              type="button"
              aria-pressed={is3DMode}
              onClick={() => setIs3DMode((v) => !v)}
              className={`ui-control flex h-9 sm:h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap shrink-0 ${
                is3DMode
                  ? 'bg-[var(--color-surface-2)] text-[var(--color-ink-strong)]'
                  : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
              }`}
              title="Toggle 3D perspective depth projection"
            >
              {is3DMode ? (
                <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Minimize2 className="h-4 w-4" strokeWidth={1.75} />
              )}
              <span className="hidden sm:inline">{is3DMode ? '3D Depth' : 'Flat 2D'}</span>
              <span className="sm:hidden">{is3DMode ? '3D' : '2D'}</span>
            </button>
            {is3DMode && (
              <button
                type="button"
                aria-pressed={autoOrbit}
                onClick={() => setAutoOrbit((v) => !v)}
                className={`ui-control hidden sm:flex h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap shrink-0 ${
                  autoOrbit
                    ? 'bg-[var(--color-info-fill)] text-[var(--color-on-info)]'
                    : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                }`}
                title="Toggle gentle 3D auto-rotation"
              >
                <Compass className="h-4 w-4" strokeWidth={1.75} />
                <span>Auto-Rotate</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={isPhysicsPaused}
              onClick={() => setIsPhysicsPaused((v) => !v)}
              className="ui-control flex h-9 sm:h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)] rounded-[8px] whitespace-nowrap shrink-0"
              title={isPhysicsPaused ? 'Resume force simulation' : 'Freeze force layout'}
            >
              {isPhysicsPaused ? (
                <Play className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Pause className="h-4 w-4" strokeWidth={1.75} />
              )}
              <span className="hidden sm:inline">{isPhysicsPaused ? 'Resume' : 'Freeze'}</span>
            </button>
          </div>
        </div>

        {/* Bottom-right zoom controls */}
        <div className="glass-chrome pointer-events-auto flex items-center gap-1 p-1 rounded-[12px]">
          <button
            type="button"
            onClick={() => handleZoomBy(1.28)}
            className="ui-control flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center text-[var(--color-ink)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)] rounded-[8px]"
            aria-label="Zoom in"
            title="Zoom in"
          >
            <ZoomIn className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <span className="px-1.5 font-mono text-xs text-[var(--color-ink-subtle)] tabular-nums">
            {Math.round(zoomScale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => handleZoomBy(0.78)}
            className="ui-control flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center text-[var(--color-ink)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)] rounded-[8px]"
            aria-label="Zoom out"
            title="Zoom out"
          >
            <ZoomOut className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="ui-control flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center text-[var(--color-ink)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)] rounded-[8px]"
            aria-label="Reset camera"
            title="Reset camera and 3D angle"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
          </button>
          {selectedNodeId && (
            <button
              type="button"
              onClick={() => {
                const found = nodes.find((n) => n.id === selectedNodeId);
                if (found) onSelectNode(found);
              }}
              className="ui-control flex h-9 sm:h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium bg-[var(--color-info-fill)] text-[var(--color-on-info)] rounded-[8px] whitespace-nowrap shrink-0"
              title="Center on selected node"
            >
              <Focus className="h-4 w-4" strokeWidth={1.75} />
              <span>Focus</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
