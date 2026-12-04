# Gitlens

**Gitlens** turns any public GitHub repository into an interactive D3.js force-directed 3D neural graph with live source breakdowns, personalized developer onboarding paths, a bug/PR blast-radius simulator, and an interactive call-path tracer.

---

## Key Features

### 1. Interactive 3D Force-Directed Neural Graph
- **Live GitHub Ingestion**: Accepts any public `owner/repo` slug or GitHub URL (including `/tree/<branch>` links), fetches repository metadata and the recursive Git tree from the GitHub REST API, and resolves cross-file imports across JavaScript/TypeScript, Python, Go, Rust, and other source files.
- **3D Depth Projection & Camera Controls**: Toggle between **3D Depth** perspective projection (with **3D Orbit** rotation, `Shift + Drag`, and **Auto-Rotate**) and **Flat 2D** layout, freeze/resume the D3 physics simulation, zoom, reset camera, or auto-focus any selected node.
- **Semantic Role Filtering & Search**: Filter nodes in real time by architectural role (`All`, `Entry`, `Core`, `API`, `UI`, `Config`, `Tests`) or highlight matching files via instant search.

### 2. Personalized Onboarding Paths
- Automatically synthesizes an **Architecture Overview**, **Core Subsystems** breakdown, and persona-tailored **Onboarding Paths** (e.g., Core Contributor, API & Data Flow, Frontend / UI Explorer) mapped directly to real indexed files.
- Step-by-step guided tour with estimated reading times, completion checkboxes, focus-on-node triggers, and animated trajectory lines drawn across the graph.

### 3. Bug / PR Blast-Radius Simulator
- Paste a GitHub Pull Request URL, GitHub Issue URL, `#number`, file path, or bug description to analyze downstream impact.
- If a pasted PR or Issue URL belongs to a different public repository, Gitlens automatically switches context to that repository and simulates the blast radius.
- Highlights **Epicenter**, **Critical** (red), and **Medium risk** (amber) files on both the 3D graph (via radial impact arcs) and the inspector panel with hop distance and reasoning.

### 4. Live Call-Path Tracer
- Click any file node or ask natural-language architecture questions (such as *"Where does auth or session handling happen?"*) to trace execution across real repository files.
- Lights up the exact sequence of hops on the graph with an animated traveling pulse and step-by-step call explanations (`Prev hop`, `Inspect node`, `Next hop`).

### 5. Live File Breakdown, Source Viewer & Inspect Q&A
- Fetches raw file contents live from `raw.githubusercontent.com` and generates structured breakdowns covering file purpose, key symbols & exports, control/data flow, contributor notes, and resolved internal/external imports.
- Includes a line-numbered **Source** viewer with one-click copy and an **Inspect Q&A** tab grounded in the currently selected file and repository architecture.

### 6. Responsive Workspace & Dual-Theme UI
- Built with a **71UI**-inspired design system pairing **Inter** (with tabular numerals) and **Geist Mono**, light-first precision surfaces (`#FFFFFF` / `#FAFAFA` / `#F4F4F5`) with a designed dark mode toggle, hairline dividers, and glass floating HUD controls.
- Full keyboard navigation (`⌘K` / `Ctrl+K` to focus repository search, `Esc` to close the mobile menu, visible `:focus-visible` outlines, and skip-to-workspace link) plus a dedicated **Neural graph / Inspector** switcher on tablet and mobile viewports.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, D3.js (`d3`), Lucide Icons (`lucide-react`) |
| **Backend** | Node.js (v22+), Express 4, `tsx`, `dotenv` |
| **AI & Data** | Google GenAI SDK (`@google/genai`), GitHub REST API (`api.github.com`), Raw GitHub Content (`raw.githubusercontent.com`) |

---

## Project Structure

