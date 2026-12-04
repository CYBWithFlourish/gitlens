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
    <div className="flex h-full flex-col overflow-y-auto px-4 sm:px-5 py-5 space-y-5">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-[var(--color-danger)]" strokeWidth={1.75} />
            <h2 className="text-[16px] leading-[20px] font-medium tracking-[-0.01em] text-[var(--color-ink-strong)]">
              Blast-radius simulator
            </h2>
          </div>
          {blastRadius && (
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
          Paste a GitHub PR or Issue URL (or a <span className="font-mono text-[var(--color-ink-strong)]">#number</span> or bug description for{' '}
          <span className="font-mono text-[var(--color-ink-strong)]">{repoFullName}</span>) to highlight connected files at risk in red and amber.
        </p>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div>
            <label
              htmlFor="blast-radius-input"
              className="block text-[13px] leading-[16px] font-medium text-[var(--color-ink-strong)] mb-1.5"
            >
              Issue, pull request, or file path
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="blast-radius-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="GitHub PR / Issue URL, #123, or file path..."
                className="flex-1 min-w-0 h-11 sm:h-9 rounded-[8px] border border-[var(--color-control-border)] bg-[var(--color-canvas)] px-3 font-mono text-base sm:text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-subtle)]"
              />
              <button
                type="submit"
                disabled={isSimulating || !input.trim()}
                aria-busy={isSimulating}
                className="ui-control flex h-11 sm:h-9 items-center justify-center gap-1.5 px-3.5 text-[13px] font-medium bg-[var(--color-danger)] text-[var(--color-on-primary)] rounded-[10px] hover:bg-[var(--color-danger-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isSimulating && <Loader2 className="h-4 w-4 animate-spin" />}
                {isSimulating ? 'Simulating…' : 'Simulate impact'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {selectedNode && selectedNode.type === 'blob' && (
              <button
                type="button"
                disabled={isSimulating}
                onClick={() => {
                  setInput(selectedNode.path);
                  onSimulate(selectedNode.path);
                }}
                className="ui-control inline-flex h-7 items-center rounded-full border border-[var(--color-hairline-strong)] bg-[var(--color-danger-fill)] px-3 text-xs font-medium text-[var(--color-on-danger)] hover:opacity-90 disabled:opacity-50"
              >
                Break {selectedNode.name}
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
                className="ui-control inline-flex h-7 items-center rounded-full border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2.5 font-mono text-xs text-[var(--color-ink)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink-strong)] truncate max-w-[160px] disabled:opacity-50"
              >
                {kn.name}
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

      {isSimulating && !blastRadius && (
        <div className="space-y-3 pt-2 animate-pulse" role="status" aria-label="Simulating blast radius">
          <div className="h-4 w-3/4 rounded bg-[var(--color-surface-2)]" />
          <div className="h-3 w-full rounded bg-[var(--color-surface-2)]" />
          <div className="h-14 w-full rounded-[8px] bg-[var(--color-surface-2)]" />
          <div className="h-14 w-full rounded-[8px] bg-[var(--color-surface-2)]" />
        </div>
      )}

      {blastRadius && (
        <section className="space-y-4 border-t border-[var(--color-hairline)] pt-4">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[14px] leading-[20px] font-medium text-[var(--color-ink-strong)]">
                {blastRadius.targetTitle}
              </h3>
              {blastRadius.targetUrl && (
                <a
                  href={blastRadius.targetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ui-control flex h-8 w-8 items-center justify-center text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)] hover:bg-[var(--color-surface-2)] border border-[var(--color-hairline)] rounded-[8px] shrink-0"
                  aria-label="Open issue or pull request on GitHub"
                  title="View on GitHub"
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-5 items-center gap-1.5 rounded-[6px] bg-[var(--color-danger-fill)] px-2 text-xs font-medium text-[var(--color-on-danger)] tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-danger)]" />
                {criticalCount} critical
              </span>
              <span className="inline-flex h-5 items-center gap-1.5 rounded-[6px] bg-[var(--color-warning-fill)] px-2 text-xs font-medium text-[var(--color-on-warning)] tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-warning)]" />
                {warningCount} medium risk
              </span>
              <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-surface-2)] px-2 text-xs font-medium text-[var(--color-ink)] tabular-nums">
                {blastRadius.epicenterPaths.length} epicenter
              </span>
            </div>

            <p className="text-[13px] leading-[19px] text-[var(--color-ink)] pt-1">{blastRadius.summary}</p>
          </div>

          {blastRadius.epicenterPaths.length > 0 && (
            <div className="space-y-1.5 border-t border-[var(--color-hairline)] pt-3.5">
              <div className="text-xs font-medium text-[var(--color-ink-subtle)]">Epicenter files</div>
              <div className="divide-y divide-[var(--color-hairline)]">
                {blastRadius.epicenterPaths.map((ep) => (
                  <button
                    key={ep}
                    type="button"
                    onClick={() => onFocusFilePath(ep, false)}
                    className="ui-surface-link flex w-full min-h-[40px] items-center justify-between gap-2 py-2 text-left hover:bg-[var(--color-surface)] -mx-2 px-2 rounded-[8px]"
                  >
                    <span className="font-mono text-xs text-[var(--color-on-danger)] truncate">{ep}</span>
                    <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-danger-fill)] px-2 text-xs font-medium text-[var(--color-on-danger)] shrink-0">
                      Epicenter
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {blastRadius.impactedNodes.length > 0 && (
            <div className="space-y-2 border-t border-[var(--color-hairline)] pt-3.5">
              <div className="text-xs font-medium text-[var(--color-ink-subtle)]">
                Potentially affected files
              </div>
              <div className="divide-y divide-[var(--color-hairline)]">
                {blastRadius.impactedNodes.map((item) => {
                  const isCrit = item.severity === 'critical';
                  return (
                    <div key={item.filePath} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onFocusFilePath(item.filePath, false)}
                          className="font-mono text-xs font-medium text-left text-[var(--color-link)] hover:underline truncate"
                        >
                          {item.filePath}
                        </button>
                        <span
                          className={`inline-flex h-5 items-center gap-1 rounded-[6px] px-2 text-xs font-medium shrink-0 ${
                            isCrit
                              ? 'bg-[var(--color-danger-fill)] text-[var(--color-on-danger)]'
                              : 'bg-[var(--color-warning-fill)] text-[var(--color-on-warning)]'
                          }`}
                        >
                          {isCrit ? (
                            <ShieldAlert className="h-3 w-3" strokeWidth={2} />
                          ) : (
                            <AlertTriangle className="h-3 w-3" strokeWidth={2} />
                          )}
                          {isCrit ? 'Critical' : 'Medium'} · {item.hopDistance}h
                        </span>
                      </div>
                      <p className="text-[13px] leading-[18px] text-[var(--color-ink-subtle)]">
                        {item.reason}
                      </p>
                      <button
                        type="button"
                        onClick={() => onFocusFilePath(item.filePath, true)}
                        className="text-xs font-medium text-[var(--color-link)] hover:underline"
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
