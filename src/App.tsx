import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Loader2, Search, X } from 'lucide-react';
import { NeuralGraphCanvas } from './components/NeuralGraphCanvas';
import { OnboardingPanel } from './components/OnboardingPanel';
import { FileBreakdownPanel } from './components/FileBreakdownPanel';
import { DirectoryTreePanel } from './components/DirectoryTreePanel';
import { BlastRadiusPanel } from './components/BlastRadiusPanel';
import { CallPathPanel } from './components/CallPathPanel';
import type {
  BlastRadiusResponse,
  CallPathResponse,
  FileDetailResponse,
  GraphNode,
  NodeRole,
  RepoAnalysisResponse,
} from './types/repo';

type InspectorTab = 'onboarding' | 'blast' | 'trace' | 'breakdown' | 'files';

const CURATED_REPOS = [
  'pmndrs/zustand',
  'expressjs/express',
  'pallets/flask',
  'vitejs/vite',
  'facebook/react',
];

const ROLE_FILTERS: Array<{ id: NodeRole | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'entry', label: 'Entry' },
  { id: 'core', label: 'Core' },
  { id: 'api', label: 'API' },
  { id: 'ui', label: 'UI' },
  { id: 'config', label: 'Config' },
  { id: 'test', label: 'Tests' },
];

