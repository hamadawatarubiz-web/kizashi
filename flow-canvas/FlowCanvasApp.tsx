import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Cpu,
  Download,
  ExternalLink,
  GitBranch,
  Hand,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  FLOW_NODE_KIND_META,
  FLOW_SCENARIOS,
  NODE_HEIGHT,
  NODE_WIDTH,
  advanceWalkthroughStep,
  computeBezierEdgePath,
  computeFitTransform,
  getFlowBoundingBox,
  getFlowScenario,
  getIncomingBranches,
  getInitialPositions,
  getOutgoingBranches,
  type FlowNode,
  type FlowScenarioId,
  type NodePositionMap,
} from './flowBlueprint';

interface PublicLiveMetrics {
  candidates: number | null;
  investors: number | null;
  signals: number | null;
}

const EDGE_TONE_STROKE: Record<'primary' | 'signal' | 'warning' | 'muted', string> = {
  primary: '#2A3138',
  signal: '#087B65',
  warning: '#9A580D',
  muted: '#9AA3AB',
};

function formatPublicMetric(
  key: FlowNode['liveMetricKey'],
  metrics: PublicLiveMetrics
): string | null {
  if (!key) return null;
  if (key === 'candidates' && metrics.candidates !== null) return `候補 ${metrics.candidates}件`;
  if (key === 'investors' && metrics.investors !== null) return `監視 ${metrics.investors}名`;
  return null;
}

