import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Loader2,
  Menu,
  Moon,
  Network,
  PanelRightClose,
  PanelRightOpen,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { NeuralGraphCanvas } from './components/NeuralGraphCanvas';
import { OnboardingPanel } from './components/OnboardingPanel';
import { FileBreakdownPanel } from './components/FileBreakdownPanel';
import { DirectoryTreePanel } from './components/DirectoryTreePanel';
import { BlastRadiusPanel } from './components/BlastRadiusPanel';
import { CallPathPanel } from './components/CallPathPanel';
import { parseJsonResponse } from './utils/http';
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

const INSPECTOR_TAB_LABELS: Record<InspectorTab, string> = {
  onboarding: 'Onboarding',
  blast: 'Blast radius',
  trace: 'Call tracer',
  breakdown: 'File breakdown',
  files: 'Files',
};

export default function App() {
  const repoInputRef = useRef<HTMLInputElement | null>(null);
  const nodeSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Theme & responsive layout state (71UI Core Light default, designed Dark mode toggle)
  const [isDark, setIsDark] = useState(false);
  const [mobilePane, setMobilePane] = useState<'graph' | 'inspector'>('graph');
  const [isInspectorCollapsed, setIsInspectorCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  // Sync theme attribute cleanly with 1-frame transition suppression (71UI Motion Rule 11)
  const toggleTheme = useCallback(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    setIsDark((prev) => {
      const next = !prev;
      if (next) {
        root.classList.add('dark');
        root.setAttribute('data-theme', 'dark');
      } else {
        root.classList.remove('dark');
        root.setAttribute('data-theme', 'light');
      }
      return next;
    });
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
  }, []);

  // Keyboard shortcuts: Cmd/Ctrl+K focuses repo search; Escape closes mobile sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        repoInputRef.current?.focus();
        repoInputRef.current?.select();
      } else if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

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
        const data = await parseJsonResponse<FileDetailResponse>(
          res,
          'Failed to load file breakdown.'
        );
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
      const data = await parseJsonResponse<RepoAnalysisResponse>(
        res,
        'Failed to analyze repository.'
      );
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
        setIsInspectorCollapsed(false);
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setMobilePane('inspector');
        }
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
      setIsInspectorCollapsed(false);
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

        const data = await parseJsonResponse<
          BlastRadiusResponse & { switchRepo?: string }
        >(res, 'Failed to simulate blast radius.');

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
      setIsInspectorCollapsed(false);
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

        const data = await parseJsonResponse<CallPathResponse>(
          res,
          'Failed to trace call path.'
        );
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

  const selectDestination = (tab: InspectorTab) => {
    setInspectorTab(tab);
    setIsInspectorCollapsed(false);
    setMobilePane('inspector');
    setMobileMenuOpen(false);
  };

  const indexedItemCount = analysis?.nodes.filter((n) => n.role !== 'root').length ?? 0;

  return (
    <div className="flex min-h-[100dvh] lg:h-[100dvh] flex-col bg-[var(--color-canvas)] text-[var(--color-ink)] lg:overflow-hidden">
      <a href="#main" className="skip-link">
        Skip to workspace
      </a>

      {/* Top Navigation Bar (56px, Playbook F) */}
      <header className="relative z-20 flex h-14 items-center justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-4 sm:px-5 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="ui-control flex md:hidden h-11 w-11 -ml-2 items-center justify-center rounded-[10px] text-[var(--color-ink-strong)] hover:bg-[var(--color-surface-2)]"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" strokeWidth={1.75} />
            ) : (
              <Menu className="h-5 w-5" strokeWidth={1.75} />
            )}
          </button>

          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setSelectedNodeId(null);
              setFocusTrigger({ nodeId: '__root__', nonce: Date.now() });
              setMobilePane('graph');
            }}
            className="flex items-center gap-2.5 text-[16px] leading-[20px] font-medium tracking-[-0.015em] text-[var(--color-ink-strong)] whitespace-nowrap shrink-0"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-[var(--color-primary)] shrink-0"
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
            <span>Gitlens</span>
          </a>
        </div>

        {/* Desktop & Tablet Primary Navigation */}
        <nav aria-label="Workspace tools" className="hidden md:flex items-center gap-5 lg:gap-6">
          {(['onboarding', 'blast', 'trace', 'breakdown', 'files'] as InspectorTab[]).map((tab) => {
            const isActive = inspectorTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => selectDestination(tab)}
                className={`ui-surface-link relative h-14 flex items-center text-[13px] font-medium whitespace-nowrap shrink-0 border-b-2 ${
                  isActive
                    ? 'border-[var(--color-primary)] text-[var(--color-ink-strong)]'
                    : 'border-transparent text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                }`}
              >
                {INSPECTOR_TAB_LABELS[tab]}
              </button>
            );
          })}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            className="ui-control flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)]"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? (
              <Sun className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Moon className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsInspectorCollapsed((v) => !v)}
            className="ui-control hidden lg:flex h-8 w-8 items-center justify-center rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)]"
            aria-label={isInspectorCollapsed ? 'Show inspector drawer' : 'Hide inspector drawer'}
            title={isInspectorCollapsed ? 'Show inspector drawer' : 'Hide inspector drawer'}
          >
            {isInspectorCollapsed ? (
              <PanelRightOpen className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <PanelRightClose className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              repoInputRef.current?.focus();
              repoInputRef.current?.select();
            }}
            className="ui-control flex h-11 sm:h-8 items-center px-3.5 text-[13px] font-medium bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-[10px] hover:bg-[var(--color-primary-hover)] whitespace-nowrap shrink-0"
          >
            Load repo
          </button>
        </div>
      </header>

      {/* Mobile Navigation Sheet (< md) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 top-14 z-50 flex flex-col bg-[var(--color-canvas)] md:hidden border-t border-[var(--color-hairline)] p-4 justify-between"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile workspace navigation"
        >
          <div className="space-y-1">
            <div className="px-2 pb-2 text-xs font-medium text-[var(--color-ink-subtle)]">
              Workspace views
            </div>
            {(['onboarding', 'blast', 'trace', 'breakdown', 'files'] as InspectorTab[]).map((tab) => {
              const isActive = inspectorTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => selectDestination(tab)}
                  className={`ui-control flex w-full h-12 items-center justify-between px-3 rounded-[10px] text-[16px] font-medium ${
                    isActive
                      ? 'bg-[var(--color-surface-2)] text-[var(--color-ink-strong)]'
                      : 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
                  }`}
                >
                  <span>{INSPECTOR_TAB_LABELS[tab]}</span>
                  {tab === 'files' && (
                    <span className="font-mono text-xs text-[var(--color-ink-subtle)] tabular-nums">
                      {indexedItemCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              repoInputRef.current?.focus();
              repoInputRef.current?.select();
            }}
            className="ui-control flex h-12 w-full items-center justify-center rounded-[12px] bg-[var(--color-primary)] text-[15px] font-medium text-[var(--color-on-primary)]"
          >
            Load repository
          </button>
        </div>
      )}

      {/* Workspace Control Strip */}
      <section
        aria-label="Repository controls and filters"
        className="border-b border-[var(--color-hairline)] bg-[var(--color-surface)] px-4 sm:px-5 py-3 shrink-0 space-y-2.5"
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
          {/* GitHub Repo Input Form */}
          <form onSubmit={handleFormSubmit} className="flex flex-1 min-w-0 xl:max-w-2xl items-center gap-2">
            <label htmlFor="github-repo-input" className="sr-only">
              GitHub repository URL or owner/repo
            </label>
            <div className="relative flex-1 min-w-0">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-ink-subtle)]"
                strokeWidth={1.75}
              />
              <input
                id="github-repo-input"
                ref={repoInputRef}
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="Paste any public GitHub URL or owner/repo (e.g. vercel/next.js)"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-11 sm:h-8 rounded-[8px] border border-[var(--color-control-border)] bg-[var(--color-canvas)] pl-9 pr-3 sm:pr-12 font-mono text-base sm:text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-subtle)]"
              />
              <kbd className="pointer-events-none hidden sm:inline-flex items-center h-5 px-1.5 rounded-[4px] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[11px] font-medium text-[var(--color-ink-subtle)] absolute right-2 top-1/2 -translate-y-1/2">
                ⌘K
              </kbd>
            </div>
            <button
              type="submit"
              disabled={isAnalyzing}
              aria-busy={isAnalyzing}
              className="ui-control flex h-11 sm:h-8 items-center gap-1.5 px-3.5 text-[13px] font-medium bg-[var(--color-inverse)] text-[var(--color-on-inverse)] rounded-[10px] hover:bg-[var(--color-inverse-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isAnalyzing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isAnalyzing ? 'Mapping…' : 'Map repo'}
            </button>
          </form>

          {/* Curated Public Repo Presets */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
            <span className="text-xs font-medium text-[var(--color-ink-subtle)] whitespace-nowrap shrink-0 mr-1">
              Examples
            </span>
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
                  className={`ui-control h-8 sm:h-7 px-2.5 font-mono text-xs rounded-full border whitespace-nowrap shrink-0 disabled:opacity-50 ${
                    isCurrent
                      ? 'bg-[var(--color-inverse)] border-[var(--color-inverse)] text-[var(--color-on-inverse)]'
                      : 'bg-[var(--color-canvas)] border-[var(--color-hairline)] text-[var(--color-ink)] hover:bg-[var(--color-surface-2)]'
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
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2 border-t border-[var(--color-hairline)]">
            {/* Unboxed Metadata Readout */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--color-ink-subtle)] min-w-0">
              <a
                href={analysis.repo.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono font-medium text-[var(--color-ink-strong)] hover:text-[var(--color-link)] transition-colors duration-150"
              >
                {analysis.repo.fullName}
                <ExternalLink className="h-3 w-3 text-[var(--color-ink-subtle)]" strokeWidth={1.75} />
              </a>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{analysis.repo.stars.toLocaleString()} stars</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{analysis.repo.forks.toLocaleString()} forks</span>
              <span aria-hidden="true">·</span>
              <span>{analysis.repo.language}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-medium text-[var(--color-ink)]">
                {analysis.repo.indexedNodesCount} of {analysis.repo.totalFilesInTree} files mapped
              </span>
            </div>

            {/* Interactive Filter Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter graph nodes by role"
                className="flex items-center gap-0.5 bg-[var(--color-surface-2)] p-0.5 border border-[var(--color-hairline)] rounded-[10px] overflow-x-auto max-w-full"
              >
                {ROLE_FILTERS.map((rf) => (
                  <button
                    key={rf.id}
                    type="button"
                    aria-pressed={activeRoleFilter === rf.id}
                    onClick={() => setActiveRoleFilter(rf.id)}
                    className={`ui-control h-7 px-2.5 text-xs font-medium rounded-[8px] whitespace-nowrap shrink-0 ${
                      activeRoleFilter === rf.id
                        ? 'bg-[var(--color-canvas)] text-[var(--color-ink-strong)] shadow-[var(--shadow-ring)]'
                        : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                    }`}
                  >
                    {rf.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-48">
                <label htmlFor="highlight-node-input" className="sr-only">
                  Highlight node in graph
                </label>
                <input
                  id="highlight-node-input"
                  ref={nodeSearchInputRef}
                  type="text"
                  value={nodeSearchQuery}
                  onChange={(e) => setNodeSearchQuery(e.target.value)}
                  placeholder="Highlight node..."
                  className="w-full h-10 sm:h-8 rounded-[8px] border border-[var(--color-control-border)] bg-[var(--color-canvas)] px-2.5 pr-7 text-base sm:text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-subtle)]"
                />
                {nodeSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setNodeSearchQuery('')}
                    className="ui-control absolute right-1.5 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]"
                    aria-label="Clear node highlight"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Mobile / Tablet Pane Switcher (< lg) */}
      <div className="flex lg:hidden items-center gap-1.5 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-4 py-2 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('graph')}
          className={`ui-control flex flex-1 h-11 items-center justify-center gap-2 rounded-[10px] text-[13px] font-medium ${
            mobilePane === 'graph'
              ? 'bg-[var(--color-surface-2)] text-[var(--color-ink-strong)] shadow-[var(--shadow-ring)]'
              : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
          }`}
        >
          <Network className="h-4 w-4" strokeWidth={1.75} />
          <span>Neural graph</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('inspector')}
          className={`ui-control flex flex-1 h-11 items-center justify-center gap-2 rounded-[10px] text-[13px] font-medium ${
            mobilePane === 'inspector'
              ? 'bg-[var(--color-surface-2)] text-[var(--color-ink-strong)] shadow-[var(--shadow-ring)]'
              : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
          <span>{INSPECTOR_TAB_LABELS[inspectorTab]}</span>
        </button>
      </div>

      {/* Main Split Workspace */}
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col lg:flex-row min-h-0 overflow-hidden outline-none">
        {/* Left / Center: D3.js Force-Directed 3D Neural Graph */}
        <section
          aria-label="Interactive repository graph"
          className={`relative flex-1 min-h-[420px] lg:min-h-0 overflow-hidden ${
            mobilePane === 'graph' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {analyzeError && !analysis ? (
            <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
              <div
                role="alert"
                className="max-w-md border border-[var(--color-hairline-strong)] bg-[var(--color-danger-fill)] p-5 rounded-[12px] space-y-3"
              >
                <h2 className="text-[16px] leading-[20px] font-medium text-[var(--color-on-danger)]">
                  Unable to map repository
                </h2>
                <p className="text-[13px] leading-[18px] text-[var(--color-on-danger)]">{analyzeError}</p>
                <button
                  type="button"
                  onClick={() => void analyzeRepository(repoInput)}
                  className="ui-control h-10 sm:h-8 px-3.5 text-[13px] font-medium bg-[var(--color-canvas)] text-[var(--color-ink-strong)] border border-[var(--color-hairline-strong)] rounded-[10px] hover:bg-[var(--color-surface-2)]"
                >
                  Try again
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
                isDark={isDark}
                onSelectNode={(n) => handleSelectNode(n, true)}
                onClearOverlay={() => {
                  setBlastRadius(null);
                  setCallPath(null);
                }}
              />
              {isAnalyzing && (
                <div
                  role="status"
                  className="glass-chrome absolute inset-0 z-20 flex items-center justify-center px-4"
                >
                  <div className="flex items-center gap-3 border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-5 py-3.5 rounded-[12px] shadow-[var(--shadow-md)] text-[13px] font-medium text-[var(--color-ink-strong)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--color-primary)] shrink-0" />
                    <span>Fetching GitHub tree, resolving imports, and building onboarding paths…</span>
                  </div>
                </div>
              )}
              {analyzeError && (
                <div
                  role="alert"
                  className="absolute top-4 left-1/2 -translate-x-1/2 z-20 border border-[var(--color-hairline-strong)] bg-[var(--color-danger-fill)] px-4 py-2 rounded-[10px] shadow-[var(--shadow-sm)] text-xs font-medium text-[var(--color-on-danger)]"
                >
                  {analyzeError}
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full w-full items-center justify-center px-6" role="status">
              <div className="flex items-center gap-3 text-[13px] text-[var(--color-ink-subtle)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--color-primary)]" />
                <span>Building neural graph from GitHub repository…</span>
              </div>
            </div>
          )}
        </section>

        {/* Right Inspector Drawer */}
        {!isInspectorCollapsed && (
          <aside
            aria-label="Repository inspector"
            className={`w-full lg:w-[420px] xl:w-[450px] flex-col border-t lg:border-t-0 lg:border-l border-[var(--color-hairline)] bg-[var(--color-canvas)] shrink-0 overflow-hidden ${
              mobilePane === 'inspector' ? 'flex flex-1 min-h-0' : 'hidden lg:flex'
            }`}
          >
            {/* Inspector Tabs (Underline style per 71UI Dense App spec) */}
            <div
              role="tablist"
              aria-label="Inspector sections"
              className="flex items-center border-b border-[var(--color-hairline)] bg-[var(--color-surface)] px-4 gap-4 overflow-x-auto shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'onboarding'}
                onClick={() => setInspectorTab('onboarding')}
                className={`ui-surface-link h-11 sm:h-10 text-[13px] font-medium border-b-2 whitespace-nowrap shrink-0 ${
                  inspectorTab === 'onboarding'
                    ? 'border-[var(--color-ink-strong)] text-[var(--color-ink-strong)]'
                    : 'border-transparent text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                }`}
              >
                Onboarding
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'blast'}
                onClick={() => setInspectorTab('blast')}
                className={`ui-surface-link h-11 sm:h-10 text-[13px] font-medium border-b-2 whitespace-nowrap shrink-0 ${
                  inspectorTab === 'blast'
                    ? 'border-[var(--color-danger)] text-[var(--color-ink-strong)]'
                    : 'border-transparent text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                }`}
              >
                Blast radius
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'trace'}
                onClick={() => setInspectorTab('trace')}
                className={`ui-surface-link h-11 sm:h-10 text-[13px] font-medium border-b-2 whitespace-nowrap shrink-0 ${
                  inspectorTab === 'trace'
                    ? 'border-[var(--color-primary)] text-[var(--color-ink-strong)]'
                    : 'border-transparent text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                }`}
              >
                Call tracer
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'breakdown'}
                onClick={() => setInspectorTab('breakdown')}
                className={`ui-surface-link h-11 sm:h-10 text-[13px] font-medium border-b-2 whitespace-nowrap shrink-0 ${
                  inspectorTab === 'breakdown'
                    ? 'border-[var(--color-ink-strong)] text-[var(--color-ink-strong)]'
                    : 'border-transparent text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                }`}
              >
                Breakdown
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'files'}
                onClick={() => setInspectorTab('files')}
                className={`ui-surface-link h-11 sm:h-10 text-[13px] font-medium border-b-2 whitespace-nowrap shrink-0 tabular-nums ${
                  inspectorTab === 'files'
                    ? 'border-[var(--color-ink-strong)] text-[var(--color-ink-strong)]'
                    : 'border-transparent text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                }`}
              >
                Files ({indexedItemCount})
              </button>
            </div>

            {/* Active Inspector Content */}
            <div className="flex-1 min-h-0 overflow-hidden">
              {!analysis ? (
                <div className="p-5 space-y-3 animate-pulse" role="status" aria-label="Loading repository analysis">
                  <div className="h-4 w-2/3 rounded bg-[var(--color-surface-2)]" />
                  <div className="h-3 w-full rounded bg-[var(--color-surface-2)]" />
                  <div className="h-3 w-4/5 rounded bg-[var(--color-surface-2)]" />
                  <div className="pt-4 space-y-2">
                    <div className="h-14 rounded-[8px] bg-[var(--color-surface-2)]" />
                    <div className="h-14 rounded-[8px] bg-[var(--color-surface-2)]" />
                    <div className="h-14 rounded-[8px] bg-[var(--color-surface-2)]" />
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
        )}
      </main>
    </div>
  );
}
