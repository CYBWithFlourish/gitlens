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
import { parseJsonResponse } from '../utils/http';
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
        <div className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--color-surface-2)] text-[var(--color-ink-subtle)] shadow-[var(--shadow-ring)]">
          <FileCode2 className="h-6 w-6" strokeWidth={1.5} />
        </div>
        <h3 className="text-[16px] leading-[20px] font-medium text-[var(--color-ink-strong)]">
          Select a node in the neural graph
        </h3>
        <p className="text-[13px] leading-[18px] text-[var(--color-ink-subtle)] max-w-xs">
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
      <div className="flex h-full flex-col overflow-y-auto px-4 sm:px-5 py-5 space-y-5">
        <div className="space-y-1.5 border-b border-[var(--color-hairline)] pb-4">
          <div className="flex items-center gap-2 text-xs text-[var(--color-ink-subtle)]">
            <FolderOpen className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
            <span>{selectedNode.role === 'root' ? 'Repository root' : 'Directory hub'}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{directChildren.length} direct children</span>
          </div>
          <h3 className="font-mono text-[14px] font-medium text-[var(--color-ink-strong)] break-all">
            {selectedNode.path || selectedNode.name}
          </h3>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--color-ink-subtle)]">Indexed contents</div>
          <div className="divide-y divide-[var(--color-hairline)]">
            {directChildren.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => onSelectNodeByPath(child.id)}
                className="ui-surface-link flex w-full min-h-[44px] items-center justify-between gap-3 py-2 text-left hover:bg-[var(--color-surface)] -mx-2 px-2 rounded-[8px]"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-medium text-[var(--color-ink-strong)] truncate">
                    {child.name}
                  </div>
                  <div className="text-xs text-[var(--color-ink-subtle)]">
                    {child.type === 'tree' ? 'Folder' : child.language}
                  </div>
                </div>
                <span className="font-mono text-xs text-[var(--color-ink-subtle)] tabular-nums shrink-0">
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
      const data = await parseJsonResponse<RepoQuestionResponse>(
        res,
        'Failed to answer question'
      );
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
      <div className="border-b border-[var(--color-hairline)] px-4 sm:px-5 py-4 space-y-3 shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[16px] leading-[20px] font-medium text-[var(--color-ink-strong)] truncate">
              {selectedNode.name}
            </h3>
            <p className="font-mono text-xs text-[var(--color-link)] break-all mt-0.5">
              {selectedNode.path}
            </p>
          </div>
          {fileDetail?.htmlUrl && (
            <a
              href={fileDetail.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="ui-control flex h-8 w-8 items-center justify-center text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)] hover:bg-[var(--color-surface-2)] border border-[var(--color-hairline)] rounded-[8px] shrink-0"
              aria-label="Open file on GitHub"
              title="Open file on GitHub"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-ink-subtle)]">
          <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-surface-2)] px-2 font-medium text-[var(--color-ink)]">
            {fileDetail?.breakdown?.roleLabel ?? selectedNode.role}
          </span>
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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onTraceCallPath(selectedNode.path)}
            className="ui-control flex flex-1 h-9 sm:h-8 items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-[var(--color-on-info)] border border-[var(--color-hairline-strong)] bg-[var(--color-info-fill)] rounded-[10px] hover:opacity-90 whitespace-nowrap"
          >
            <Route className="h-3.5 w-3.5" strokeWidth={1.75} />
            Trace call path
          </button>
          <button
            type="button"
            onClick={() => onSimulateBlastRadius(selectedNode.path)}
            className="ui-control flex flex-1 h-9 sm:h-8 items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-[var(--color-on-danger)] border border-[var(--color-hairline-strong)] bg-[var(--color-danger-fill)] rounded-[10px] hover:opacity-90 whitespace-nowrap"
          >
            <Flame className="h-3.5 w-3.5" strokeWidth={1.75} />
            Blast radius
          </button>
        </div>

        {/* Sub-view Switcher */}
        <div
          role="tablist"
          aria-label="File inspection view"
          className="flex items-center gap-1 p-1 bg-[var(--color-surface-2)] border border-[var(--color-hairline)] rounded-[10px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'breakdown'}
            onClick={() => setSubTab('breakdown')}
            className={`ui-control flex-1 h-8 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap ${
              subTab === 'breakdown'
                ? 'bg-[var(--color-canvas)] text-[var(--color-ink-strong)] shadow-[var(--shadow-ring)]'
                : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
            }`}
          >
            Breakdown
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'source'}
            onClick={() => setSubTab('source')}
            className={`ui-control flex-1 h-8 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap ${
              subTab === 'source'
                ? 'bg-[var(--color-canvas)] text-[var(--color-ink-strong)] shadow-[var(--shadow-ring)]'
                : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
            }`}
          >
            Source
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'ask'}
            onClick={() => setSubTab('ask')}
            className={`ui-control flex-1 h-8 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap ${
              subTab === 'ask'
                ? 'bg-[var(--color-canvas)] text-[var(--color-ink-strong)] shadow-[var(--shadow-ring)]'
                : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
            }`}
          >
            Inspect Q&A
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4">
        {isLoadingFile ? (
          <div className="space-y-4 animate-pulse" role="status" aria-label="Loading file breakdown">
            <div className="h-4 w-3/4 rounded bg-[var(--color-surface-2)]" />
            <div className="h-3 w-full rounded bg-[var(--color-surface-2)]" />
            <div className="h-3 w-5/6 rounded bg-[var(--color-surface-2)]" />
            <div className="pt-3 space-y-2.5">
              <div className="h-12 w-full rounded-[8px] bg-[var(--color-surface-2)]" />
              <div className="h-12 w-full rounded-[8px] bg-[var(--color-surface-2)]" />
              <div className="h-12 w-full rounded-[8px] bg-[var(--color-surface-2)]" />
            </div>
          </div>
        ) : fileError ? (
          <div
            role="alert"
            className="space-y-3 border border-[var(--color-hairline-strong)] bg-[var(--color-danger-fill)] p-4 rounded-[12px]"
          >
            <p className="text-[13px] font-medium text-[var(--color-on-danger)] leading-relaxed">
              {fileError}
            </p>
            <button
              type="button"
              onClick={() => onRetryLoadFile(selectedNode.path)}
              className="ui-control h-9 sm:h-8 px-3 text-[13px] font-medium bg-[var(--color-canvas)] text-[var(--color-ink-strong)] border border-[var(--color-hairline-strong)] rounded-[10px] hover:bg-[var(--color-surface-2)]"
            >
              Try again
            </button>
          </div>
        ) : !fileDetail ? null : subTab === 'breakdown' ? (
          <div className="space-y-5">
            {fileDetail.aiError && (
              <div
                role="status"
                className="border border-[var(--color-hairline-strong)] bg-[var(--color-warning-fill)] px-3.5 py-2.5 rounded-[8px] text-xs font-medium text-[var(--color-on-warning)]"
              >
                {fileDetail.aiError}
              </div>
            )}

            {fileDetail.breakdown && (
              <>
                <section className="space-y-1.5">
                  <h4 className="text-xs font-medium text-[var(--color-ink-subtle)]">Purpose</h4>
                  <p className="text-[14px] leading-[20px] text-[var(--color-ink)]">
                    {fileDetail.breakdown.purpose}
                  </p>
                </section>

                {fileDetail.breakdown.keyComponents.length > 0 && (
                  <section className="space-y-2.5 border-t border-[var(--color-hairline)] pt-4">
                    <h4 className="text-xs font-medium text-[var(--color-ink-subtle)]">
                      Key symbols & exports
                    </h4>
                    <div className="divide-y divide-[var(--color-hairline)]">
                      {fileDetail.breakdown.keyComponents.map((comp) => (
                        <div key={`${comp.name}-${comp.kind}`} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-[var(--color-ink-strong)] truncate">
                              {comp.name}
                            </span>
                            <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-surface-2)] px-1.5 text-xs text-[var(--color-ink-subtle)] shrink-0">
                              {comp.kind}
                            </span>
                          </div>
                          <p className="text-[13px] leading-[18px] text-[var(--color-ink-subtle)]">
                            {comp.summary}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {fileDetail.breakdown.dependenciesAndFlow && (
                  <section className="space-y-1.5 border-t border-[var(--color-hairline)] pt-4">
                    <h4 className="text-xs font-medium text-[var(--color-ink-subtle)]">
                      Control & data flow
                    </h4>
                    <p className="text-[13px] leading-[19px] text-[var(--color-ink)]">
                      {fileDetail.breakdown.dependenciesAndFlow}
                    </p>
                  </section>
                )}

                {fileDetail.breakdown.contributorTips && (
                  <section className="space-y-1.5 border-t border-[var(--color-hairline)] pt-4">
                    <h4 className="text-xs font-medium text-[var(--color-ink-subtle)]">
                      Contributor notes
                    </h4>
                    <p className="text-[13px] leading-[19px] text-[var(--color-ink)]">
                      {fileDetail.breakdown.contributorTips}
                    </p>
                  </section>
                )}
              </>
            )}

            {/* Graph Imports & Dependencies */}
            {(resolvedImports.length > 0 || externalImports.length > 0) && (
              <section className="space-y-2.5 border-t border-[var(--color-hairline)] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-subtle)]">
                  <GitBranch className="h-3.5 w-3.5 text-[var(--color-primary)]" strokeWidth={1.75} />
                  <span>Detected imports</span>
                </div>

                {resolvedImports.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs text-[var(--color-ink-subtle)]">Internal modules</div>
                    <div className="divide-y divide-[var(--color-hairline)]">
                      {resolvedImports.map((imp) => (
                        <button
                          key={imp.raw}
                          type="button"
                          onClick={() => imp.resolvedPath && onSelectNodeByPath(imp.resolvedPath)}
                          className="ui-surface-link flex w-full min-h-[36px] items-center justify-between py-1.5 text-left font-mono text-xs text-[var(--color-link)] hover:underline"
                        >
                          <span className="truncate">{imp.resolvedPath}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {externalImports.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-xs text-[var(--color-ink-subtle)]">
                      External packages & relative refs
                    </div>
                    <p className="font-mono text-xs text-[var(--color-ink-subtle)] leading-relaxed">
                      {externalImports.map((i) => i.raw).join(' · ')}
                    </p>
                  </div>
                )}
              </section>
            )}
          </div>
        ) : subTab === 'source' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--color-ink-subtle)]">
                {fileDetail.truncated ? 'Preview truncated at 48 KB' : 'Live raw source'}
              </span>
              <button
                type="button"
                onClick={handleCopySource}
                className="ui-control flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-[var(--color-ink-strong)] bg-[var(--color-canvas)] border border-[var(--color-hairline-strong)] rounded-[10px] hover:bg-[var(--color-surface-2)]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[var(--color-success)]" strokeWidth={2} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copied ? 'Copied' : 'Copy source'}
              </button>
            </div>
            <div className="overflow-x-auto rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-3">
              <table className="w-full border-collapse font-mono text-xs leading-5">
                <tbody>
                  {fileDetail.content.split('\n').slice(0, 450).map((line, idx) => (
                    <tr key={idx} className="hover:bg-[var(--color-surface-2)]">
                      <td className="select-none pr-3 text-right text-[var(--color-ink-subtle)] tabular-nums align-top w-9">
                        {idx + 1}
                      </td>
                      <td className="whitespace-pre text-[var(--color-ink-strong)]">{line || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleAskSubmit} className="space-y-2.5">
              <label
                htmlFor="repo-ask-input"
                className="block text-[13px] leading-[16px] font-medium text-[var(--color-ink-strong)]"
              >
                Ask about {selectedNode.name} or how it connects to {repoFullName}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="repo-ask-input"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g., How is state updated here?"
                  className="flex-1 min-w-0 h-11 sm:h-9 rounded-[8px] border border-[var(--color-control-border)] bg-[var(--color-canvas)] px-3 text-base sm:text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-subtle)]"
                />
                <button
                  type="submit"
                  disabled={isAsking || !question.trim()}
                  aria-busy={isAsking}
                  className="ui-control flex h-11 sm:h-9 items-center justify-center gap-1.5 px-3 text-[13px] font-medium bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-[10px] hover:bg-[var(--color-primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isAsking ? 'Asking…' : 'Ask'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-[var(--color-ink-subtle)]">
                <button
                  type="button"
                  onClick={() => setQuestion('Where should I add a new feature or test related to this file?')}
                  className="text-[var(--color-link)] hover:underline"
                >
                  Where to extend?
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setQuestion('Trace the main execution flow starting from this file.')}
                  className="text-[var(--color-link)] hover:underline"
                >
                  Trace execution flow
                </button>
              </div>
            </form>

            {askError && (
              <div
                role="alert"
                className="border border-[var(--color-hairline-strong)] bg-[var(--color-danger-fill)] px-3 py-2 rounded-[8px] text-xs font-medium text-[var(--color-on-danger)]"
              >
                {askError}
              </div>
            )}

            <div className="divide-y divide-[var(--color-hairline)]">
              {qaHistory.map((item, idx) => (
                <div key={idx} className="py-3.5 first:pt-0 space-y-2">
                  <div className="text-[13px] font-medium text-[var(--color-ink-strong)]">{item.q}</div>
                  <p className="text-[13px] leading-[19px] text-[var(--color-ink)]">{item.answer}</p>
                  {item.referencedFiles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono">
                      <span className="text-[var(--color-ink-subtle)]">Jump to:</span>
                      {item.referencedFiles.map((rf, i) => (
                        <span key={rf} className="inline-flex items-center gap-2">
                          {i > 0 && <span className="text-[var(--color-hairline-strong)]">·</span>}
                          <button
                            type="button"
                            onClick={() => onSelectNodeByPath(rf)}
                            className="text-[var(--color-link)] hover:underline"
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
