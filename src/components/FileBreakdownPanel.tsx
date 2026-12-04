import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  Flame,
  FolderOpen,
  GitBranch,
  Route,
  Send,
} from 'lucide-react';
import type { FileDetailResponse, GraphNode, RepoQuestionResponse } from '../types/repo';

interface FileBreakdownPanelProps {
  selectedNode: GraphNode | null;
  allNodes: GraphNode[];
  fileDetail: FileDetailResponse | null;
  isLoadingFile: boolean;
  fileError: string | null;
  repoFullName: string;
  architectureOverview: string;
  onSelectNodeByPath: (path: string) => void;
  onRetryLoadFile: (path: string) => void;
  onSimulateBlastRadius: (filePath: string) => void;
  onTraceCallPath: (filePath: string) => void;
}

export function FileBreakdownPanel({
  selectedNode,
  allNodes,
  fileDetail,
  isLoadingFile,
  fileError,
  repoFullName,
  architectureOverview,
  onSelectNodeByPath,
  onRetryLoadFile,
  onSimulateBlastRadius,
  onTraceCallPath,
}: FileBreakdownPanelProps) {
  const [subTab, setSubTab] = useState<'breakdown' | 'source' | 'ask'>('breakdown');
  const [copied, setCopied] = useState(false);
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [qaHistory, setQaHistory] = useState<
    Array<{ q: string; answer: string; referencedFiles: string[] }>
  >([]);

  if (!selectedNode) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center space-y-3">
        <FileCode2 className="h-8 w-8 text-slate-500" />
        <h3 className="text-sm font-semibold text-slate-200">Select a Node in the Neural Graph</h3>
        <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
          Click any file or directory neuron on the canvas to load its live GitHub source code, symbol breakdown, and dependency flow.
        </p>
      </div>
    );
  }

  // Handle Directory or Root Node view
  if (selectedNode.type === 'tree') {
    const prefix = selectedNode.path ? `${selectedNode.path}/` : '';
    const directChildren = allNodes.filter((n) => {
      if (n.id === selectedNode.id) return false;
      if (!selectedNode.path) {
        return n.depth === 1;
      }
      if (!n.path.startsWith(prefix)) return false;
      const remainder = n.path.slice(prefix.length);
      return !remainder.includes('/');
    });

    return (
      <div className="flex h-full flex-col overflow-y-auto px-5 py-5 space-y-5">
        <div className="space-y-1.5 border-b border-white/10 pb-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
            <span>{selectedNode.role === 'root' ? 'Repository Root' : 'Directory Hub'}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{directChildren.length} direct children</span>
          </div>
          <h3 className="font-mono text-sm font-semibold text-slate-100 break-all">
            {selectedNode.path || selectedNode.name}
          </h3>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-400">Indexed Contents</div>
          <div className="divide-y divide-white/8">
            {directChildren.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => onSelectNodeByPath(child.id)}
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:bg-white/[0.03] -mx-2 px-2 rounded transition-colors"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs text-slate-200 truncate">{child.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {child.type === 'tree' ? 'Folder' : child.language}
                  </div>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                  {child.degree} links
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const handleCopySource = async () => {
    if (!fileDetail?.content) return;
    await navigator.clipboard.writeText(fileDetail.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || isAsking) return;

    setIsAsking(true);
    setAskError(null);
    try {
      const indexedPaths = allNodes.filter((n) => n.type === 'blob').map((n) => n.path);
      const res = await fetch('/api/repo/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoFullName,
          architectureOverview,
          selectedFilePath: selectedNode.path,
          selectedFileContent: fileDetail?.content ?? '',
          question: trimmed,
          indexedPaths,
        }),
      });
      const data = (await res.json()) as RepoQuestionResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to answer question');
      }
      setQaHistory((prev) => [{ q: trimmed, answer: data.answer, referencedFiles: data.referencedFiles }, ...prev]);
      setQuestion('');
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to answer question');
    } finally {
      setIsAsking(false);
    }
  };

  const resolvedImports = fileDetail?.imports.filter((i) => i.resolvedPath) ?? [];
  const externalImports = fileDetail?.imports.filter((i) => !i.resolvedPath) ?? [];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* File Header */}
      <div className="border-b border-white/10 px-5 py-4 space-y-2.5 shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100 truncate">{selectedNode.name}</h3>
            <p className="font-mono text-[11.5px] text-sky-400 break-all mt-0.5">{selectedNode.path}</p>
          </div>
          {fileDetail?.htmlUrl && (
            <a
              href={fileDetail.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 text-slate-400 hover:text-slate-100 border border-white/10 rounded-md transition-colors shrink-0"
              title="Open file on GitHub"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
          <span>{fileDetail?.breakdown?.roleLabel ?? selectedNode.role}</span>
          <span aria-hidden="true">·</span>
          <span>{fileDetail?.language ?? selectedNode.language}</span>
          {fileDetail && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{fileDetail.lineCount} lines</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{(fileDetail.size / 1024).toFixed(1)} KB</span>
            </>
          )}
        </div>

        {/* Direct Graph Intelligence Actions */}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => onTraceCallPath(selectedNode.path)}
            className="flex flex-1 items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-cyan-300 border border-cyan-400/25 bg-cyan-500/10 rounded-md hover:bg-cyan-500/15 transition-colors whitespace-nowrap"
          >
            <Route className="h-3.5 w-3.5" />
            Trace Call Path
          </button>
          <button
            type="button"
            onClick={() => onSimulateBlastRadius(selectedNode.path)}
            className="flex flex-1 items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-rose-300 border border-rose-400/25 bg-rose-500/10 rounded-md hover:bg-rose-500/15 transition-colors whitespace-nowrap"
          >
            <Flame className="h-3.5 w-3.5" />
            Blast Radius
          </button>
        </div>

        {/* Sub-view Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-900/90 border border-white/10 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('breakdown')}
            className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'breakdown' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Live Breakdown
          </button>
          <button
            type="button"
            onClick={() => setSubTab('source')}
            className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'source' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Source Code
          </button>
          <button
            type="button"
            onClick={() => setSubTab('ask')}
            className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'ask' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Inspect Q&A
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {isLoadingFile ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-4 w-3/4 rounded bg-slate-800" />
            <div className="h-3 w-full rounded bg-slate-800/80" />
            <div className="h-3 w-5/6 rounded bg-slate-800/80" />
            <div className="pt-3 space-y-2.5">
              <div className="h-12 w-full rounded bg-slate-800/60" />
              <div className="h-12 w-full rounded bg-slate-800/60" />
              <div className="h-12 w-full rounded bg-slate-800/60" />
            </div>
          </div>
        ) : fileError ? (
          <div className="space-y-3 border border-rose-500/30 bg-rose-500/10 p-4 rounded-lg">
            <p className="text-xs text-rose-200 leading-relaxed">{fileError}</p>
            <button
              type="button"
              onClick={() => onRetryLoadFile(selectedNode.path)}
              className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-slate-100 rounded-md hover:bg-slate-700 transition-colors"
            >
              Retry Fetch
            </button>
          </div>
        ) : !fileDetail ? null : subTab === 'breakdown' ? (
          <div className="space-y-5">
            {fileDetail.aiError && (
              <div className="border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 rounded-lg text-xs text-amber-200">
                {fileDetail.aiError}
              </div>
            )}

            {fileDetail.breakdown && (
              <>
                <section className="space-y-1.5">
                  <h4 className="text-xs font-medium text-slate-400">Purpose</h4>
                  <p className="text-[13.5px] leading-relaxed text-slate-200">
                    {fileDetail.breakdown.purpose}
                  </p>
                </section>

                {fileDetail.breakdown.keyComponents.length > 0 && (
                  <section className="space-y-2.5 border-t border-white/10 pt-4">
                    <h4 className="text-xs font-medium text-slate-400">Key Symbols & Exports</h4>
                    <div className="divide-y divide-white/8">
                      {fileDetail.breakdown.keyComponents.map((comp) => (
                        <div key={`${comp.name}-${comp.kind}`} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-sky-300 truncate">
                              {comp.name}
                            </span>
                            <span className="text-[11px] text-slate-500 shrink-0">{comp.kind}</span>
                          </div>
                          <p className="text-xs text-slate-400 leading-relaxed">{comp.summary}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {fileDetail.breakdown.dependenciesAndFlow && (
                  <section className="space-y-1.5 border-t border-white/10 pt-4">
                    <h4 className="text-xs font-medium text-slate-400">Control & Data Flow</h4>
                    <p className="text-xs leading-relaxed text-slate-300">
                      {fileDetail.breakdown.dependenciesAndFlow}
                    </p>
                  </section>
                )}

                {fileDetail.breakdown.contributorTips && (
                  <section className="space-y-1.5 border-t border-white/10 pt-4">
                    <h4 className="text-xs font-medium text-slate-400">Contributor Notes</h4>
                    <p className="text-xs leading-relaxed text-slate-300">
                      {fileDetail.breakdown.contributorTips}
                    </p>
                  </section>
                )}
              </>
            )}

            {/* Graph Imports & Dependencies */}
            {(resolvedImports.length > 0 || externalImports.length > 0) && (
              <section className="space-y-2.5 border-t border-white/10 pt-4">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                  <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                  <span>Detected Imports</span>
                </div>

                {resolvedImports.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-500">Internal Modules (click to jump)</div>
                    <div className="divide-y divide-white/8">
                      {resolvedImports.map((imp) => (
                        <button
                          key={imp.raw}
                          type="button"
                          onClick={() => imp.resolvedPath && onSelectNodeByPath(imp.resolvedPath)}
                          className="flex w-full items-center justify-between py-1.5 text-left font-mono text-[11.5px] text-sky-400 hover:text-sky-300 hover:underline"
                        >
                          <span className="truncate">{imp.resolvedPath}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {externalImports.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] text-slate-500">External Packages / Relative Refs</div>
                    <p className="font-mono text-[11px] text-slate-400 leading-relaxed">
                      {externalImports.map((i) => i.raw).join(' · ')}
                    </p>
                  </div>
                )}
              </section>
            )}
          </div>
        ) : subTab === 'source' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">
                {fileDetail.truncated ? 'Preview truncated at 48 KB' : 'Live raw source'}
              </span>
              <button
                type="button"
                onClick={handleCopySource}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-300 border border-white/10 rounded-md hover:bg-slate-800 transition-colors"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#070A10] p-3">
              <table className="w-full border-collapse font-mono text-[11.5px] leading-5">
                <tbody>
                  {fileDetail.content.split('\n').slice(0, 450).map((line, idx) => (
                    <tr key={idx} className="hover:bg-white/[0.03]">
                      <td className="select-none pr-3 text-right text-slate-600 tabular-nums align-top w-9">
                        {idx + 1}
                      </td>
                      <td className="whitespace-pre text-slate-200">{line || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleAskSubmit} className="space-y-2.5">
              <label htmlFor="repo-ask-input" className="block text-xs font-medium text-slate-300">
                Ask about {selectedNode.name} or how it connects to {repoFullName}
              </label>
              <div className="flex gap-2">
                <input
                  id="repo-ask-input"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g., How is state updated here?"
                  className="flex-1 min-w-0 rounded-md border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isAsking || !question.trim()}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-sky-500 text-slate-950 rounded-md hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  {isAsking ? 'Asking...' : 'Ask'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
                <button
                  type="button"
                  onClick={() => setQuestion('Where should I add a new feature or test related to this file?')}
                  className="hover:text-sky-300 underline decoration-slate-700"
                >
                  Where to extend?
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setQuestion('Trace the main execution flow starting from this file.')}
                  className="hover:text-sky-300 underline decoration-slate-700"
                >
                  Trace execution flow
                </button>
              </div>
            </form>

            {askError && (
              <div className="border border-rose-500/30 bg-rose-500/10 px-3 py-2 rounded-md text-xs text-rose-200">
                {askError}
              </div>
            )}

            <div className="divide-y divide-white/8">
              {qaHistory.map((item, idx) => (
                <div key={idx} className="py-3.5 first:pt-0 space-y-2">
                  <div className="text-xs font-semibold text-slate-200">{item.q}</div>
                  <p className="text-xs leading-relaxed text-slate-300">{item.answer}</p>
                  {item.referencedFiles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono">
                      <span className="text-slate-500">Jump to:</span>
                      {item.referencedFiles.map((rf, i) => (
                        <span key={rf} className="inline-flex items-center gap-2">
                          {i > 0 && <span className="text-slate-600">·</span>}
                          <button
                            type="button"
                            onClick={() => onSelectNodeByPath(rf)}
                            className="text-sky-400 hover:text-sky-300 hover:underline"
                          >
                            {rf}
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
