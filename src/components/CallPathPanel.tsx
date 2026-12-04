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
    <div className="flex h-full flex-col overflow-y-auto px-4 sm:px-5 py-5 space-y-5">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
            <h2 className="text-[16px] leading-[20px] font-medium tracking-[-0.01em] text-[var(--color-ink-strong)]">
              Live call-path tracer
            </h2>
          </div>
          {callPath && (
            <button
              type="button"
              onClick={onClear}
              className="ui-control inline-flex h-8 items-center gap-1 px-2 text-xs font-medium text-[var(--color-ink-subtle)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)] rounded-[8px]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              Clear
            </button>
          )}
        </div>

        <p className="text-[13px] leading-[18px] text-[var(--color-ink-subtle)]">
          Ask how any behavior works in <span className="font-mono text-[var(--color-ink-strong)]">{repoFullName}</span> or trace directly from a selected node to light up the call path across the graph.
        </p>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div>
            <label
              htmlFor="call-path-query-input"
              className="block text-[13px] leading-[16px] font-medium text-[var(--color-ink-strong)] mb-1.5"
            >
              Behavior or execution question
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="call-path-query-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. Where does auth happen?"
                className="flex-1 min-w-0 h-11 sm:h-9 rounded-[8px] border border-[var(--color-control-border)] bg-[var(--color-canvas)] px-3 text-base sm:text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-subtle)]"
              />
              <button
                type="submit"
                disabled={isTracing || !query.trim()}
                aria-busy={isTracing}
                className="ui-control flex h-11 sm:h-9 items-center justify-center gap-1.5 px-3.5 text-[13px] font-medium bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-[10px] hover:bg-[var(--color-primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isTracing && <Loader2 className="h-4 w-4 animate-spin" />}
                {isTracing ? 'Tracing…' : 'Trace path'}
              </button>
            </div>
          </div>

          {selectedNode && selectedNode.type === 'blob' && (
            <button
              type="button"
              disabled={isTracing}
              onClick={() => onTrace({ startFilePath: selectedNode.path })}
              className="ui-control w-full flex min-h-[40px] items-center justify-between gap-2 px-3 py-2 text-[13px] font-medium text-[var(--color-on-info)] border border-[var(--color-hairline-strong)] bg-[var(--color-info-fill)] rounded-[10px] hover:opacity-90 disabled:opacity-50"
            >
              <span className="truncate">Trace call path from {selectedNode.name}</span>
              <span className="font-mono text-xs shrink-0">Light up</span>
            </button>
          )}

          <div className="flex flex-col items-start gap-1.5 pt-1">
            {EXAMPLE_QUERIES.map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={isTracing}
                onClick={() => {
                  setQuery(ex);
                  onTrace({ query: ex });
                }}
                className="text-left text-xs text-[var(--color-link)] hover:underline disabled:opacity-50"
              >
                {ex}
              </button>
            ))}
          </div>
        </form>
      </section>

      {error && (
        <div
          role="alert"
          className="border border-[var(--color-hairline-strong)] bg-[var(--color-danger-fill)] px-3.5 py-2.5 rounded-[8px] text-xs font-medium text-[var(--color-on-danger)] leading-relaxed"
        >
          {error}
        </div>
      )}

      {isTracing && !callPath && (
        <div className="space-y-3 pt-2 animate-pulse" role="status" aria-label="Tracing call path">
          <div className="h-4 w-2/3 rounded bg-[var(--color-surface-2)]" />
          <div className="h-3 w-full rounded bg-[var(--color-surface-2)]" />
          <div className="h-14 w-full rounded-[8px] bg-[var(--color-surface-2)]" />
          <div className="h-14 w-full rounded-[8px] bg-[var(--color-surface-2)]" />
        </div>
      )}

      {callPath && (
        <section className="space-y-4 border-t border-[var(--color-hairline)] pt-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] leading-[20px] font-medium text-[var(--color-ink-strong)]">
                {callPath.title}
              </h3>
              <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-info-fill)] px-2 text-xs font-medium text-[var(--color-on-info)] tabular-nums shrink-0">
                {callPath.steps.length} hops
              </span>
            </div>
            <p className="text-[13px] leading-[19px] text-[var(--color-ink)]">{callPath.summary}</p>
          </div>

          <div className="divide-y divide-[var(--color-hairline)] border-t border-[var(--color-hairline)]">
            {callPath.steps.map((step, idx) => {
              const isActive = idx === activeStepIndex;
              return (
                <div
                  key={`${step.stepNumber}-${step.filePath}`}
                  className={`py-3.5 transition-colors duration-150 ${
                    isActive ? 'bg-[var(--color-surface-2)] -mx-4 sm:-mx-5 px-4 sm:px-5' : ''
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectStepIndex(idx, step.filePath, false)}
                        className="text-left text-[13px] leading-[18px] font-medium text-[var(--color-ink-strong)] hover:text-[var(--color-primary)] transition-colors duration-150"
                      >
                        <span className="font-mono text-xs text-[var(--color-primary)] mr-1.5 tabular-nums">
                          0{step.stepNumber}.
                        </span>
                        <span className="font-mono text-xs">{step.symbolOrAction}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectStepIndex(idx, step.filePath, true)}
                      className="block w-full text-left font-mono text-xs text-[var(--color-link)] hover:underline truncate"
                    >
                      {step.filePath}
                    </button>

                    <p className="text-[13px] leading-[18px] text-[var(--color-ink)]">{step.explanation}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {callPath.steps.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--color-hairline)]">
              <button
                type="button"
                disabled={activeStepIndex <= 0}
                onClick={() => {
                  const prevIdx = Math.max(0, activeStepIndex - 1);
                  const step = callPath.steps[prevIdx];
                  if (step) onSelectStepIndex(prevIdx, step.filePath, false);
                }}
                className="ui-control flex h-10 sm:h-8 items-center gap-1.5 px-3 text-[13px] font-medium text-[var(--color-ink-strong)] bg-[var(--color-canvas)] border border-[var(--color-hairline-strong)] rounded-[10px] hover:bg-[var(--color-surface-2)] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap"
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
                Prev hop
              </button>

              <button
                type="button"
                onClick={() => {
                  const current = callPath.steps[activeStepIndex];
                  if (current) onSelectStepIndex(activeStepIndex, current.filePath, true);
                }}
                className="ui-control flex h-10 sm:h-8 items-center px-3 text-[13px] font-medium text-[var(--color-link)] hover:bg-[var(--color-surface-2)] rounded-[10px] whitespace-nowrap"
              >
                Inspect node
              </button>

              <button
                type="button"
                disabled={activeStepIndex >= callPath.steps.length - 1}
                onClick={() => {
                  const nextIdx = Math.min(callPath.steps.length - 1, activeStepIndex + 1);
                  const step = callPath.steps[nextIdx];
                  if (step) onSelectStepIndex(nextIdx, step.filePath, false);
                }}
                className="ui-control flex h-10 sm:h-8 items-center gap-1.5 px-3 text-[13px] font-medium bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-[10px] hover:bg-[var(--color-primary-hover)] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap"
              >
                Next hop
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
