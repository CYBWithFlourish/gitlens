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
      <div className="border-b border-white/10 px-5 py-3.5 shrink-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter indexed files and folders..."
            className="w-full rounded-md border border-white/10 bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
          <span>{sortedNodes.length} indexed items</span>
          <span>Click to focus in graph</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-2 divide-y divide-white/[0.04]">
        {sortedNodes.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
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
                className={`flex w-full items-center justify-between gap-2.5 px-2.5 py-2 text-left rounded-md transition-colors ${
                  isSelected
                    ? 'bg-sky-500/15 text-sky-200'
                    : 'text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {node.type === 'tree' ? (
                    <Folder className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 text-sky-400/80 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-mono text-xs truncate">{node.path}</div>
                  </div>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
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