export function FlowCanvasApp() {
  const [scenarioId, setScenarioId] = useState<FlowScenarioId>('sourcing');
  const scenario = useMemo(() => getFlowScenario(scenarioId), [scenarioId]);

  const [positions, setPositions] = useState<NodePositionMap>(() =>
    getInitialPositions(getFlowScenario('sourcing'))
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    () => getFlowScenario('sourcing').walkthroughOrder[0]
  );
  const [lastTraversedEdgeId, setLastTraversedEdgeId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [exportedNotice, setExportedNotice] = useState(false);
  const [liveMetrics, setLiveMetrics] = useState<PublicLiveMetrics>({
    candidates: null,
    investors: null,
    signals: null,
  });

  // Pan & Zoom state
  const stageRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState<{ scale: number; x: number; y: number }>({
    scale: 0.9,
    x: 32,
    y: 48,
  });

  // Pointer drag state (canvas pan OR individual node drag)
  const dragStateRef = useRef<
    | {
        mode: 'pan';
        startClientX: number;
        startClientY: number;
        originX: number;
        originY: number;
      }
    | {
        mode: 'node';
        nodeId: string;
        startClientX: number;
        startClientY: number;
        originX: number;
        originY: number;
        moved: boolean;
      }
    | null
  >(null);

  const [isPanning, setIsPanning] = useState(false);

  // Non-blocking optional fetch of live KIZASHI counts (no login required)
  useEffect(() => {
    let active = true;
    fetch('/api/public/overview')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.stats) return;
        const candidates =
          Number(data.stats.startupCount || 0) + Number(data.stats.founderCount || 0);
        const investors = Number(data.stats.trackedInvestorCount || 0);
        const signals = Number(data.stats.totalSignals || 0);
        setLiveMetrics({ candidates, investors, signals });
      })
      .catch(() => {
        // Standalone fallback without API server
      });
    return () => {
      active = false;
    };
  }, []);

  const fitCanvasToView = useCallback((nextPositions: NodePositionMap) => {
    const el = stageRef.current;
    const vw = el?.clientWidth || 980;
    const vh = el?.clientHeight || 680;
    const bbox = getFlowBoundingBox(nextPositions, NODE_WIDTH, NODE_HEIGHT);
    setTransform(computeFitTransform(bbox, vw, vh, 36));
  }, []);

  // Reset layout & fit when switching scenario
  useEffect(() => {
    const nextScenario = getFlowScenario(scenarioId);
    const nextPositions = getInitialPositions(nextScenario);
    setPositions(nextPositions);
    setSelectedNodeId(nextScenario.walkthroughOrder[0] || nextScenario.nodes[0].id);
    setLastTraversedEdgeId(null);
    setIsPlaying(false);
    const raf = window.requestAnimationFrame(() => {
      fitCanvasToView(nextPositions);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scenarioId, fitCanvasToView]);

  // Refit on window resize
  useEffect(() => {
    const onResize = () => {
      fitCanvasToView(positions);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [positions, fitCanvasToView]);

  // Auto-walkthrough playback timer
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setSelectedNodeId((prev) => {
        const order = scenario.walkthroughOrder;
        const idx = order.indexOf(prev);
        const nextIdx = idx < 0 || idx >= order.length - 1 ? 0 : idx + 1;
        const nextId = order[nextIdx];
        const connectingEdge = scenario.edges.find(
          (e) => e.from === prev && e.to === nextId
        );
        setLastTraversedEdgeId(connectingEdge ? connectingEdge.id : null);
        return nextId;
      });
    }, 2400);
    return () => window.clearInterval(timer);
  }, [isPlaying, scenario]);

  const selectedNode = useMemo(
    () => scenario.nodes.find((n) => n.id === selectedNodeId) ?? scenario.nodes[0],
    [scenario, selectedNodeId]
  );

  const outgoingBranches = useMemo(
    () => getOutgoingBranches(scenario, selectedNode.id),
    [scenario, selectedNode.id]
  );

  const incomingBranches = useMemo(
    () => getIncomingBranches(scenario, selectedNode.id),
    [scenario, selectedNode.id]
  );

  const walkthroughIndex = scenario.walkthroughOrder.indexOf(selectedNode.id);

  const handleStepWalkthrough = (direction: 'next' | 'prev') => {
    setIsPlaying(false);
    const nextId = advanceWalkthroughStep(scenario, selectedNode.id, direction);
    const connecting = scenario.edges.find(
      (e) =>
        (e.from === selectedNode.id && e.to === nextId) ||
        (e.from === nextId && e.to === selectedNode.id)
    );
    setSelectedNodeId(nextId);
    setLastTraversedEdgeId(connecting ? connecting.id : null);
  };

  const handleSelectBranch = (edgeId: string, targetNodeId: string) => {
    setIsPlaying(false);
    setSelectedNodeId(targetNodeId);
    setLastTraversedEdgeId(edgeId);
  };

  const handleResetLayout = () => {
    const initial = getInitialPositions(scenario);
    setPositions(initial);
    fitCanvasToView(initial);
  };

  const handleZoom = (delta: number) => {
    setTransform((prev) => {
      const nextScale = Math.max(0.45, Math.min(1.4, Number((prev.scale + delta).toFixed(2))));
      return { ...prev, scale: nextScale };
    });
  };

  const handleExportBlueprintJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      scenarioId: scenario.id,
      title: scenario.title,
      nodes: scenario.nodes.map((n) => ({
        ...n,
        x: positions[n.id]?.x ?? n.x,
        y: positions[n.id]?.y ?? n.y,
      })),
      edges: scenario.edges,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kizashi-flow-${scenario.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setExportedNotice(true);
    window.setTimeout(() => setExportedNotice(false), 2200);
  };

  // Pointer handlers for Pan & Node Dragging
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    setIsPanning(true);
    dragStateRef.current = {
      mode: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: transform.x,
      originY: transform.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    nodeId: string
  ) => {
    e.stopPropagation();
    const pos = positions[nodeId] ?? { x: 0, y: 0 };
    dragStateRef.current = {
      mode: 'node',
      nodeId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (drag.mode === 'pan') {
      setTransform((prev) => ({
        ...prev,
        x: Math.round(drag.originX + dx),
        y: Math.round(drag.originY + dy),
      }));
    } else if (drag.mode === 'node') {
      if (!drag.moved && Math.hypot(dx, dy) > 5) {
        drag.moved = true;
      }
      if (drag.moved) {
        const nextX = Math.round(drag.originX + dx / transform.scale);
        const nextY = Math.round(drag.originY + dy / transform.scale);
        setPositions((prev) => ({
          ...prev,
          [drag.nodeId]: { x: nextX, y: nextY },
        }));
      }
    }
  };

  const handlePointerUp = () => {
    const drag = dragStateRef.current;
    if (drag?.mode === 'node' && !drag.moved) {
      setIsPlaying(false);
      setSelectedNodeId(drag.nodeId);
      setLastTraversedEdgeId(null);
    }
    dragStateRef.current = null;
    setIsPanning(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    handleZoom(e.deltaY > 0 ? -0.08 : 0.08);
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F7F8F9] text-[#131516]">
      {/* Standalone Top Header Bar */}
      <header className="shrink-0 border-b border-[#DFE3E6] bg-white px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Standalone Canvas Brand & Scenario Switcher */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#131516] text-[#2EC492]"
                aria-hidden="true"
              >
                <GitBranch className="h-4 w-4" />
              </span>
              <div className="leading-tight">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-extrabold tracking-tight text-[#131516]">
                    KIZASHI
                  </span>
                  <span className="text-[12px] font-semibold text-[#525B63]">
                    画面遷移・AIフローキャンバス
                  </span>
                </div>
                <div className="font-mono text-[10.5px] text-[#7A838B]">
                  /flow-canvas/ · 独立インタラクティブ設計図
                </div>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="フローマップ切替"
              className="inline-flex flex-wrap rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-1 text-[12px]"
            >
              {FLOW_SCENARIOS.map((sc) => {
                const active = sc.id === scenario.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setScenarioId(sc.id)}
                    className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                      active
                        ? 'bg-[#131516] text-white'
                        : 'text-[#525B63] hover:text-[#131516]'
                    }`}
                  >
                    {sc.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Walkthrough Player + Zoom + Export + Main App Link */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] p-0.5 text-[12px]"
              role="group"
              aria-label="ステップ再生コントロール"
            >
              <button
                type="button"
                onClick={() => handleStepWalkthrough('prev')}
                disabled={walkthroughIndex <= 0}
                aria-label="前のステップへ"
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md px-2.5 font-medium text-[#323B43] hover:bg-white disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">前へ</span>
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 font-semibold transition-colors ${
                  isPlaying
                    ? 'bg-[#087B65] text-white'
                    : 'bg-[#131516] text-white hover:bg-[#2A2F33]'
                }`}
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>再生中</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>順再生</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleStepWalkthrough('next')}
                disabled={
                  walkthroughIndex >= 0 &&
                  walkthroughIndex >= scenario.walkthroughOrder.length - 1
                }
                aria-label="次のステップへ"
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md px-2.5 font-medium text-[#323B43] hover:bg-white disabled:opacity-40"
              >
                <span className="hidden sm:inline">次へ</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div
              className="inline-flex items-center rounded-lg border border-[#DFE3E6] bg-white p-0.5 text-[12px]"
              role="group"
              aria-label="ズーム・表示調整"
            >
              <button
                type="button"
                onClick={() => handleZoom(-0.1)}
                aria-label="縮小"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#525B63] hover:bg-[#F2F4F6] hover:text-[#131516]"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center font-mono text-[11.5px] font-medium tabular-nums text-[#323B43]">
                {Math.round(transform.scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => handleZoom(0.1)}
                aria-label="拡大"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#525B63] hover:bg-[#F2F4F6] hover:text-[#131516]"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => fitCanvasToView(positions)}
                title="全体が収まるように自動調整"
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11.5px] font-medium text-[#525B63] hover:bg-[#F2F4F6] hover:text-[#131516]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">全体表示</span>
              </button>
              <button
                type="button"
                onClick={handleResetLayout}
                title="ドラッグで動かしたノード配置を初期状態に戻す"
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11.5px] font-medium text-[#525B63] hover:bg-[#F2F4F6] hover:text-[#131516]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">配置リセット</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportBlueprintJson}
              title="現在のノード配置と遷移データをJSON形式で保存"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12px] font-medium text-[#323B43] hover:border-[#131516] hover:text-[#131516]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exportedNotice ? '保存しました' : 'JSON保存'}</span>
            </button>

            <a
              href="/"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] px-3 text-[12px] font-semibold text-[#131516] hover:border-[#131516] hover:bg-white"
            >
              <span>KIZASHI本体へ</span>
              <ExternalLink className="h-3.5 w-3.5 text-[#525B63]" />
            </a>
          </div>
        </div>
      </header>

      {/* Scenario Summary Strip */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E5E9EC] bg-[#FAFBFB] px-4 py-2 text-[12px] sm:px-6">
        <p className="text-[#454E56]">{scenario.summary}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[#6F7880]">
          <span>ノードクリック＝操作→AI処理→画面変化を確認</span>
          <span aria-hidden="true">·</span>
          <span>ドラッグで配置変更・背景ドラッグで移動</span>
        </div>
      </div>

      {/* Main Full-Viewport Split Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_396px] xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left: Interactive Infinite-Style Dot-Grid Canvas */}
        <section
          aria-label="インタラクティブ画面遷移キャンバス"
          className="relative flex min-h-[480px] flex-col overflow-hidden bg-[#F8F9FA]"
        >
          <div
            ref={stageRef}
            data-testid="flow-canvas-stage"
            onPointerDown={handleStagePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className={`relative flex-1 touch-none select-none overflow-hidden ${
              isPanning ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            style={{
              backgroundImage: 'radial-gradient(#CFD6DC 1px, transparent 1px)',
              backgroundSize: '22px 22px',
              backgroundPosition: `${transform.x % 22}px ${transform.y % 22}px`,
            }}
          >
            {/* Transformed World Space */}
            <div
              className="origin-top-left"
              style={{
                transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
                width: 1120,
                height: 600,
                position: 'relative',
              }}
            >
              {/* SVG Connectors Layer */}
              <svg
                width={1120}
                height={600}
                className="pointer-events-none absolute inset-0 overflow-visible"
                aria-hidden="true"
              >
                <defs>
                  {(['primary', 'signal', 'warning', 'muted'] as const).map((tone) => (
                    <marker
                      key={tone}
                      id={`arrow-${tone}`}
                      viewBox="0 0 10 10"
                      refX="8.5"
                      refY="5"
                      markerWidth="6.5"
                      markerHeight="6.5"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill={EDGE_TONE_STROKE[tone]} />
                    </marker>
                  ))}
                  <marker
                    id="arrow-active"
                    viewBox="0 0 10 10"
                    refX="8.5"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#087B65" />
                  </marker>
                </defs>

                {scenario.edges.map((edge) => {
                  const fromPos = positions[edge.from];
                  const toPos = positions[edge.to];
                  if (!fromPos || !toPos) return null;

                  const geom = computeBezierEdgePath(fromPos, toPos, NODE_WIDTH, NODE_HEIGHT);
                  const isConnectedToSelected =
                    edge.from === selectedNode.id || edge.to === selectedNode.id;
                  const isTraversed = edge.id === lastTraversedEdgeId;
                  const tone = edge.tone ?? 'primary';

                  const strokeColor =
                    isTraversed || isConnectedToSelected
                      ? tone === 'warning'
                        ? '#9A580D'
                        : '#087B65'
                      : EDGE_TONE_STROKE[tone];

                  const strokeWidth = isTraversed ? 3 : isConnectedToSelected ? 2.4 : 1.6;
                  const opacity = isTraversed || isConnectedToSelected ? 1 : 0.44;
                  const markerId =
                    isTraversed || (isConnectedToSelected && tone !== 'warning')
                      ? 'arrow-active'
                      : `arrow-${tone}`;

                  return (
                    <g key={edge.id} style={{ opacity }}>
                      <path
                        d={geom.d}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={strokeWidth}
                        strokeDasharray={tone === 'muted' ? '5 4' : undefined}
                        markerEnd={`url(#${markerId})`}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Interactive Edge Trigger Labels */}
              {scenario.edges.map((edge) => {
                const fromPos = positions[edge.from];
                const toPos = positions[edge.to];
                if (!fromPos || !toPos) return null;
                const geom = computeBezierEdgePath(fromPos, toPos, NODE_WIDTH, NODE_HEIGHT);
                const isConnected =
                  edge.from === selectedNode.id || edge.to === selectedNode.id;
                const isTraversed = edge.id === lastTraversedEdgeId;
                const isWarn = edge.tone === 'warning';

                return (
                  <button
                    key={`label-${edge.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectBranch(edge.id, edge.to);
                    }}
                    style={{
                      left: geom.labelX,
                      top: geom.labelY,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className={`absolute whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      isTraversed || isConnected
                        ? isWarn
                          ? 'z-20 border-[#E6C9A2] bg-[#FDF8F2] text-[#9A580D]'
                          : 'z-20 border-[#A7D8C9] bg-[#EDF7F4] text-[#087B65]'
                        : 'z-10 border-[#DFE3E6] bg-white/95 text-[#6F7880] hover:border-[#131516] hover:text-[#131516]'
                    }`}
                  >
                    {edge.triggerLabel}
                  </button>
                );
              })}

              {/* Draggable Interactive Nodes */}
              {scenario.nodes.map((node) => {
                const pos = positions[node.id] ?? { x: node.x, y: node.y };
                const kindMeta = FLOW_NODE_KIND_META[node.kind];
                const isSelected = node.id === selectedNode.id;
                const isOutcome = node.kind === 'outcome';
                const metricText = formatPublicMetric(node.liveMetricKey, liveMetrics);

                return (
                  <button
                    key={node.id}
                    type="button"
                    data-testid={`flow-node-${node.id}`}
                    aria-pressed={isSelected}
                    onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setIsPlaying(false);
                        setSelectedNodeId(node.id);
                      }
                    }}
                    style={{
                      left: pos.x,
                      top: pos.y,
                      width: NODE_WIDTH,
                      minHeight: NODE_HEIGHT,
                    }}
                    className={`absolute flex flex-col justify-between rounded-xl border p-3.5 text-left transition-shadow ${
                      isOutcome
                        ? 'bg-[#131516] text-white'
                        : 'bg-white text-[#131516]'
                    } ${
                      isSelected
                        ? 'z-30 border-[#087B65] ring-2 ring-[#087B65]/25 shadow-md'
                        : isOutcome
                          ? 'z-20 border-[#2E353B] hover:border-[#2EC492]'
                          : 'z-20 border-[#D5DCE2] hover:border-[#131516]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {node.stepNumber && (
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              isOutcome ? 'text-[#2EC492]' : 'text-[#087B65]'
                            }`}
                          >
                            {node.stepNumber}
                          </span>
                        )}
                        <span
                          aria-hidden="true"
                          className={isOutcome ? 'text-white/30' : 'text-[#CBD2D6]'}
                        >
                          ·
                        </span>
                        <span
                          className="truncate font-semibold"
                          style={{
                            color: isOutcome ? '#A3ACB3' : kindMeta.accentColor,
                          }}
                        >
                          {kindMeta.label}
                        </span>
                      </div>
                      {metricText && (
                        <span
                          className={`shrink-0 font-mono text-[10.5px] font-semibold tabular-nums ${
                            isOutcome ? 'text-[#2EC492]' : 'text-[#525B63]'
                          }`}
                        >
                          {metricText}
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5">
                      <div className="truncate text-[13.5px] font-bold tracking-tight">
                        {node.title}
                      </div>
                      <p
                        className={`mt-1 line-clamp-2 text-[11.5px] leading-snug ${
                          isOutcome ? 'text-[#C2C9CF]' : 'text-[#525B63]'
                        }`}
                      >
                        {node.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom Canvas Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DFE3E6] bg-white px-4 py-2 text-[11.5px]">
            <div className="flex min-w-0 items-center gap-2">
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-[#087B65]" aria-hidden="true" />
              <span className="truncate font-semibold text-[#131516]">
                選択中：{selectedNode.stepNumber ? `${selectedNode.stepNumber}. ` : ''}
                {selectedNode.title}
              </span>
              <span className="hidden text-[#6F7880] sm:inline">
                （{selectedNode.screenLabel}）
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] text-[#6F7880]">
              <span>Ctrl/Cmd + ホイールで拡大縮小</span>
              <span aria-hidden="true">·</span>
              <span>保存先：/flow-canvas/</span>
            </div>
          </div>
        </section>

        {/* Right: Action -> AI Agent -> Outcome Inspector */}
        <aside
          aria-label="ノード詳細インスペクター"
          className="flex min-h-0 flex-col border-t border-[#DFE3E6] bg-white lg:border-l lg:border-t-0"
        >
          <div className="shrink-0 border-b border-[#ECEFF1] bg-[#FAFBFB] px-5 py-4">
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span className="font-mono font-bold text-[#087B65]">
                STEP {selectedNode.stepNumber || '—'} ·{' '}
                {FLOW_NODE_KIND_META[selectedNode.kind].label}
              </span>
              {formatPublicMetric(selectedNode.liveMetricKey, liveMetrics) && (
                <span className="font-mono font-semibold tabular-nums text-[#2458A6]">
                  実データ：{formatPublicMetric(selectedNode.liveMetricKey, liveMetrics)}
                </span>
              )}
            </div>
            <h1 className="mt-1.5 text-[16px] font-bold tracking-tight text-[#131516]">
              {selectedNode.title}
            </h1>
            <p className="mt-0.5 text-[12px] text-[#525B63]">{selectedNode.screenLabel}</p>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* 1. User Action */}
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#131516]">
                <Hand className="h-3.5 w-3.5 text-[#2458A6]" aria-hidden="true" />
                <span>① ユーザーの操作（どう触るか）</span>
              </div>
              <p className="text-[12.5px] leading-relaxed text-[#323B43]">
                {selectedNode.userAction}
              </p>
            </div>

            {/* 2. Agent / System Behavior */}
            <div className="space-y-1 border-t border-[#ECEFF1] pt-3.5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#087B65]">
                <Cpu className="h-3.5 w-3.5 text-[#087B65]" aria-hidden="true" />
                <span>② 裏側のAI・システム処理</span>
              </div>
              <p className="text-[12.5px] leading-relaxed text-[#323B43]">
                {selectedNode.agentBehavior}
              </p>
            </div>

            {/* 3. Visible Outcome */}
            <div className="space-y-1 border-t border-[#ECEFF1] pt-3.5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#131516]">
                <Sparkles className="h-3.5 w-3.5 text-[#9A580D]" aria-hidden="true" />
                <span>③ 結果・画面の変化（どうなるか）</span>
              </div>
              <p className="text-[12.5px] leading-relaxed text-[#323B43]">
                {selectedNode.resultOutcome}
              </p>
            </div>

            {/* 4. Interactive Outgoing Branch Simulator */}
            {outgoingBranches.length > 0 && (
              <div className="space-y-2 border-t border-[#ECEFF1] pt-4">
                <div className="text-[11.5px] font-bold text-[#131516]">
                  ここからの操作分岐（クリックで次の状態へ遷移）
                </div>
                <div className="space-y-2">
                  {outgoingBranches.map(({ edge, targetNode }) => (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => handleSelectBranch(edge.id, targetNode.id)}
                      className="group flex w-full items-center justify-between gap-2.5 rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] px-3 py-2.5 text-left transition-colors hover:border-[#087B65] hover:bg-[#F2FAF7]"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#087B65]">
                          操作：{edge.triggerLabel}
                        </div>
                        <div className="mt-0.5 truncate text-[12.5px] font-bold text-[#131516]">
                          → {targetNode.title}
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-[#6F7880] transition-transform group-hover:translate-x-0.5 group-hover:text-[#087B65]" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Incoming Links */}
            {incomingBranches.length > 0 && (
              <div className="space-y-1.5 border-t border-[#ECEFF1] pt-3.5">
                <div className="text-[11px] font-semibold text-[#6F7880]">前のステップから戻る</div>
                <div className="flex flex-wrap gap-1.5">
                  {incomingBranches.map(({ edge, sourceNode }) => (
                    <button
                      key={`in-${edge.id}`}
                      type="button"
                      onClick={() => handleSelectBranch(edge.id, sourceNode.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#454E56] hover:border-[#131516] hover:text-[#131516]"
                    >
                      <ArrowLeft className="h-3 w-3" />
                      <span>{sourceNode.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Inspector Footer */}
          <div className="shrink-0 border-t border-[#ECEFF1] bg-[#FAFBFB] px-5 py-3.5">
            {selectedNode.liveActionTarget ? (
              <a
                href="/"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#131516] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#087B65]"
              >
                <span>KIZASHI本体でこの画面を開く</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : (
              <div className="text-center text-[11.5px] text-[#6F7880]">
                裏側で自動動作するAIステップです（ユーザー操作不要）
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
