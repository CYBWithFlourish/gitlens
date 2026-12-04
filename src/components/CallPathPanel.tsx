import { useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2, Route, X } from 'lucide-react';
import type { CallPathResponse, GraphNode } from '../types/repo';

interface CallPathPanelProps {
  repoFullName: string;
  selectedNode: GraphNode | null;
  callPath: CallPathResponse | null;
  activeStepIndex: number;
  isTracing: boolean;
  error: string | null;
  onTrace: (params: { query?: string; startFilePath?: string }) => void;
  onSelectStepIndex: (index: number, filePath: string, openBreakdown?: boolean) => void;
  onClear: () => void;
}

const EXAMPLE_QUERIES = [
  'Where does auth or session handling happen?',
  'Trace the core entry point to state or response output',
  'How are errors, middleware, or plugins dispatched?',
];

export function CallPathPanel({
  repoFullName,
  selectedNode,
  callPath,
  activeStepIndex,
  isTracing,
  error,
  onTrace,
  onSelectStepIndex,
  onClear,
}: CallPathPanelProps) {
  const [query, setQuery] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || isTracing) return;
    onTrace({
      query: query.trim(),
      startFilePath: selectedNode?.type === 'blob' ? selectedNode.path : undefined,
    });
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 py-5 space-y-5">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">Live Call-Path Tracer</h2>
          </div>
          {callPath && (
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
          Ask how any behavior works in <span className="font-mono text-slate-300">{repoFullName}</span> or trace directly from a selected node to light up the exact call path across the neural graph.
        </p>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Where does auth happen?"
              aria-label="Ask where a feature or call path happens"
              className="flex-1 min-w-0 rounded-md border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isTracing || !query.trim()}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-cyan-400 text-slate-950 rounded-md hover:bg-cyan-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              {isTracing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isTracing ? 'Tracing...' : 'Trace'}
            </button>
          </div>

          {selectedNode && selectedNode.type === 'blob' && (
            <button
              type="button"
              disabled={isTracing}
              onClick={() => onTrace({ startFilePath: selectedNode.path })}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-cyan-300 border border-cyan-400/25 bg-cyan-500/10 rounded-md hover:bg-cyan-500/15 transition-colors"
            >
              <span className="truncate">Trace call path from {selectedNode.name}</span>
              <span className="font-mono text-[11px] text-cyan-400 shrink-0">Light up</span>
            </button>
          )}

          <div className="flex flex-col items-start gap-1 text-[11px] text-slate-400 pt-0.5">
            {EXAMPLE_QUERIES.map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={isTracing}
                onClick={() => {
                  setQuery(ex);
                  onTrace({ query: ex });
                }}
                className="text-left hover:text-cyan-300 underline decoration-slate-700 transition-colors"
              >
                {ex}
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

      {isTracing && !callPath && (
        <div className="space-y-3 pt-2 animate-pulse">
          <div className="h-4 w-2/3 rounded bg-slate-800" />
          <div className="h-3 w-full rounded bg-slate-800/80" />
          <div className="h-14 w-full rounded bg-slate-800/60" />
          <div className="h-14 w-full rounded bg-slate-800/60" />
        </div>
      )}

      {callPath && (
        <section className="space-y-4 border-t border-white/10 pt-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-slate-100">{callPath.title}</h3>
              <span className="text-xs text-cyan-300 tabular-nums shrink-0">
                {callPath.steps.length} hops
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{callPath.summary}</p>
          </div>

          <div className="divide-y divide-white/8 border-t border-white/8">
            {callPath.steps.map((step, idx) => {
              const isActive = idx === activeStepIndex;
              return (
                <div
                  key={`${step.stepNumber}-${step.filePath}`}
                  className={`py-3.5 transition-colors ${
                    isActive ? 'bg-cyan-500/[0.06] -mx-5 px-5' : ''
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectStepIndex(idx, step.filePath, false)}
                        className="text-left text-[13px] font-semibold text-slate-100 hover:text-cyan-300 transition-colors"
                      >
                        <span className="font-mono text-xs text-cyan-400 mr-1.5 tabular-nums">
                          0{step.stepNumber}.
                        </span>
                        <span className="font-mono text-xs">{step.symbolOrAction}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectStepIndex(idx, step.filePath, true)}
                      className="block w-full text-left font-mono text-[11.5px] text-sky-400 hover:text-sky-300 hover:underline truncate"
                    >
                      {step.filePath}
                    </button>

                    <p className="text-xs text-slate-300 leading-relaxed">{step.explanation}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {callPath.steps.length > 0 && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={activeStepIndex <= 0}
                onClick={() => {
                  const prevIdx = Math.max(0, activeStepIndex - 1);
                  const step = callPath.steps[prevIdx];
                  if (step) onSelectStepIndex(prevIdx, step.filePath, false);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 border border-white/10 rounded-md hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Prev Hop
              </button>

              <button
                type="button"
                onClick={() => {
                  const current = callPath.steps[activeStepIndex];
                  if (current) onSelectStepIndex(activeStepIndex, current.filePath, true);
                }}
                className="px-3 py-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap"
              >
                Inspect Node
              </button>

              <button
                type="button"
                disabled={activeStepIndex >= callPath.steps.length - 1}
                onClick={() => {
                  const nextIdx = Math.min(callPath.steps.length - 1, activeStepIndex + 1);
                  const step = callPath.steps[nextIdx];
                  if (step) onSelectStepIndex(nextIdx, step.filePath, false);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-400 text-slate-950 rounded-md hover:bg-cyan-300 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
              >
                Next Hop
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
