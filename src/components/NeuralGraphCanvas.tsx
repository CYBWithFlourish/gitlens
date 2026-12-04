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

const ROLE_COLORS: Record<NodeRole, string> = {
  root: '#F8FAFC',
  directory: '#64748B',
  entry: '#38BDF8',
  api: '#34D399',
  core: '#818CF8',
  ui: '#FBBF24',
  config: '#2DD4BF',
  docs: '#CBD5E1',
  test: '#FB7185',
  asset: '#94A3B8',
};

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

  const anglesRef = useRef(angles);
  anglesRef.current = angles;

  const is3DRef = useRef(is3DMode);
  is3DRef.current = is3DMode;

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

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    // Defs: subtle glow filter and arrow marker for import edges
    const defs = svg.append('defs');

    const glow = defs
      .append('filter')
      .attr('id', 'neural-glow')
      .attr('x', '-40%')
      .attr('y', '-40%')
      .attr('width', '180%')
      .attr('height', '180%');
    glow.append('feGaussianBlur').attr('stdDeviation', '3.5').attr('result', 'blur');
    const merge = glow.append('feMerge');
    merge.append('feMergeNode').attr('in', 'blur');
    merge.append('feMergeNode').attr('in', 'SourceGraphic');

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
      .attr('fill', 'rgba(56, 189, 248, 0.72)');

    // Root zoom group
    const rootGroup = svg.append('g').attr('class', 'graph-viewport');

    // Subtle spatial depth rings around center
    const ringsGroup = rootGroup.append('g').attr('class', 'spatial-rings').attr('pointer-events', 'none');
    [140, 270, 400].forEach((radius) => {
      ringsGroup
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', radius)
        .attr('fill', 'none')
        .attr('stroke', 'rgba(148, 163, 184, 0.06)')
        .attr('stroke-dasharray', '3 6');
    });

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
        d.kind === 'import' ? 'rgba(56, 189, 248, 0.34)' : 'rgba(148, 163, 184, 0.17)'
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
      .attr('stroke-width', 1.5);

    // Primary neuron body
    nodeSelection
      .append('circle')
      .attr('class', 'node-core')
      .attr('r', (d) => nodeRadius(d))
      .attr('fill', (d) => (d.role === 'directory' ? '#0F172A' : ROLE_COLORS[d.role]))
      .attr('fill-opacity', (d) => (d.role === 'directory' ? 0.9 : 0.92))
      .attr('stroke', (d) => (d.role === 'directory' ? ROLE_COLORS.directory : 'rgba(15, 23, 42, 0.85)'))
      .attr('stroke-width', (d) => (d.role === 'directory' ? 1.8 : 1.2));

    // Onboarding step number badge inside node if part of active path
    nodeSelection
      .append('text')
      .attr('class', 'node-step-num')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('font-size', '9px')
      .attr('font-weight', '700')
      .attr('fill', '#0B0F17')
      .attr('pointer-events', 'none')
      .text('');

    // Crisp node label
    nodeSelection
      .append('text')
      .attr('class', 'node-label')
      .attr('x', (d) => nodeRadius(d) + 6)
      .attr('dy', '0.32em')
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('font-size', (d) => (d.role === 'root' ? '12px' : '10.5px'))
      .attr('font-weight', (d) => (d.role === 'root' || d.role === 'entry' ? '600' : '400'))
      .attr('fill', '#E2E8F0')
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

        // Rotate around Y axis (yaw)
        const x1 = dx * cosY - dz * sinY;
        const z1 = dx * sinY + dz * cosY;
        // Rotate around X axis (pitch)
        const y2 = dy * cosP - z1 * sinP;
        const z2 = dy * sinP + z1 * cosP;

        const scale = fov / Math.max(240, fov - z2);
        n.projX = cx + x1 * scale;
        n.projY = cy + y2 * scale;
        n.projZ = z2;
        n.projScale = scale;
      }

      // Depth-sort SVG elements so foreground neurons render above background ones
      nodeSelection.sort((a, b) => a.projZ - b.projZ);

      nodeSelection.attr('transform', (d) => `translate(${d.projX.toFixed(2)}, ${d.projY.toFixed(2)}) scale(${d.projScale.toFixed(3)})`);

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

      // Update onboarding trail polyline if present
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

      // Update blast-radius arcs if present
      blastArcsGroup
        .selectAll<SVGPathElement, { s: SimNode; t: SimNode; severity: 'critical' | 'warning' }>('path.blast-arc')
        .attr('d', (item) => {
          const mx = (item.s.projX + item.t.projX) / 2;
          const my = (item.s.projY + item.t.projY) / 2;
          const dx = item.t.projX - item.s.projX;
          const dy = item.t.projY - item.s.projY;
          return `M${item.s.projX.toFixed(1)},${item.s.projY.toFixed(1)} Q${(mx - dy * 0.16).toFixed(1)},${(my + dx * 0.16).toFixed(1)} ${item.t.projX.toFixed(1)},${item.t.projY.toFixed(1)}`;
        });

      // Update traced call-path polyline if present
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

    // Force simulation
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
      .force('charge', d3.forceManyBody<SimNode>().strength((d) => (d.role === 'root' ? -520 : d.role === 'directory' ? -240 : -135)))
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

    // Zoom & pan
    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.25, 4.5])
      .filter((event) => {
        // Always allow wheel zoom; allow drag-pan only in pan mode and when not holding Shift
        if (event.type === 'wheel') return true;
        if (event.shiftKey) return false;
        return !containerEl.dataset.orbitMode || containerEl.dataset.orbitMode !== 'true';
      })
      .on('zoom', (event) => {
        rootGroup.attr('transform', event.transform.toString());
        zoomLevelRef.current = event.transform.k;
        setZoomScale(Number(event.transform.k.toFixed(2)));
        // Reveal leaf labels on zoom in
        nodeSelection.selectAll<SVGTextElement, SimNode>('text.node-label').style('opacity', (d) => {
          if (d.id === selectedIdRef.current || d.role === 'root' || d.role === 'entry' || (d.role === 'directory' && d.depth <= 1)) {
            return '1';
          }
          if (event.transform.k > 1.35) return '0.9';
          if (event.transform.k > 0.95 && d.degree >= 3) return '0.75';
          return '0';
        });
      });

    svg.call(zoomBehavior);
    zoomBehaviorRef.current = zoomBehavior;

    // Drag individual nodes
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

    // Initial zoom fit slightly
    svg.call(zoomBehavior.transform, d3.zoomIdentity.translate(0, 0).scale(0.95));

    return () => {
      simulation.stop();
    };
  }, [nodes, links]);

  // Sync orbit mode dataset attribute for d3.zoom filter
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.dataset.orbitMode = interactionMode === 'orbit' ? 'true' : 'false';
    }
  }, [interactionMode]);

  // Pause / resume physics
  useEffect(() => {
    const sim = simulationRef.current;
    if (!sim) return;
    if (isPhysicsPaused) {
      sim.stop();
    } else {
      sim.alpha(0.18).restart();
    }
  }, [isPhysicsPaused]);

  // Auto-orbit gentle 3D rotation
  useEffect(() => {
    if (!autoOrbit || !is3DMode) return;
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

  // Re-project whenever 3D toggle or angles change
  useEffect(() => {
    renderPositionsRef.current?.();
  }, [angles, is3DMode]);

  // Highlight selected node, search filters, blast-radius, call-path trace, and onboarding trajectory
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);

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
      .selectAll<SVGGElement, SimNode>('g.node-item')
      .transition()
      .duration(180)
      .style('opacity', (d) => {
        if (hasBlast) {
          return blastLookup.has(d.id) ? '1' : '0.15';
        }
        if (hasCallPath) {
          return callPathStepMap.has(d.id) ? '1' : '0.15';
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
          const depthAlpha = 0.55 + Math.max(0, Math.min(0.45, (d.projZ + 180) / 400));
          return depthAlpha.toFixed(2);
        }
        return '1';
      });

    svg
      .selectAll<SVGCircleElement, SimNode>('circle.node-halo')
      .attr('stroke', (d) => {
        if (hasBlast) {
          const bStatus = blastLookup.get(d.id);
          if (bStatus === 'epicenter') return '#EF4444';
          if (bStatus === 'critical') return '#EF4444';
          if (bStatus === 'warning') return '#F59E0B';
          return 'transparent';
        }
        if (hasCallPath) {
          if (d.id === activeCallPathFile) return '#F8FAFC';
          if (callPathStepMap.has(d.id)) return '#22D3EE';
          return 'transparent';
        }
        if (d.id === selectedNodeId) return '#38BDF8';
        if (d.id === activeOnboardingFile) return '#F59E0B';
        if (onboardingStepMap.has(d.id)) return 'rgba(245, 158, 11, 0.55)';
        return 'transparent';
      })
      .attr('stroke-width', (d) => {
        if (hasBlast && blastLookup.has(d.id)) return blastLookup.get(d.id) === 'epicenter' ? 3 : 2.2;
        if (hasCallPath && callPathStepMap.has(d.id)) return d.id === activeCallPathFile ? 2.8 : 2;
        return d.id === selectedNodeId || d.id === activeOnboardingFile ? 2.2 : 1.4;
      });

    svg
      .selectAll<SVGCircleElement, SimNode>('circle.node-core')
      .attr('fill', (d) => {
        if (hasBlast) {
          const bStatus = blastLookup.get(d.id);
          if (bStatus === 'epicenter' || bStatus === 'critical') return '#EF4444';
          if (bStatus === 'warning') return '#F59E0B';
        }
        if (hasCallPath && callPathStepMap.has(d.id)) {
          return d.id === activeCallPathFile ? '#22D3EE' : '#0EA5E9';
        }
        return d.role === 'directory' ? '#0F172A' : ROLE_COLORS[d.role];
      })
      .attr('filter', (d) => {
        if (hasBlast && blastLookup.has(d.id)) return 'url(#neural-glow)';
        if (hasCallPath && callPathStepMap.has(d.id)) return 'url(#neural-glow)';
        if (d.id === selectedNodeId || d.id === activeOnboardingFile || d.role === 'entry') {
          return 'url(#neural-glow)';
        }
        return null;
      });

    svg.selectAll<SVGTextElement, SimNode>('text.node-step-num').text((d) => {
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

    svg.selectAll<SVGTextElement, SimNode>('text.node-label').style('opacity', (d) => {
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
      if (selectedNodeId && connectedToSelected.has(d.id)) return '0.95';
      if (zoomLevelRef.current > 1.35) return '0.88';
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
              ? 'rgba(239, 68, 68, 0.82)'
              : 'rgba(245, 158, 11, 0.72)';
          }
          return 'rgba(148, 163, 184, 0.08)';
        }
        if (hasCallPath) {
          if (callPathStepMap.has(sId) && callPathStepMap.has(tId)) {
            return 'rgba(34, 211, 238, 0.75)';
          }
          return 'rgba(148, 163, 184, 0.08)';
        }
        if (selectedNodeId && (sId === selectedNodeId || tId === selectedNodeId)) {
          return d.kind === 'import' ? 'rgba(56, 189, 248, 0.92)' : 'rgba(226, 232, 240, 0.62)';
        }
        return d.kind === 'import' ? 'rgba(56, 189, 248, 0.28)' : 'rgba(148, 163, 184, 0.14)';
      })
      .attr('stroke-width', (d) => {
        const sId = typeof d.source === 'string' ? d.source : d.source.id;
        const tId = typeof d.target === 'string' ? d.target : d.target.id;
        if (hasBlast && blastLookup.has(sId) && blastLookup.has(tId)) return 2;
        if (hasCallPath && callPathStepMap.has(sId) && callPathStepMap.has(tId)) return 1.8;
        if (selectedNodeId && (sId === selectedNodeId || tId === selectedNodeId)) {
          return d.kind === 'import' ? 2.2 : 1.5;
        }
        return d.kind === 'import' ? 1.2 : 0.85;
      })
      .style('opacity', (d) => {
        const sId = typeof d.source === 'string' ? d.source : d.source.id;
        const tId = typeof d.target === 'string' ? d.target : d.target.id;
        if (hasBlast) return blastLookup.has(sId) && blastLookup.has(tId) ? '1' : '0.15';
        if (hasCallPath) return callPathStepMap.has(sId) && callPathStepMap.has(tId) ? '1' : '0.15';
        if (!selectedNodeId) return '1';
        return sId === selectedNodeId || tId === selectedNodeId ? '1' : '0.2';
      });

    // Render Blast-Radius radial arcs from epicenters to impacted files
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
          .attr('stroke', (d) => (d.severity === 'critical' ? '#EF4444' : '#F59E0B'))
          .attr('stroke-width', (d) => (d.severity === 'critical' ? 2.1 : 1.5))
          .attr('stroke-opacity', 0.85)
          .attr('stroke-dasharray', '5 4')
          .attr('filter', 'url(#neural-glow)');
      }
    }

    // Render active onboarding trajectory line (hidden if blast or callPath overlay is active)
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
          .attr('stroke', '#F59E0B')
          .attr('stroke-width', 2.2)
          .attr('stroke-opacity', 0.85)
          .attr('stroke-dasharray', '6 4')
          .attr('filter', 'url(#neural-glow)');
      }
    }

    // Render traced Call-Path glowing trajectory & traveling pulse dot
    const callPathGroup = svg.select<SVGGElement>('g.call-trail');
    callPathGroup.selectAll('*').remove();
    let pulseRafId = 0;

    if (hasCallPath && callPath && callPath.steps.length >= 2) {
      const nodeMap = new Map(simNodesRef.current.map((n) => [n.id, n]));
      const stepNodes = callPath.steps
        .map((s) => nodeMap.get(s.filePath))
        .filter((n): n is SimNode => Boolean(n));

      if (stepNodes.length >= 2) {
        const pathSel = callPathGroup
          .selectAll<SVGPathElement, SimNode[]>('path.call-line')
          .data([stepNodes])
          .join('path')
          .attr('class', 'call-line')
          .attr('fill', 'none')
          .attr('stroke', '#22D3EE')
          .attr('stroke-width', 2.8)
          .attr('stroke-opacity', 0.92)
          .attr('stroke-linecap', 'round')
          .attr('filter', 'url(#neural-glow)');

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
            .attr('fill', '#F8FAFC')
            .attr('stroke', '#22D3EE')
            .attr('stroke-width', 2)
            .attr('filter', 'url(#neural-glow)');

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
  ]);

  // Smoothly pan & zoom camera to a focused node when triggered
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
      .duration(480)
      .ease(d3.easeCubicOut)
      .call(zoomBehavior.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
  }, [focusTrigger]);

  // 3D Orbit pointer drag handler on the container when in Orbit mode or holding Shift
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
    d3.select(svgEl).transition().duration(220).call(zoomBehavior.scaleBy, factor);
  };

  const handleResetView = () => {
    const svgEl = svgRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!svgEl || !zoomBehavior) return;
    setAngles({ yaw: 0.34, pitch: -0.22 });
    setAutoOrbit(false);
    d3.select(svgEl)
      .transition()
      .duration(360)
      .call(zoomBehavior.transform, d3.zoomIdentity.translate(0, 0).scale(0.95));
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      className={`relative h-full w-full overflow-hidden bg-[#0B0F17] select-none ${
        interactionMode === 'orbit' && is3DMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(circle at 50% 45%, rgba(56, 189, 248, 0.065) 0%, rgba(15, 23, 42, 0.35) 52%, rgba(11, 15, 23, 1) 100%)',
      }}
    >
      <svg ref={svgRef} className="h-full w-full block" />

      {/* Top-left active overlay banner or hovered node readout */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-col gap-2 max-w-md">
        {(blastRadius || callPath) && (
          <div className="pointer-events-auto flex items-center justify-between gap-3 border border-white/10 bg-[#111827]/95 px-3.5 py-2 backdrop-blur-sm rounded-lg">
            {blastRadius ? (
              <div className="flex items-center gap-2.5 text-xs">
                <span className="font-semibold text-rose-400">Blast Radius Active</span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-rose-300">Red: Critical</span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-amber-300">Amber: Medium</span>
              </div>
            ) : callPath ? (
              <div className="flex items-center gap-2.5 text-xs">
                <span className="font-semibold text-cyan-300">Call Path Lit</span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-slate-300 tabular-nums">{callPath.steps.length} steps</span>
              </div>
            ) : null}
            {onClearOverlay && (
              <button
                type="button"
                onClick={onClearOverlay}
                className="p-1 text-slate-400 hover:text-white rounded transition-colors"
                aria-label="Clear graph overlay"
                title="Clear overlay"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {hoveredNode && (
          <div className="border border-white/10 bg-[#111827]/95 px-3.5 py-2.5 backdrop-blur-sm rounded-lg">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span
                className="inline-block h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: ROLE_COLORS[hoveredNode.role] }}
              />
              <span className="font-medium text-slate-200">{ROLE_LABELS[hoveredNode.role]}</span>
              <span aria-hidden="true">·</span>
              <span>{hoveredNode.language}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{hoveredNode.degree} connections</span>
            </div>
            <div className="mt-1 font-mono text-xs text-sky-300 truncate">
              {hoveredNode.path || hoveredNode.name}
            </div>
          </div>
        )}
      </div>

      {/* Top-right compact legend */}
      <div className="pointer-events-none absolute top-4 right-4 z-10 hidden xl:flex items-center gap-4 border border-white/10 bg-[#111827]/85 px-3.5 py-2 text-[11px] text-slate-400 backdrop-blur-sm rounded-lg">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
          Entry
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#34D399]" />
          API
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#818CF8]" />
          Core
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#FBBF24]" />
          UI
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#2DD4BF]" />
          Config
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full border border-[#64748B]" />
          Folder
        </span>
      </div>

      {/* Bottom-left graph manipulation controls */}
      <div className="absolute bottom-4 left-4 z-10 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 border border-white/10 bg-[#111827]/95 p-1 rounded-lg backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setInteractionMode('pan')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              interactionMode === 'pan'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Pan and zoom canvas"
          >
            <Move className="h-3.5 w-3.5" />
            Pan
          </button>
          <button
            type="button"
            onClick={() => {
              setIs3DMode(true);
              setInteractionMode('orbit');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              interactionMode === 'orbit' && is3DMode
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Drag to rotate 3D perspective (or hold Shift + Drag)"
          >
            <Orbit className="h-3.5 w-3.5" />
            3D Orbit
          </button>
        </div>

        <div className="flex items-center gap-1 border border-white/10 bg-[#111827]/95 p-1 rounded-lg backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setIs3DMode((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              is3DMode ? 'bg-slate-800 text-sky-300' : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle 3D perspective depth projection"
          >
            {is3DMode ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
            {is3DMode ? '3D Depth' : 'Flat 2D'}
          </button>
          {is3DMode && (
            <button
              type="button"
              onClick={() => setAutoOrbit((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                autoOrbit ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Toggle gentle 3D auto-rotation"
            >
              <Compass className="h-3.5 w-3.5" />
              Auto-Rotate
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsPhysicsPaused((v) => !v)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white rounded-md hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0"
            title={isPhysicsPaused ? 'Resume force simulation' : 'Freeze force layout'}
          >
            {isPhysicsPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {isPhysicsPaused ? 'Resume' : 'Freeze'}
          </button>
        </div>
      </div>

      {/* Bottom-right zoom controls */}
      <div className="absolute bottom-4 right-4 z-10 flex items-center gap-1 border border-white/10 bg-[#111827]/95 p-1 rounded-lg backdrop-blur-sm">
        <button
          type="button"
          onClick={() => handleZoomBy(1.28)}
          className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
          aria-label="Zoom in"
          title="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <span className="px-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
          {Math.round(zoomScale * 100)}%
        </span>
        <button
          type="button"
          onClick={() => handleZoomBy(0.78)}
          className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
          aria-label="Zoom out"
          title="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
          aria-label="Reset camera"
          title="Reset camera and 3D angle"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        {selectedNodeId && (
          <button
            type="button"
            onClick={() => {
              const found = nodes.find((n) => n.id === selectedNodeId);
              if (found) onSelectNode(found);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/15 rounded-md transition-colors whitespace-nowrap shrink-0"
            title="Center on selected node"
          >
            <Focus className="h-3.5 w-3.5" />
            Focus
          </button>
        )}
      </div>
    </div>
  );
}
