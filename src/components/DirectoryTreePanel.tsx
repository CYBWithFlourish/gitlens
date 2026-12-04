import { FileText, Folder, Search } from 'lucide-react';
import type { GraphNode } from '../types/repo';

interface DirectoryTreePanelProps {
  nodes: GraphNode[];
  selectedNodeId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectNode: (node: GraphNode) => void;
}

export function DirectoryTreePanel({
  nodes,
  selectedNodeId,
  searchQuery,
  onSearchChange,
  onSelectNode,
}: DirectoryTreePanelProps) {
  const q = searchQuery.trim().toLowerCase();
  const sortedNodes = [...nodes]
    .filter((n) => n.role !== 'root')
    .filter((n) => !q || n.path.toLowerCase().includes(q) || n.name.toLowerCase().includes(q))
    .sort((a, b) => a.path.localeCompare(b.path));

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-[var(--color-hairline)] px-4 sm:px-5 py-3.5 shrink-0">
        <label htmlFor="directory-tree-filter" className="sr-only">
          Filter indexed files and folders
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-ink-subtle)]"
            strokeWidth={1.75}
          />
          <input
            id="directory-tree-filter"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter indexed files and folders..."
            className="w-full h-11 sm:h-8 rounded-[8px] border border-[var(--color-control-border)] bg-[var(--color-canvas)] pl-9 pr-3 text-base sm:text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-subtle)]"
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-[var(--color-ink-subtle)] tabular-nums">
          <span>{sortedNodes.length} indexed items</span>
          <span>Select to focus in graph</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-2 divide-y divide-[var(--color-hairline)]">
        {sortedNodes.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-[var(--color-ink-subtle)]">
            No matching files in indexed tree.
          </div>
        ) : (
          sortedNodes.map((node) => {
            const isSelected = node.id === selectedNodeId;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => onSelectNode(node)}
                className={`ui-surface-link flex w-full min-h-[44px] sm:min-h-[40px] items-center justify-between gap-2.5 px-3 py-2 text-left rounded-[8px] ${
                  isSelected
                    ? 'bg-[var(--color-surface-2)] text-[var(--color-ink-strong)] font-medium'
                    : 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {node.type === 'tree' ? (
                    <Folder className="h-4 w-4 text-[var(--color-ink-subtle)] shrink-0" strokeWidth={1.75} />
                  ) : (
                    <FileText className="h-4 w-4 text-[var(--color-primary)] shrink-0" strokeWidth={1.75} />
                  )}
                  <div className="min-w-0">
                    <div className="font-mono text-xs truncate">{node.path}</div>
                  </div>
                </div>
                <span className="font-mono text-xs text-[var(--color-ink-subtle)] tabular-nums shrink-0">
                  {node.degree}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
