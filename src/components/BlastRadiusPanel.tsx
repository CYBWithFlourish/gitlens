import { useState } from 'react';
import { AlertTriangle, ExternalLink, Flame, Loader2, ShieldAlert, X } from 'lucide-react';
import type { BlastRadiusResponse, GraphNode } from '../types/repo';

interface BlastRadiusPanelProps {
  repoFullName: string;
  selectedNode: GraphNode | null;
  keyNodes: GraphNode[];
  blastRadius: BlastRadiusResponse | null;
  isSimulating: boolean;
  error: string | null;
  onSimulate: (input: string) => void;
  onFocusFilePath: (filePath: string, openBreakdown?: boolean) => void;
  onClear: () => void;
}

export function BlastRadiusPanel({
  repoFullName,
  selectedNode,
  keyNodes,
  blastRadius,
  isSimulating,
  error,
  onSimulate,
  onFocusFilePath,
  onClear,
}: BlastRadiusPanelProps) {
  const [input, setInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isSimulating) return;
    onSimulate(input.trim());
  };

  const criticalCount =
    blastRadius?.impactedNodes.filter((n) => n.severity === 'critical').length ?? 0;
  const warningCount =
    blastRadius?.impactedNodes.filter((n) => n.severity === 'warning').length ?? 0;

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 py-5 space-y-5">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-rose-400" />
            <h2 className="text-sm font-semibold text-slate-100">Bug / PR Blast-Radius Simulator</h2>
          </div>
          {blastRadius && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Paste a GitHub Pull Request or Issue URL (or a <span className="font-mono text-slate-300">#number</span> or bug description for{' '}
          <span className="font-mono text-slate-300">{repoFullName}</span>) to highlight every connected file at risk in red and amber.
        </p>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="GitHub PR / Issue URL, #123, or file path..."
              aria-label="GitHub Issue or PR link"
              className="flex-1 min-w-0 rounded-md border border-white/10 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSimulating || !input.trim()}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-rose-500 text-white rounded-md hover:bg-rose-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              {isSimulating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isSimulating ? 'Simulating...' : 'Simulate'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] text-slate-400">
            {selectedNode && selectedNode.type === 'blob' && (
              <button
                type="button"
                disabled={isSimulating}
                onClick={() => {
                  setInput(selectedNode.path);
                  onSimulate(selectedNode.path);
                }}
                className="font-medium text-rose-300 hover:text-rose-200 underline decoration-rose-500/40"
              >
                Simulate breaking {selectedNode.name}
              </button>
            )}
            {keyNodes.slice(0, 3).map((kn) => (
              <button
                key={kn.id}
                type="button"
                disabled={isSimulating}
                onClick={() => {
                  setInput(kn.path);
                  onSimulate(kn.path);
                }}
                className="font-mono hover:text-slate-200 underline decoration-slate-700 truncate max-w-[160px]"
              >
                {kn.name}
              </button>
            ))}
          </div>
        </form>
      </section>

      {error && (
        <div className="border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 rounded-lg text-xs text-rose-200 leading-relaxed">
          {error}
        </div>
      )}

      {isSimulating && !blastRadius && (
        <div className="space-y-3 pt-2 animate-pulse">
          <div className="h-4 w-3/4 rounded bg-slate-800" />
          <div className="h-3 w-full rounded bg-slate-800/80" />
          <div className="h-14 w-full rounded bg-slate-800/60" />
          <div className="h-14 w-full rounded bg-slate-800/60" />
        </div>
      )}

      {blastRadius && (
        <section className="space-y-4 border-t border-white/10 pt-4">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-slate-100 leading-snug">
                {blastRadius.targetTitle}
              </h3>
              {blastRadius.targetUrl && (
                <a
                  href={blastRadius.targetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="p-1 text-slate-400 hover:text-slate-100 border border-white/10 rounded transition-colors shrink-0"
                  title="View on GitHub"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className="text-rose-400 font-medium tabular-nums">
                {criticalCount} critical
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-amber-400 font-medium tabular-nums">
                {warningCount} medium risk
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-400 tabular-nums">
                {blastRadius.epicenterPaths.length} epicenter
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed pt-1">{blastRadius.summary}</p>
          </div>

          {blastRadius.epicenterPaths.length > 0 && (
            <div className="space-y-1.5 border-t border-white/8 pt-3.5">
              <div className="text-[11px] font-medium text-slate-400">Epicenter Files</div>
              <div className="divide-y divide-white/8">
                {blastRadius.epicenterPaths.map((ep) => (
                  <button
                    key={ep}
                    type="button"
                    onClick={() => onFocusFilePath(ep, false)}
                    className="flex w-full items-center justify-between gap-2 py-2 text-left hover:bg-white/[0.03] -mx-2 px-2 rounded transition-colors"
                  >
                    <span className="font-mono text-xs text-rose-300 truncate">{ep}</span>
                    <span className="text-[11px] font-medium text-rose-400 shrink-0">Epicenter</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {blastRadius.impactedNodes.length > 0 && (
            <div className="space-y-2 border-t border-white/8 pt-3.5">
              <div className="text-[11px] font-medium text-slate-400">Potentially Affected Files</div>
              <div className="divide-y divide-white/8">
                {blastRadius.impactedNodes.map((item) => {
                  const isCrit = item.severity === 'critical';
                  return (
                    <div key={item.filePath} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onFocusFilePath(item.filePath, false)}
                          className={`font-mono text-xs font-medium text-left hover:underline truncate ${
                            isCrit ? 'text-rose-300' : 'text-amber-300'
                          }`}
                        >
                          {item.filePath}
                        </button>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${
                            isCrit ? 'text-rose-400' : 'text-amber-400'
                          }`}
                        >
                          {isCrit ? (
                            <ShieldAlert className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {isCrit ? 'Critical' : 'Medium'} · {item.hopDistance}h
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{item.reason}</p>
                      <button
                        type="button"
                        onClick={() => onFocusFilePath(item.filePath, true)}
                        className="text-[11px] text-sky-400 hover:text-sky-300 hover:underline"
                      >
                        Inspect file breakdown
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