export default function App() {
  const repoInputRef = useRef<HTMLInputElement | null>(null);

  const [repoInput, setRepoInput] = useState('pmndrs/zustand');
  const [analysis, setAnalysis] = useState<RepoAnalysisResponse | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(true);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('onboarding');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusTrigger, setFocusTrigger] = useState<{ nodeId: string; nonce: number } | null>(null);

  const [activeRoleFilter, setActiveRoleFilter] = useState<NodeRole | 'all'>('all');
  const [nodeSearchQuery, setNodeSearchQuery] = useState('');

  // Onboarding tour state
  const [activePathId, setActivePathId] = useState<string | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [completedStepKeys, setCompletedStepKeys] = useState<Set<string>>(() => new Set());

  // Live file detail state
  const [fileDetail, setFileDetail] = useState<FileDetailResponse | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  // Blast-radius simulator state
  const [blastRadius, setBlastRadius] = useState<BlastRadiusResponse | null>(null);
  const [isSimulatingBlast, setIsSimulatingBlast] = useState(false);
  const [blastError, setBlastError] = useState<string | null>(null);

  // Call-path tracer state
  const [callPath, setCallPath] = useState<CallPathResponse | null>(null);
  const [activeCallPathStepIndex, setActiveCallPathStepIndex] = useState(0);
  const [isTracingCallPath, setIsTracingCallPath] = useState(false);
  const [callPathError, setCallPathError] = useState<string | null>(null);

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const n of analysis?.nodes ?? []) {
      map.set(n.id, n);
    }
    return map;
  }, [analysis]);

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null;

  const activeOnboardingPath = useMemo(() => {
    if (!analysis?.onboardingPaths.length) return null;
    return (
      analysis.onboardingPaths.find((p) => p.id === activePathId) ??
      analysis.onboardingPaths[0] ??
      null
    );
  }, [analysis, activePathId]);

  const loadFileDetail = useCallback(
    async (filePath: string, currentAnalysis: RepoAnalysisResponse | null) => {
      if (!currentAnalysis) return;
      setIsLoadingFile(true);
      setFileError(null);
      try {
        const knownPaths = currentAnalysis.nodes
          .filter((n) => n.type === 'blob')
          .map((n) => n.path);

        const res = await fetch('/api/repo/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: currentAnalysis.repo.owner,
            repo: currentAnalysis.repo.repo,
            branch: currentAnalysis.repo.defaultBranch,
            path: filePath,
            knownPaths,
          }),
        });
        const data = (await res.json()) as FileDetailResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load file breakdown.');
        }
        setFileDetail(data);
      } catch (err) {
        setFileDetail(null);
        setFileError(err instanceof Error ? err.message : 'Unable to fetch file.');
      } finally {
        setIsLoadingFile(false);
      }
    },
    []
  );

  const analyzeRepository = useCallback(async (targetRepo: string): Promise<RepoAnalysisResponse | null> => {
    const trimmed = targetRepo.trim();
    if (!trimmed) return null;

    setIsAnalyzing(true);
    setAnalyzeError(null);
    setSelectedNodeId(null);
    setFileDetail(null);
    setFileError(null);
    setBlastRadius(null);
    setBlastError(null);
    setCallPath(null);
    setCallPathError(null);
    setActiveCallPathStepIndex(0);
    setActiveRoleFilter('all');
    setNodeSearchQuery('');
    setActiveStepIndex(0);
    setCompletedStepKeys(new Set());

    try {
      const res = await fetch('/api/repo/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl: trimmed }),
      });
      const data = (await res.json()) as RepoAnalysisResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to analyze repository.');
      }
      setAnalysis(data);
      setRepoInput(data.repo.fullName);
      setActivePathId(data.onboardingPaths[0]?.id ?? null);
      setInspectorTab('onboarding');

      const firstStepPath = data.onboardingPaths[0]?.steps[0]?.filePath;
      if (firstStepPath) {
        setFocusTrigger({ nodeId: firstStepPath, nonce: Date.now() });
      }
      return data;
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Unable to analyze repository.');
      return null;
    } finally {
      setIsAnalyzing(false);
    }
  }, []);

  useEffect(() => {
    void analyzeRepository('pmndrs/zustand');
  }, [analyzeRepository]);

  const handleSelectNode = useCallback(
    (node: GraphNode, switchToBreakdown = true) => {
      setSelectedNodeId(node.id);
      setFocusTrigger({ nodeId: node.id, nonce: Date.now() });
      if (switchToBreakdown) {
        setInspectorTab('breakdown');
      }
      if (node.type === 'blob') {
        void loadFileDetail(node.path, analysis);
      } else {
        setFileDetail(null);
        setFileError(null);
      }
    },
    [analysis, loadFileDetail]
  );

  const handleSelectNodeByPath = useCallback(
    (filePath: string, switchToBreakdown = true) => {
      const node = nodeMap.get(filePath);
      if (node) {
        handleSelectNode(node, switchToBreakdown);
      }
    },
    [nodeMap, handleSelectNode]
  );

  const handleSelectOnboardingStep = useCallback(
    (pathId: string, stepIndex: number, filePath: string, openBreakdown = false) => {
      setActivePathId(pathId);
      setActiveStepIndex(stepIndex);
      setSelectedNodeId(filePath);
      setFocusTrigger({ nodeId: filePath, nonce: Date.now() });
      if (openBreakdown) {
        setInspectorTab('breakdown');
        const node = nodeMap.get(filePath);
        if (node && node.type === 'blob') {
          void loadFileDetail(node.path, analysis);
        }
      }
    },
    [analysis, loadFileDetail, nodeMap]
  );

  const handleToggleStepComplete = useCallback((stepKey: string) => {
    setCompletedStepKeys((prev) => {
      const next = new Set(prev);
      if (next.has(stepKey)) next.delete(stepKey);
      else next.add(stepKey);
      return next;
    });
  }, []);

  const runBlastRadius = useCallback(
    async (input: string, overrideRepo?: RepoAnalysisResponse) => {
      const targetAnalysis = overrideRepo ?? analysis;
      if (!targetAnalysis) return;

      setInspectorTab('blast');
      setIsSimulatingBlast(true);
      setBlastError(null);
      setCallPath(null);
      setCallPathError(null);

      try {
        const indexedPaths = targetAnalysis.nodes
          .filter((n) => n.type === 'blob')
          .map((n) => n.path);

        const res = await fetch('/api/repo/blast-radius', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: targetAnalysis.repo.owner,
            repo: targetAnalysis.repo.repo,
            branch: targetAnalysis.repo.defaultBranch,
            input,
            indexedPaths,
            links: targetAnalysis.links,
          }),
        });

        const data = (await res.json()) as BlastRadiusResponse & {
          error?: string;
          switchRepo?: string;
        };

        if (res.status === 409 && data.switchRepo && !overrideRepo) {
          const switched = await analyzeRepository(data.switchRepo);
          if (switched) {
            await runBlastRadius(input, switched);
          }
          return;
        }

        if (!res.ok) {
          throw new Error(data.error || 'Failed to simulate blast radius.');
        }

        setBlastRadius(data);
        setInspectorTab('blast');
        const epicenter = data.epicenterPaths[0] ?? data.impactedNodes[0]?.filePath;
        if (epicenter) {
          setSelectedNodeId(epicenter);
          setFocusTrigger({ nodeId: epicenter, nonce: Date.now() });
        }
      } catch (err) {
        setBlastError(err instanceof Error ? err.message : 'Unable to simulate blast radius.');
      } finally {
        setIsSimulatingBlast(false);
      }
    },
    [analysis, analyzeRepository]
  );

  const runTraceCallPath = useCallback(
    async (params: { query?: string; startFilePath?: string }) => {
      if (!analysis) return;

      setInspectorTab('trace');
      setIsTracingCallPath(true);
      setCallPathError(null);
      setBlastRadius(null);
      setBlastError(null);

      try {
        const indexedPaths = analysis.nodes
          .filter((n) => n.type === 'blob')
          .map((n) => n.path);

        const res = await fetch('/api/repo/trace-path', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: analysis.repo.owner,
            repo: analysis.repo.repo,
            branch: analysis.repo.defaultBranch,
            query: params.query,
            startFilePath: params.startFilePath,
            architectureOverview: analysis.architectureOverview,
            indexedPaths,
            links: analysis.links,
          }),
        });

        const data = (await res.json()) as CallPathResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to trace call path.');
        }

        setCallPath(data);
        setActiveCallPathStepIndex(0);
        setInspectorTab('trace');
        const firstFile = data.steps[0]?.filePath;
        if (firstFile) {
          setSelectedNodeId(firstFile);
          setFocusTrigger({ nodeId: firstFile, nonce: Date.now() });
        }
      } catch (err) {
        setCallPathError(err instanceof Error ? err.message : 'Unable to trace call path.');
      } finally {
        setIsTracingCallPath(false);
      }
    },
    [analysis]
  );

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void analyzeRepository(repoInput);
  };

  return (
    <div className="flex min-h-screen lg:h-screen flex-col bg-[#0B0F17] text-slate-100 lg:overflow-hidden">
      {/* Strict 3-Zone Top Bar */}
      <header className="flex h-14 items-center justify-between gap-8 border-b border-white/10 bg-[#0B0F17] px-5 shrink-0">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setSelectedNodeId(null);
            setFocusTrigger({ nodeId: '__root__', nonce: Date.now() });
          }}
          className="flex items-center gap-2.5 text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-sky-400 shrink-0"
          >
            <circle cx="12" cy="12" r="3" fill="currentColor" />
            <circle cx="5" cy="6" r="2" stroke="currentColor" strokeWidth="1.75" />
            <circle cx="19" cy="6" r="2" stroke="currentColor" strokeWidth="1.75" />
            <circle cx="12" cy="20" r="2" stroke="currentColor" strokeWidth="1.75" />
            <path
              d="M6.6 7.4L10 10.3M17.4 7.4L14 10.3M12 15V18"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span>Repo3D</span>
        </a>

        <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-slate-400">
          <button
            type="button"
            onClick={() => setInspectorTab('onboarding')}
            className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
              inspectorTab === 'onboarding' ? 'text-slate-100 underline underline-offset-4 decoration-sky-400' : ''
            }`}
          >
            Onboarding
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('blast')}
            className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
              inspectorTab === 'blast' ? 'text-slate-100 underline underline-offset-4 decoration-rose-400' : ''
            }`}
          >
            Blast Radius
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('trace')}
            className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
              inspectorTab === 'trace' ? 'text-slate-100 underline underline-offset-4 decoration-cyan-400' : ''
            }`}
          >
            Call Tracer
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('breakdown')}
            className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
              inspectorTab === 'breakdown' ? 'text-slate-100 underline underline-offset-4 decoration-sky-400' : ''
            }`}
          >
            File Breakdown
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('files')}
            className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
              inspectorTab === 'files' ? 'text-slate-100 underline underline-offset-4 decoration-sky-400' : ''
            }`}
          >
            Files
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              repoInputRef.current?.focus();
              repoInputRef.current?.select();
            }}
            className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 rounded-md hover:bg-sky-300 transition-colors whitespace-nowrap shrink-0"
          >
            Load Repository
          </button>
        </div>
      </header>

      {/* Workspace Control Strip */}
      <div className="border-b border-white/10 bg-[#0F1521] px-5 py-2.5 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* GitHub Repo Input Form */}
          <form onSubmit={handleFormSubmit} className="flex flex-1 min-w-[280px] max-w-2xl items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                ref={repoInputRef}
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="Paste any public GitHub URL or owner/repo (e.g. vercel/next.js)"
                aria-label="GitHub repository URL or owner/repo"
                className="w-full rounded-md border border-white/10 bg-[#0B0F17] pl-8 pr-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={isAnalyzing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-slate-800 text-slate-100 border border-white/10 rounded-md hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {isAnalyzing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isAnalyzing ? 'Mapping...' : 'Map Repo'}
            </button>
          </form>

          {/* Curated Public Repo Presets */}
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs">
            <span className="text-slate-500 whitespace-nowrap shrink-0 mr-1">Examples:</span>
            {CURATED_REPOS.map((slug) => {
              const isCurrent = analysis?.repo.fullName.toLowerCase() === slug.toLowerCase();
              return (
                <button
                  key={slug}
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => {
                    setRepoInput(slug);
                    void analyzeRepository(slug);
                  }}
                  className={`px-2.5 py-1 font-mono text-[11px] rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    isCurrent
                      ? 'bg-sky-500/15 text-sky-300 border border-sky-400/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  }`}
                >
                  {slug}
                </button>
              );
            })}
          </div>
        </div>

        {/* Repository Telemetry Summary & Graph Filter Row */}
        {analysis && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/[0.06]">
            {/* Unboxed Metadata Readout */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400 min-w-0">
              <a
                href={analysis.repo.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono font-semibold text-slate-100 hover:text-sky-300 transition-colors"
              >
                {analysis.repo.fullName}
                <ExternalLink className="h-3 w-3 text-slate-500" />
              </a>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{analysis.repo.stars.toLocaleString()} stars</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{analysis.repo.forks.toLocaleString()} forks</span>
              <span aria-hidden="true">·</span>
              <span>{analysis.repo.language}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {analysis.repo.indexedNodesCount} of {analysis.repo.totalFilesInTree} files mapped
              </span>
            </div>

            {/* Interactive Filter Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-0.5 bg-[#0B0F17] p-0.5 border border-white/10 rounded-md overflow-x-auto">
                {ROLE_FILTERS.map((rf) => (
                  <button
                    key={rf.id}
                    type="button"
                    onClick={() => setActiveRoleFilter(rf.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      activeRoleFilter === rf.id
                        ? 'bg-slate-800 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {rf.label}
                  </button>
                ))}
              </div>

              <div className="relative w-44">
                <input
                  type="text"
                  value={nodeSearchQuery}
                  onChange={(e) => setNodeSearchQuery(e.target.value)}
                  placeholder="Highlight node..."
                  aria-label="Highlight node in graph"
                  className="w-full rounded-md border border-white/10 bg-[#0B0F17] px-2.5 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none pr-6"
                />
                {nodeSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setNodeSearchQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                    aria-label="Clear search"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Split Workspace */}
      <main className="flex flex-1 flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left / Center: D3.js Force-Directed 3D Neural Graph */}
        <section className="relative flex-1 min-h-[460px] lg:min-h-0 overflow-hidden">
          {analyzeError && !analysis ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center space-y-3">
              <div className="max-w-md border border-rose-500/30 bg-rose-500/10 p-5 rounded-lg space-y-3">
                <h2 className="text-sm font-semibold text-rose-200">Unable to Map Repository</h2>
                <p className="text-xs text-rose-200/90 leading-relaxed">{analyzeError}</p>
                <button
                  type="button"
                  onClick={() => void analyzeRepository(repoInput)}
                  className="px-3.5 py-1.5 text-xs font-medium bg-slate-800 text-slate-100 rounded-md hover:bg-slate-700 transition-colors"
                >
                  Try Again
                </button>
              </div>
            </div>
          ) : analysis ? (
            <>
              <NeuralGraphCanvas
                nodes={analysis.nodes}
                links={analysis.links}
                selectedNodeId={selectedNodeId}
                activeRoleFilter={activeRoleFilter}
                searchQuery={nodeSearchQuery}
                activeOnboardingPath={
                  inspectorTab === 'onboarding' ? activeOnboardingPath : null
                }
                activeOnboardingStepIndex={activeStepIndex}
                blastRadius={blastRadius}
                callPath={callPath}
                activeCallPathStepIndex={activeCallPathStepIndex}
                focusTrigger={focusTrigger}
                onSelectNode={(n) => handleSelectNode(n, true)}
                onClearOverlay={() => {
                  setBlastRadius(null);
                  setCallPath(null);
                }}
              />
              {isAnalyzing && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B0F17]/75 backdrop-blur-xs">
                  <div className="flex items-center gap-3 border border-white/10 bg-[#111827] px-5 py-3.5 rounded-lg text-xs text-slate-200">
                    <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                    <span>Fetching GitHub tree, resolving imports, and building onboarding paths...</span>
                  </div>
                </div>
              )}
              {analyzeError && (
                <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 border border-rose-500/30 bg-[#111827]/95 px-4 py-2 rounded-lg text-xs text-rose-200">
                  {analyzeError}
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full items-center justify-center">
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                <span>Building neural graph from GitHub repository...</span>
              </div>
            </div>
          )}
        </section>

        {/* Right Inspector Drawer */}
        <aside className="flex w-full lg:w-[420px] xl:w-[450px] flex-col border-t lg:border-t-0 lg:border-l border-white/10 bg-[#111827] shrink-0 max-h-[600px] lg:max-h-none overflow-hidden">
          {/* Inspector Tabs */}
          <div className="flex items-center border-b border-white/10 px-4 pt-2.5 gap-3.5 overflow-x-auto shrink-0">
            <button
              type="button"
              onClick={() => setInspectorTab('onboarding')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                inspectorTab === 'onboarding'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Onboarding
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('blast')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                inspectorTab === 'blast'
                  ? 'border-rose-400 text-rose-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Blast Radius
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('trace')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                inspectorTab === 'trace'
                  ? 'border-cyan-400 text-cyan-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Call Tracer
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('breakdown')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                inspectorTab === 'breakdown'
                  ? 'border-sky-400 text-sky-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Breakdown
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('files')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                inspectorTab === 'files'
                  ? 'border-sky-400 text-sky-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Files ({analysis?.nodes.filter((n) => n.role !== 'root').length ?? 0})
            </button>
          </div>

          {/* Active Inspector Content */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {!analysis ? (
              <div className="p-5 space-y-3 animate-pulse">
                <div className="h-4 w-2/3 rounded bg-slate-800" />
                <div className="h-3 w-full rounded bg-slate-800/80" />
                <div className="h-3 w-4/5 rounded bg-slate-800/80" />
                <div className="pt-4 space-y-2">
                  <div className="h-14 rounded bg-slate-800/60" />
                  <div className="h-14 rounded bg-slate-800/60" />
                  <div className="h-14 rounded bg-slate-800/60" />
                </div>
              </div>
            ) : inspectorTab === 'onboarding' ? (
              <OnboardingPanel
                architectureOverview={analysis.architectureOverview}
                subsystems={analysis.subsystems}
                onboardingPaths={analysis.onboardingPaths}
                activePathId={activeOnboardingPath?.id ?? null}
                activeStepIndex={activeStepIndex}
                completedStepKeys={completedStepKeys}
                selectedFilePath={selectedNode?.path ?? null}
                aiWarning={analysis.aiWarning}
                onSelectPath={(pathId) => {
                  setActivePathId(pathId);
                  setActiveStepIndex(0);
                  const found = analysis.onboardingPaths.find((p) => p.id === pathId);
                  const first = found?.steps[0]?.filePath;
                  if (first) {
                    setSelectedNodeId(first);
                    setFocusTrigger({ nodeId: first, nonce: Date.now() });
                  }
                }}
                onSelectStep={handleSelectOnboardingStep}
                onToggleStepComplete={handleToggleStepComplete}
                onFocusFilePath={(fp) => handleSelectNodeByPath(fp, true)}
              />
            ) : inspectorTab === 'blast' ? (
              <BlastRadiusPanel
                repoFullName={analysis.repo.fullName}
                selectedNode={selectedNode}
                keyNodes={analysis.nodes.filter(
                  (n) => n.type === 'blob' && (n.role === 'entry' || n.role === 'core' || n.role === 'api')
                )}
                blastRadius={blastRadius}
                isSimulating={isSimulatingBlast}
                error={blastError}
                onSimulate={(input) => void runBlastRadius(input)}
                onFocusFilePath={(fp, openBreakdown = false) =>
                  handleSelectNodeByPath(fp, openBreakdown)
                }
                onClear={() => {
                  setBlastRadius(null);
                  setBlastError(null);
                }}
              />
            ) : inspectorTab === 'trace' ? (
              <CallPathPanel
                repoFullName={analysis.repo.fullName}
                selectedNode={selectedNode}
                callPath={callPath}
                activeStepIndex={activeCallPathStepIndex}
                isTracing={isTracingCallPath}
                error={callPathError}
                onTrace={(params) => void runTraceCallPath(params)}
                onSelectStepIndex={(idx, fp, openBreakdown = false) => {
                  setActiveCallPathStepIndex(idx);
                  handleSelectNodeByPath(fp, openBreakdown);
                }}
                onClear={() => {
                  setCallPath(null);
                  setCallPathError(null);
                }}
              />
            ) : inspectorTab === 'breakdown' ? (
              <FileBreakdownPanel
                selectedNode={selectedNode}
                allNodes={analysis.nodes}
                fileDetail={fileDetail}
                isLoadingFile={isLoadingFile}
                fileError={fileError}
                repoFullName={analysis.repo.fullName}
                architectureOverview={analysis.architectureOverview}
                onSelectNodeByPath={(fp) => handleSelectNodeByPath(fp, true)}
                onRetryLoadFile={(fp) => void loadFileDetail(fp, analysis)}
                onSimulateBlastRadius={(fp) => void runBlastRadius(fp)}
                onTraceCallPath={(fp) => void runTraceCallPath({ startFilePath: fp })}
              />
            ) : (
              <DirectoryTreePanel
                nodes={analysis.nodes}
                selectedNodeId={selectedNodeId}
                searchQuery={nodeSearchQuery}
                onSearchChange={setNodeSearchQuery}
                onSelectNode={(n) => handleSelectNode(n, true)}
              />
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