```text
.
├── index.html                  # HTML entry point, metadata, Inter & Geist Mono fonts
├── metadata.json               # Applet metadata and capability declarations
├── package.json                # Dependencies and npm scripts
├── server.ts                   # Express server + Vite dev middleware + GitHub & Gemini APIs
├── vite.config.ts              # Vite + React + Tailwind v4 configuration
└── src/
    ├── App.tsx                 # Main workspace shell, state orchestration, responsive layout
    ├── index.css               # 71UI light/dark CSS tokens, glass chrome, blueprint grid, motion rules
    ├── main.tsx                # React root mount
    ├── types/
    │   └── repo.ts             # Shared TypeScript interfaces for graph, files, blast radius & call paths
    └── components/
        ├── NeuralGraphCanvas.tsx   # D3 force simulation, 3D depth projection, overlays & HUD
        ├── OnboardingPanel.tsx     # Architecture overview, subsystems & persona tours
        ├── BlastRadiusPanel.tsx    # Bug / PR blast-radius simulator UI
        ├── CallPathPanel.tsx       # Natural-language & node-based call-path tracer UI
        ├── FileBreakdownPanel.tsx  # Live symbol breakdown, raw source viewer & Inspect Q&A
        └── DirectoryTreePanel.tsx  # Filterable indexed directory and file tree
```

---

## Getting Started

### Prerequisites
- **Node.js 20+** (tested on Node v22+)
- A **Google Gemini API key** (`GEMINI_API_KEY`)
- *(Optional)* A **GitHub Personal Access Token** (`GITHUB_TOKEN`) to raise GitHub REST API rate limits from 60 to 5,000 requests/hour

### Environment Variables

Create a `.env` file in the project root (see `.env.example`):

```env
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"
# Optional: raises GitHub API rate limit for large or frequent repository scans
# GITHUB_TOKEN="ghp_..."
```

### Installation & Local Development

```bash
# 1. Install dependencies
npm install

# 2. Start the Express + Vite development server on port 3000
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. By default, Gitlens loads `pmndrs/zustand` on startup, and you can switch to curated presets (`expressjs/express`, `pallets/flask`, `vitejs/vite`, `facebook/react`) or paste any public GitHub repository URL.

### Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts `server.ts` via `tsx` with Express API routes and Vite middleware on port `3000` |
| `npm run build` | Builds the production frontend bundle into `dist/` via Vite |
| `npm run start` | Runs `server.ts` in production mode serving the built `dist/` bundle |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npm run clean` | Removes `dist/` and `server.js` build artifacts |

---

## Backend API Reference

All routes are served by `server.ts` under `/api`:

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/health` | `GET` | Health check returning server status (`200 OK`) |
| `/api/repo/analyze` | `POST` | Fetches GitHub repo metadata & tree, parses imports, builds graph nodes/links, and generates architecture overview + onboarding paths. Cached in memory for 15 minutes. |
| `/api/repo/file` | `POST` | Fetches raw file source from GitHub, extracts internal/external imports, and returns an AI breakdown of symbols, control flow, and contributor tips. |
| `/api/repo/ask` | `POST` | Answers targeted questions about a selected file and returns clickable referenced file paths within the repository. |
| `/api/repo/blast-radius` | `POST` | Evaluates a GitHub PR/Issue URL, `#number`, file path, or bug description against the dependency graph to identify epicenter, critical, and medium-risk files. Returns `409 { switchRepo }` when a pasted PR/Issue points to another repository. |
| `/api/repo/trace-path` | `POST` | Traces an ordered multi-hop execution path across indexed files from a natural-language query or starting file path. |

### Reliability & Resilience
- **In-Memory Caching**: Repository analyses and valid file breakdowns use TTL-based in-memory LRU caching (`15` minutes) to keep repeated exploration fast and stay within API rate limits.
- **Retry & Fallback**: Gemini calls use exponential backoff retry logic (`withGeminiRetry`) for transient rate limits or `503` errors, falling back to deterministic graph heuristics when AI quota is unavailable.
- **Reduced Motion & Accessibility**: Respects `prefers-reduced-motion` and `prefers-reduced-transparency`, includes a skip link (`#main`), and enforces `44px` minimum mobile touch targets and `16px` mobile input text sizing.
