import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type {
  BlastRadiusImpact,
  BlastRadiusResponse,
  CallPathResponse,
  CallPathStep,
  FileBreakdown,
  FileDetailResponse,
  FileImportRef,
  GraphLink,
  GraphNode,
  LanguageStat,
  NodeRole,
  OnboardingPath,
  RepoAnalysisResponse,
  RepoQuestionResponse,
  SubsystemSummary,
} from './src/types/repo.ts';

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'Repo3D-Explorer',
    Accept: 'application/vnd.github.v3+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const repoCache = new Map<string, CacheEntry<RepoAnalysisResponse>>();
const fileCache = new Map<string, CacheEntry<FileDetailResponse>>();

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, maxEntries: number): void {
  if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function parseRepoInput(raw: string): { owner: string; repo: string; branchHint?: string } | null {
  const trimmed = raw.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!trimmed) return null;

  // Handle shorthand: owner/repo
  const shorthandMatch = trimmed.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (shorthandMatch) {
    return { owner: shorthandMatch[1], repo: shorthandMatch[2] };
  }

  // Handle full URL: https://github.com/owner/repo(/tree/branch)?
  let urlStr = trimmed;
  if (!/^https?:\/\//i.test(urlStr)) {
    urlStr = `https://${urlStr}`;
  }

  try {
    const parsed = new URL(urlStr);
    if (!parsed.hostname.toLowerCase().endsWith('github.com')) {
      return null;
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1];
    if (!/^[a-zA-Z0-9_.-]+$/.test(owner) || !/^[a-zA-Z0-9_.-]+$/.test(repo)) {
      return null;
    }
    let branchHint: string | undefined;
    if (parts[2] === 'tree' && parts[3]) {
      branchHint = parts[3];
    }
    return { owner, repo, branchHint };
  } catch {
    return null;
  }
}

const IGNORED_PATH_SEGMENTS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.output',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'vendor',
  'target',
  '.turbo',
  '.cache',
  '.idea',
  '.vscode',
]);

const IGNORED_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'tiff',
  'woff', 'woff2', 'ttf', 'eot', 'otf',
  'mp4', 'webm', 'mov', 'mp3', 'wav', 'ogg',
  'zip', 'tar', 'gz', '7z', 'rar', 'pdf', 'wasm', 'bin', 'exe', 'dll', 'so', 'dylib',
  'lock', 'map', 'min.js', 'min.css',
]);

const IGNORED_FILENAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'Cargo.lock',
  'poetry.lock',
  'Gemfile.lock',
  'composer.lock',
  '.DS_Store',
]);

function isIgnoredPath(filePath: string): boolean {
  const segments = filePath.split('/');
  for (const seg of segments) {
    if (IGNORED_PATH_SEGMENTS.has(seg)) return true;
  }
  const base = segments[segments.length - 1] ?? '';
  if (IGNORED_FILENAMES.has(base)) return true;
  const lower = base.toLowerCase();
  if (lower.endsWith('.min.js') || lower.endsWith('.min.css') || lower.endsWith('.d.ts.map')) {
    return true;
  }
  const ext = getExtension(base);
  if (IGNORED_EXTENSIONS.has(ext)) return true;
  return false;
}

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0 || idx === fileName.length - 1) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

function detectLanguage(fileName: string): string {
  const ext = getExtension(fileName);
  const map: Record<string, string> = {
    ts: 'TypeScript',
    tsx: 'TypeScript',
    mts: 'TypeScript',
    cts: 'TypeScript',
    js: 'JavaScript',
    jsx: 'JavaScript',
    mjs: 'JavaScript',
    cjs: 'JavaScript',
    py: 'Python',
    rs: 'Rust',
    go: 'Go',
    java: 'Java',
    kt: 'Kotlin',
    rb: 'Ruby',
    php: 'PHP',
    c: 'C',
    h: 'C/C++',
    cpp: 'C++',
    hpp: 'C++',
    cs: 'C#',
    swift: 'Swift',
    vue: 'Vue',
    svelte: 'Svelte',
    css: 'CSS',
    scss: 'SCSS',
    html: 'HTML',
    json: 'JSON',
    yaml: 'YAML',
    yml: 'YAML',
    toml: 'TOML',
    md: 'Markdown',
    mdx: 'Markdown',
    sql: 'SQL',
    sh: 'Shell',
    bash: 'Shell',
  };
  if (fileName === 'Dockerfile') return 'Docker';
  if (fileName === 'Makefile') return 'Make';
  return map[ext] ?? (ext ? ext.toUpperCase() : 'Text');
}

function classifyRole(filePath: string, type: 'tree' | 'blob'): NodeRole {
  if (filePath === '') return 'root';
  if (type === 'tree') return 'directory';

  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? '';

  if (
    lower.includes('/test') ||
    lower.includes('__tests__') ||
    lower.startsWith('test/') ||
    lower.startsWith('tests/') ||
    base.includes('.test.') ||
    base.includes('.spec.') ||
    base.startsWith('test_')
  ) {
    return 'test';
  }

  if (
    base === 'readme.md' ||
    base.endsWith('.md') ||
    base.endsWith('.mdx') ||
    lower.startsWith('docs/') ||
    base === 'license' ||
    base === 'changelog.md'
  ) {
    return 'docs';
  }

  if (
    base === 'package.json' ||
    base === 'tsconfig.json' ||
    base === 'cargo.toml' ||
    base === 'pyproject.toml' ||
    base === 'go.mod' ||
    base === 'dockerfile' ||
    base.startsWith('vite.config') ||
    base.startsWith('next.config') ||
    base.startsWith('webpack.config') ||
    base.startsWith('.eslintrc') ||
    base.startsWith('eslint.config') ||
    base.endsWith('.yml') ||
    base.endsWith('.yaml') ||
    base.endsWith('.toml') ||
    base.endsWith('.json') ||
    lower.startsWith('.github/')
  ) {
    return 'config';
  }

  if (
    /^(main|index|app|server|cli|mod|lib|__init__|__main__)\.(ts|tsx|js|jsx|mjs|py|rs|go)$/.test(base) ||
    /\/(main|index|app|server|cli)\.(ts|tsx|js|jsx|mjs|py|rs|go)$/.test(lower)
  ) {
    return 'entry';
  }

  if (
    lower.includes('/api/') ||
    lower.includes('/routes/') ||
    lower.includes('/controllers/') ||
    lower.includes('/server/') ||
    lower.includes('/endpoints/') ||
    lower.includes('router') ||
    lower.includes('middleware')
  ) {
    return 'api';
  }

  if (
    base.endsWith('.tsx') ||
    base.endsWith('.jsx') ||
    base.endsWith('.vue') ||
    base.endsWith('.svelte') ||
    base.endsWith('.css') ||
    base.endsWith('.scss') ||
    base.endsWith('.html') ||
    lower.includes('/components/') ||
    lower.includes('/pages/') ||
    lower.includes('/views/') ||
    lower.includes('/ui/')
  ) {
    return 'ui';
  }

  if (base.endsWith('.svg')) {
    return 'asset';
  }

  return 'core';
}

function hashUnit(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function computeZLayer(role: NodeRole, depth: number, filePath: string): number {
  const jitter = (hashUnit(filePath) - 0.5) * 0.28;
  switch (role) {
    case 'root':
      return 0;
    case 'entry':
      return Math.max(-1, Math.min(1, 0.82 + jitter * 0.4));
    case 'api':
      return Math.max(-1, Math.min(1, 0.62 + jitter));
    case 'core':
      return Math.max(-1, Math.min(1, 0.35 + jitter));
    case 'ui':
      return Math.max(-1, Math.min(1, 0.48 + jitter));
    case 'directory':
      return Math.max(-1, Math.min(1, 0.15 - depth * 0.08 + jitter * 0.5));
    case 'config':
      return Math.max(-1, Math.min(1, -0.45 + jitter));
    case 'docs':
      return Math.max(-1, Math.min(1, -0.65 + jitter));
    case 'test':
      return Math.max(-1, Math.min(1, -0.82 + jitter * 0.5));
    default:
      return Math.max(-1, Math.min(1, -0.3 + jitter));
  }
}

function scoreTreeFile(filePath: string, size: number): number {
  const role = classifyRole(filePath, 'blob');
  const depth = filePath.split('/').length;
  let score = 0;

  if (role === 'entry') score += 100;
  else if (role === 'api') score += 82;
  else if (role === 'core') score += 74;
  else if (role === 'ui') score += 68;
  else if (role === 'config') score += 55;
  else if (role === 'docs') score += 45;
  else if (role === 'test') score += 18;
  else score += 10;

  // Boost top-level essentials
  if (depth === 1) score += 28;
  else if (depth === 2) score += 16;
  else if (depth === 3) score += 8;
  else score -= (depth - 3) * 6;

  // Prefer files in standard source roots
  if (/^(src|lib|app|packages|core|server|api|client)\//i.test(filePath)) {
    score += 22;
  }
  if (/^(examples?|benchmarks?|fixtures?|__mocks__|locales?)\//i.test(filePath)) {
    score -= 35;
  }

  // Reasonable file size bonus
  if (size > 300 && size < 40000) score += 10;
  if (filePath.toLowerCase() === 'readme.md') score += 50;
  if (filePath.toLowerCase() === 'package.json') score += 45;

  return score;
}

function extractImportsFromSource(
  sourcePath: string,
  content: string,
  knownPathsSet: Set<string>
): FileImportRef[] {
  const refs: FileImportRef[] = [];
  const seenRaw = new Set<string>();
  const dir = sourcePath.includes('/') ? sourcePath.slice(0, sourcePath.lastIndexOf('/')) : '';

  const patterns = [
    /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /from\s+(\.[a-zA-Z0-9_.]*)\s+import\s+/g,
  ];

  const resolveCandidate = (specifier: string): string | null => {
    if (specifier.startsWith('.')) {
      let joined: string;
      if (specifier.startsWith('./') || specifier.startsWith('../')) {
        joined = path.posix.normalize(dir ? `${dir}/${specifier}` : specifier);
      } else {
        // Python relative import like .utils or ..core.auth
        const dotsMatch = specifier.match(/^(\.+)(.*)$/);
        if (!dotsMatch) return null;
        const upCount = dotsMatch[1].length - 1;
        const relModule = dotsMatch[2].replace(/\./g, '/');
        const parts = dir ? dir.split('/') : [];
        const baseParts = upCount > 0 ? parts.slice(0, Math.max(0, parts.length - upCount)) : parts;
        joined = [...baseParts, relModule].filter(Boolean).join('/');
      }

      const candidates = [
        joined,
        `${joined}.ts`,
        `${joined}.tsx`,
        `${joined}.js`,
        `${joined}.jsx`,
        `${joined}.mjs`,
        `${joined}.py`,
        `${joined}.go`,
        `${joined}.rs`,
        `${joined}/index.ts`,
        `${joined}/index.tsx`,
        `${joined}/index.js`,
        `${joined}/index.jsx`,
        `${joined}/__init__.py`,
      ];

      // Handle TypeScript importing .js that resolves to .ts/.tsx
      if (joined.endsWith('.js')) {
        const stem = joined.slice(0, -3);
        candidates.push(`${stem}.ts`, `${stem}.tsx`);
      }

      for (const cand of candidates) {
        if (knownPathsSet.has(cand)) return cand;
      }
    } else if (specifier.startsWith('@/') || specifier.startsWith('~/')) {
      const stripped = specifier.slice(2);
      const candidates = [
        stripped,
        `src/${stripped}`,
        `${stripped}.ts`,
        `${stripped}.tsx`,
        `src/${stripped}.ts`,
        `src/${stripped}.tsx`,
        `${stripped}/index.ts`,
        `src/${stripped}/index.ts`,
      ];
      for (const cand of candidates) {
        if (knownPathsSet.has(cand)) return cand;
      }
    }
    return null;
  };

  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      const raw = match[1]?.trim();
      if (!raw || seenRaw.has(raw)) continue;
      seenRaw.add(raw);
      refs.push({
        raw,
        resolvedPath: resolveCandidate(raw),
      });
      if (refs.length >= 40) break;
    }
  }

  return refs;
}

async function fetchRawGitHubFile(
  owner: string,
  repo: string,
  branch: string,
  filePath: string
): Promise<string | null> {
  const encodedPath = filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}`;
  try {
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': 'Repo3D-Explorer' },
    });
    if (res.ok) {
      return await res.text();
    }
  } catch {
    // fallback below
  }

  try {
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(apiUrl, { headers: getGitHubHeaders() });
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: string; encoding?: string };
    if (data.content && data.encoding === 'base64') {
      return Buffer.from(data.content, 'base64').toString('utf8');
    }
  } catch {
    return null;
  }
  return null;
}

function formatGitHubError(status: number, res: Response, bodyText: string): string {
  if (status === 404) {
    return 'Repository not found or is private. Check the owner/repo name and ensure it is public.';
  }
  if (status === 403 || status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const resetHeader = res.headers.get('x-ratelimit-reset');
    if (remaining === '0' && resetHeader) {
      const resetDate = new Date(Number(resetHeader) * 1000);
      return `GitHub public API rate limit reached. Resets around ${resetDate.toLocaleTimeString()}.`;
    }
    return 'GitHub API rate limit reached. Please wait a moment and try again.';
  }
  return `GitHub API returned status ${status}: ${bodyText.slice(0, 180)}`;
}

function buildFallbackOverview(
  fullName: string,
  description: string,
  language: string,
  nodes: GraphNode[]
): {
  architectureOverview: string;
  subsystems: SubsystemSummary[];
  onboardingPaths: OnboardingPath[];
} {
  const blobs = nodes.filter((n) => n.type === 'blob');
  const findFirst = (roles: NodeRole[], fallbackIdx = 0) =>
    blobs.find((n) => roles.includes(n.role))?.path ?? blobs[fallbackIdx]?.path ?? '';

  const readmePath = blobs.find((n) => n.name.toLowerCase() === 'readme.md')?.path ?? findFirst(['docs']);
  const configPath = blobs.find((n) => n.name.toLowerCase() === 'package.json')?.path ?? findFirst(['config']);
  const entryPath = findFirst(['entry', 'api', 'core']);
  const corePath = blobs.find((n) => n.role === 'core' && n.path !== entryPath)?.path ?? findFirst(['core', 'ui']);
  const uiOrTestPath = blobs.find((n) => n.role === 'ui' || n.role === 'test')?.path ?? corePath;

  const uniqueSteps = [readmePath, configPath, entryPath, corePath, uiOrTestPath].filter(Boolean);

  return {
    architectureOverview:
      description ||
      `${fullName} is a ${language || 'software'} repository mapped across ${blobs.length} indexed architectural nodes.`,
    subsystems: [
      {
        name: 'Entry & Configuration',
        description: 'Top-level project manifests, runtime initialization, and entry modules.',
        keyPaths: [configPath, entryPath].filter(Boolean),
      },
      {
        name: 'Core Implementation',
        description: 'Primary source modules implementing domain logic and shared abstractions.',
        keyPaths: [corePath, uiOrTestPath].filter(Boolean),
      },
    ],
    onboardingPaths: uniqueSteps.length
      ? [
          {
            id: 'quickstart-explorer',
            persona: 'Quickstart Explorer',
            goal: 'Understand project setup, entry points, and core code flow.',
            difficulty: 'Beginner',
            steps: uniqueSteps.slice(0, 4).map((fp, idx) => ({
              stepNumber: idx + 1,
              title: `Inspect ${fp.split('/').pop() ?? fp}`,
              filePath: fp,
              whyRead: 'Core structural anchor discovered from repository topology.',
              whatToLookFor: 'Exports, configuration flags, and module dependencies.',
              keySymbols: [],
              estimatedMinutes: 4,
            })),
          },
        ]
      : [],
  };
}

function normalizePathMatch(candidate: string, validPaths: Set<string>, validLowerMap: Map<string, string>): string | null {
  const cleaned = candidate.trim().replace(/^\/+/, '');
  if (validPaths.has(cleaned)) return cleaned;
  const lower = cleaned.toLowerCase();
  if (validLowerMap.has(lower)) return validLowerMap.get(lower) ?? null;
  for (const vp of validPaths) {
    if (vp.endsWith(`/${cleaned}`) || vp.toLowerCase().endsWith(`/${lower}`)) {
      return vp;
    }
  }
  return null;
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const message = err instanceof Error ? err.message : String(err);
      const isTransient =
        message.includes('503') ||
        message.includes('UNAVAILABLE') ||
        message.includes('500') ||
        message.includes('INTERNAL') ||
        message.includes('ECONNRESET');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 700 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function generateRepoIntelligence(params: {
  fullName: string;
  description: string;
  language: string;
  topics: string[];
  readmeExcerpt: string;
  manifestExcerpt: string;
  indexedFiles: Array<{ path: string; role: NodeRole; size: number }>;
  importEdgesSample: Array<{ source: string; target: string }>;
}): Promise<{
  architectureOverview: string;
  subsystems: SubsystemSummary[];
  onboardingPaths: OnboardingPath[];
}> {
  const ai = getGeminiClient();
  const validPaths = new Set(params.indexedFiles.map((f) => f.path));
  const validLowerMap = new Map(params.indexedFiles.map((f) => [f.path.toLowerCase(), f.path]));

  const fileCatalog = params.indexedFiles
    .slice(0, 125)
    .map((f) => `${f.path} [${f.role}]`)
    .join('\n');

  const edgeCatalog = params.importEdgesSample
    .slice(0, 45)
    .map((e) => `${e.source} -> ${e.target}`)
    .join('\n');

  const prompt = `Analyze the public GitHub repository "${params.fullName}" and generate architectural intelligence and personalized developer onboarding paths.

Repository Metadata:
- Primary Language: ${params.language || 'Unknown'}
- Description: ${params.description || 'None provided'}
- Topics: ${params.topics.join(', ') || 'None'}

README Excerpt:
${params.readmeExcerpt || 'No README available.'}

Manifest / Package Config Excerpt:
${params.manifestExcerpt || 'No manifest available.'}

Indexed Repository Files (YOU MUST ONLY USE EXACT PATHS FROM THIS LIST):
${fileCatalog}

Detected Import Edges:
${edgeCatalog || 'None extracted'}

Instructions:
1. Write a sharp, concise architectural overview (2-3 sentences) explaining what the project does and how its codebase is organized.
2. Identify 3 to 4 core architectural subsystems. For each, list 2-4 exact keyPaths from the Indexed Repository Files list.
3. Create exactly 3 distinct Personalized Onboarding Paths tailored to different developer personas:
   - "Quickstart Explorer" (Beginner): Getting oriented fast from README/config to main entry point.
   - "Core Architecture Deep-Dive" (Intermediate): Understanding the central engine, state/routing, or primary abstractions.
   - "First-Time Contributor" (Intermediate or Advanced): Practical path from tests/config into a high-impact module ready for PRs.
4. Each onboarding path MUST have 4 or 5 ordered steps. Every step's "filePath" MUST match an exact path from the Indexed Repository Files list above.`;

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
    config: {
      systemInstruction:
        'You are a principal software architect guiding engineers into unfamiliar open-source codebases. Be accurate, concrete, and strictly reference only real file paths present in the provided file catalog.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          architectureOverview: {
            type: Type.STRING,
            description: 'Concise 2-3 sentence architectural summary of the repository.',
          },
          subsystems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                description: { type: Type.STRING },
                keyPaths: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['name', 'description', 'keyPaths'],
            },
          },
          onboardingPaths: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                persona: { type: Type.STRING },
                goal: { type: Type.STRING },
                difficulty: { type: Type.STRING },
                steps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      stepNumber: { type: Type.INTEGER },
                      title: { type: Type.STRING },
                      filePath: { type: Type.STRING },
                      whyRead: { type: Type.STRING },
                      whatToLookFor: { type: Type.STRING },
                      keySymbols: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      estimatedMinutes: { type: Type.INTEGER },
                    },
                    required: [
                      'stepNumber',
                      'title',
                      'filePath',
                      'whyRead',
                      'whatToLookFor',
                      'keySymbols',
                      'estimatedMinutes',
                    ],
                  },
                },
              },
              required: ['id', 'persona', 'goal', 'difficulty', 'steps'],
            },
          },
        },
        required: ['architectureOverview', 'subsystems', 'onboardingPaths'],
      },
    },
  })
  );

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as {
    architectureOverview?: string;
    subsystems?: SubsystemSummary[];
    onboardingPaths?: OnboardingPath[];
  };

  const fallbackFile = params.indexedFiles[0]?.path ?? '';

  const subsystems: SubsystemSummary[] = (parsed.subsystems ?? []).map((sub) => ({
    name: sub.name,
    description: sub.description,
    keyPaths: (sub.keyPaths ?? [])
      .map((p) => normalizePathMatch(p, validPaths, validLowerMap))
      .filter((p): p is string => Boolean(p)),
  }));

  const onboardingPaths: OnboardingPath[] = (parsed.onboardingPaths ?? []).map((p, idx) => {
    const diff = p.difficulty === 'Beginner' || p.difficulty === 'Advanced' ? p.difficulty : 'Intermediate';
    const validSteps = (p.steps ?? [])
      .map((step, sIdx) => {
        const matched = normalizePathMatch(step.filePath, validPaths, validLowerMap);
        if (!matched && !fallbackFile) return null;
        return {
          stepNumber: sIdx + 1,
          title: step.title,
          filePath: matched ?? fallbackFile,
          whyRead: step.whyRead,
          whatToLookFor: step.whatToLookFor,
          keySymbols: Array.isArray(step.keySymbols) ? step.keySymbols.slice(0, 5) : [],
          estimatedMinutes: Number(step.estimatedMinutes) || 5,
        };
      })
      .filter((s): s is NonNullable<typeof s> => s !== null);

    return {
      id: p.id || `path-${idx + 1}`,
      persona: p.persona,
      goal: p.goal,
      difficulty: diff,
      steps: validSteps,
    };
  });

  return {
    architectureOverview: parsed.architectureOverview || `Architectural map of ${params.fullName}.`,
    subsystems,
    onboardingPaths: onboardingPaths.filter((p) => p.steps.length > 0),
  };
}

async function generateFileBreakdown(params: {
  repoFullName: string;
  filePath: string;
  language: string;
  content: string;
  imports: FileImportRef[];
}): Promise<FileBreakdown> {
  const ai = getGeminiClient();
  const excerpt = params.content.slice(0, 14000);
  const importsList = params.imports.map((i) => i.raw).slice(0, 25).join(', ');

  const prompt = `Provide a live developer code breakdown for the file "${params.filePath}" inside the GitHub repository "${params.repoFullName}".

Language: ${params.language}
Detected Imports: ${importsList || 'None'}

Source Code:
\`\`\`
${excerpt}
\`\`\`

Return a concise, technical, high-signal breakdown covering:
1. purpose: 2 sentences explaining exactly what this file does and why it exists in the architecture.
2. roleLabel: Short 2-3 word architectural role (e.g. "Core Entry Point", "HTTP Router", "State Store", "UI Component", "Build Configuration").
3. keyComponents: Up to 6 important functions, classes, hooks, types, or exported objects found in the code above (only cite symbols actually present in the file).
4. dependenciesAndFlow: 2 sentences on what this file depends on and how data or control flows through it.
5. contributorTips: 1-2 practical sentences on edge cases, conventions, or things to watch out for when modifying this file.`;

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
    config: {
      systemInstruction:
        'You are a senior software engineer explaining a source file to a teammate. Cite only actual symbols and behavior visible in the provided source code.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          purpose: { type: Type.STRING },
          roleLabel: { type: Type.STRING },
          keyComponents: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                kind: { type: Type.STRING },
                summary: { type: Type.STRING },
              },
              required: ['name', 'kind', 'summary'],
            },
          },
          dependenciesAndFlow: { type: Type.STRING },
          contributorTips: { type: Type.STRING },
        },
        required: ['purpose', 'roleLabel', 'keyComponents', 'dependenciesAndFlow', 'contributorTips'],
      },
    },
  })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as FileBreakdown;
  return {
    purpose: parsed.purpose || 'Source module in the repository.',
    roleLabel: parsed.roleLabel || 'Source File',
    keyComponents: Array.isArray(parsed.keyComponents) ? parsed.keyComponents.slice(0, 6) : [],
    dependenciesAndFlow: parsed.dependenciesAndFlow || '',
    contributorTips: parsed.contributorTips || '',
  };
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/repo/analyze', async (req, res) => {
    try {
      const repoUrl = typeof req.body?.repoUrl === 'string' ? req.body.repoUrl : '';
      const parsedRepo = parseRepoInput(repoUrl);
      if (!parsedRepo) {
        res.status(400).json({
          error: 'Enter a valid public GitHub repository URL or owner/repo slug (for example, expressjs/express).',
        });
        return;
      }

      const cacheKey = `${parsedRepo.owner.toLowerCase()}/${parsedRepo.repo.toLowerCase()}@${parsedRepo.branchHint ?? 'default'}`;
      const cached = getCached(repoCache, cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      const headers = getGitHubHeaders();
      const repoRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(parsedRepo.owner)}/${encodeURIComponent(parsedRepo.repo)}`,
        { headers }
      );
      if (!repoRes.ok) {
        const bodyText = await repoRes.text();
        res.status(repoRes.status).json({ error: formatGitHubError(repoRes.status, repoRes, bodyText) });
        return;
      }

      const repoMeta = (await repoRes.json()) as {
        name: string;
        full_name: string;
        description: string | null;
        html_url: string;
        default_branch: string;
        stargazers_count: number;
        forks_count: number;
        open_issues_count: number;
        language: string | null;
        topics?: string[];
        license?: { spdx_id?: string; name?: string } | null;
        owner: { login: string; avatar_url: string };
      };

      const branch = parsedRepo.branchHint || repoMeta.default_branch || 'main';
      const treeRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(repoMeta.owner.login)}/${encodeURIComponent(repoMeta.name)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
        { headers }
      );
      if (!treeRes.ok) {
        const bodyText = await treeRes.text();
        res.status(treeRes.status).json({ error: formatGitHubError(treeRes.status, treeRes, bodyText) });
        return;
      }

      const treeData = (await treeRes.json()) as {
        tree?: Array<{ path: string; type: 'blob' | 'tree'; size?: number }>;
      };

      const rawItems = treeData.tree ?? [];
      const filteredBlobs = rawItems.filter(
        (item) => item.type === 'blob' && !isIgnoredPath(item.path)
      );

      // Compute full-tree language breakdown
      const langCounts = new Map<string, number>();
      for (const blob of filteredBlobs) {
        const base = blob.path.split('/').pop() ?? '';
        const lang = detectLanguage(base);
        if (lang !== 'Text' && lang !== 'JSON' && lang !== 'Markdown') {
          langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1);
        }
      }
      const totalLangFiles = Array.from(langCounts.values()).reduce((sum, c) => sum + c, 0) || 1;
      const languageBreakdown: LanguageStat[] = Array.from(langCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, count]) => ({
          name,
          count,
          percentage: Math.round((count / totalLangFiles) * 100),
        }));

      // Score and pick top 135 files so large repos remain crisp and legible in D3
      const scoredBlobs = filteredBlobs
        .map((item) => ({
          ...item,
          size: item.size ?? 0,
          score: scoreTreeFile(item.path, item.size ?? 0),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 135);

      const selectedPathSet = new Set(scoredBlobs.map((b) => b.path));
      const allKnownBlobSet = new Set(filteredBlobs.map((b) => b.path));

      // Build nodes map with root + ancestor directories + selected files
      const nodeMap = new Map<string, GraphNode>();
      const linkList: GraphLink[] = [];
      const linkKeys = new Set<string>();

      const rootId = '__root__';
      nodeMap.set(rootId, {
        id: rootId,
        name: repoMeta.name,
        path: '',
        type: 'tree',
        role: 'root',
        depth: 0,
        size: filteredBlobs.length,
        extension: '',
        language: repoMeta.language ?? 'Codebase',
        degree: 0,
        cluster: 'root',
        zLayer: 0,
      });

      const addLink = (source: string, target: string, kind: 'hierarchy' | 'import', weight: number) => {
        if (source === target) return;
        const key = `${source}->${target}:${kind}`;
        if (linkKeys.has(key)) return;
        linkKeys.add(key);
        linkList.push({ source, target, kind, weight });
      };

      for (const blob of scoredBlobs) {
        const parts = blob.path.split('/');
        const topCluster = parts.length > 1 ? parts[0] : 'root';
        let parentId = rootId;

        for (let i = 0; i < parts.length - 1; i++) {
          const dirPath = parts.slice(0, i + 1).join('/');
          if (!nodeMap.has(dirPath)) {
            nodeMap.set(dirPath, {
              id: dirPath,
              name: parts[i],
              path: dirPath,
              type: 'tree',
              role: 'directory',
              depth: i + 1,
              size: 0,
              extension: '',
              language: 'Directory',
              degree: 0,
              cluster: topCluster,
              zLayer: computeZLayer('directory', i + 1, dirPath),
            });
          }
          const dirNode = nodeMap.get(dirPath)!;
          dirNode.size += 1;
          addLink(parentId, dirPath, 'hierarchy', 1);
          parentId = dirPath;
        }

        const fileName = parts[parts.length - 1];
        const role = classifyRole(blob.path, 'blob');
        nodeMap.set(blob.path, {
          id: blob.path,
          name: fileName,
          path: blob.path,
          type: 'blob',
          role,
          depth: parts.length,
          size: blob.size,
          extension: getExtension(fileName),
          language: detectLanguage(fileName),
          degree: 0,
          cluster: topCluster,
          zLayer: computeZLayer(role, parts.length, blob.path),
        });
        addLink(parentId, blob.path, 'hierarchy', 1);
      }

      // Fetch README, manifest, and top ~20 source files in parallel to build real import edges
      const readmeEntry = filteredBlobs.find((b) => b.path.toLowerCase() === 'readme.md');
      const manifestEntry = filteredBlobs.find((b) =>
        ['package.json', 'pyproject.toml', 'cargo.toml', 'go.mod'].includes(b.path.toLowerCase())
      );

      const codeCandidatePaths = scoredBlobs
        .filter((b) => {
          const ext = getExtension(b.path);
          return (
            ['ts', 'tsx', 'js', 'jsx', 'mjs', 'py', 'go', 'rs', 'vue', 'svelte'].includes(ext) &&
            b.size < 120_000
          );
        })
        .slice(0, 20)
        .map((b) => b.path);

      const fetchTargets = new Set<string>(codeCandidatePaths);
      if (readmeEntry) fetchTargets.add(readmeEntry.path);
      if (manifestEntry) fetchTargets.add(manifestEntry.path);

      const rawContents = new Map<string, string>();
      await Promise.all(
        Array.from(fetchTargets).map(async (targetPath) => {
          const text = await fetchRawGitHubFile(repoMeta.owner.login, repoMeta.name, branch, targetPath);
          if (text !== null) {
            rawContents.set(targetPath, text);
          }
        })
      );

      const importEdges: Array<{ source: string; target: string }> = [];
      for (const codePath of codeCandidatePaths) {
        const text = rawContents.get(codePath);
        if (!text) continue;
        const refs = extractImportsFromSource(codePath, text, allKnownBlobSet);
        for (const ref of refs) {
          if (ref.resolvedPath && selectedPathSet.has(ref.resolvedPath)) {
            addLink(codePath, ref.resolvedPath, 'import', 1.6);
            importEdges.push({ source: codePath, target: ref.resolvedPath });
          }
        }
      }

      // Update node degrees
      for (const link of linkList) {
        const s = nodeMap.get(link.source);
        const t = nodeMap.get(link.target);
        if (s) s.degree += 1;
        if (t) t.degree += 1;
      }

      const nodes = Array.from(nodeMap.values());
      const readmeExcerpt = readmeEntry ? (rawContents.get(readmeEntry.path) ?? '').slice(0, 3500) : '';
      const manifestExcerpt = manifestEntry ? (rawContents.get(manifestEntry.path) ?? '').slice(0, 1500) : '';

      let architectureOverview = '';
      let subsystems: SubsystemSummary[] = [];
      let onboardingPaths: OnboardingPath[] = [];
      let aiWarning: string | undefined;

      try {
        const intelligence = await generateRepoIntelligence({
          fullName: repoMeta.full_name,
          description: repoMeta.description ?? '',
          language: repoMeta.language ?? '',
          topics: repoMeta.topics ?? [],
          readmeExcerpt,
          manifestExcerpt,
          indexedFiles: nodes
            .filter((n) => n.type === 'blob')
            .map((n) => ({ path: n.path, role: n.role, size: n.size })),
          importEdgesSample: importEdges,
        });
        architectureOverview = intelligence.architectureOverview;
        subsystems = intelligence.subsystems;
        onboardingPaths = intelligence.onboardingPaths;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gemini analysis failed';
        aiWarning = `AI architectural synthesis unavailable: ${message}`;
        const fallback = buildFallbackOverview(
          repoMeta.full_name,
          repoMeta.description ?? '',
          repoMeta.language ?? '',
          nodes
        );
        architectureOverview = fallback.architectureOverview;
        subsystems = fallback.subsystems;
        onboardingPaths = fallback.onboardingPaths;
      }

      const payload: RepoAnalysisResponse = {
        repo: {
          owner: repoMeta.owner.login,
          repo: repoMeta.name,
          fullName: repoMeta.full_name,
          description: repoMeta.description ?? '',
          url: repoMeta.html_url,
          defaultBranch: branch,
          stars: repoMeta.stargazers_count,
          forks: repoMeta.forks_count,
          openIssues: repoMeta.open_issues_count,
          language: repoMeta.language ?? 'Mixed',
          topics: repoMeta.topics ?? [],
          license: repoMeta.license?.spdx_id ?? repoMeta.license?.name ?? null,
          avatarUrl: repoMeta.owner.avatar_url,
          totalFilesInTree: filteredBlobs.length,
          indexedNodesCount: nodes.length,
          languageBreakdown,
        },
        nodes,
        links: linkList,
        architectureOverview,
        subsystems,
        onboardingPaths,
        aiWarning,
      };

      if (!aiWarning) {
        setCached(repoCache, cacheKey, payload, 15);
      }
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error while analyzing repository.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/repo/file', async (req, res) => {
    try {
      const owner = typeof req.body?.owner === 'string' ? req.body.owner.trim() : '';
      const repo = typeof req.body?.repo === 'string' ? req.body.repo.trim() : '';
      const branch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : 'main';
      const filePath = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
      const knownPaths = Array.isArray(req.body?.knownPaths)
        ? (req.body.knownPaths as string[])
        : [];

      if (!owner || !repo || !filePath) {
        res.status(400).json({ error: 'owner, repo, and path are required.' });
        return;
      }

      const cacheKey = `${owner.toLowerCase()}/${repo.toLowerCase()}@${branch}:${filePath}`;
      const cached = getCached(fileCache, cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      const rawText = await fetchRawGitHubFile(owner, repo, branch, filePath);
      if (rawText === null) {
        res.status(404).json({ error: `Could not fetch "${filePath}" from ${owner}/${repo}.` });
        return;
      }

      const maxPreviewChars = 48_000;
      const truncated = rawText.length > maxPreviewChars;
      const content = truncated ? rawText.slice(0, maxPreviewChars) : rawText;
      const fileName = filePath.split('/').pop() ?? filePath;
      const language = detectLanguage(fileName);
      const lineCount = rawText.split('\n').length;
      const knownSet = new Set(knownPaths);
      const imports = extractImportsFromSource(filePath, rawText, knownSet);

      let breakdown: FileBreakdown | null = null;
      let aiError: string | undefined;

      try {
        breakdown = await generateFileBreakdown({
          repoFullName: `${owner}/${repo}`,
          filePath,
          language,
          content: rawText,
          imports,
        });
      } catch (err) {
        aiError = err instanceof Error ? err.message : 'Gemini file breakdown unavailable.';
      }

      const encodedPath = filePath
        .split('/')
        .map((s: string) => encodeURIComponent(s))
        .join('/');

      const payload: FileDetailResponse = {
        path: filePath,
        name: fileName,
        size: Buffer.byteLength(rawText, 'utf8'),
        lineCount,
        language,
        htmlUrl: `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(branch)}/${encodedPath}`,
        content,
        truncated,
        imports,
        breakdown,
        aiError,
      };

      if (breakdown) {
        setCached(fileCache, cacheKey, payload, 80);
      }
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error fetching file.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/repo/ask', async (req, res) => {
    try {
      const repoFullName = typeof req.body?.repoFullName === 'string' ? req.body.repoFullName : '';
      const architectureOverview =
        typeof req.body?.architectureOverview === 'string' ? req.body.architectureOverview : '';
      const selectedFilePath =
        typeof req.body?.selectedFilePath === 'string' ? req.body.selectedFilePath : '';
      const selectedFileContent =
        typeof req.body?.selectedFileContent === 'string' ? req.body.selectedFileContent : '';
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      const indexedPaths = Array.isArray(req.body?.indexedPaths)
        ? (req.body.indexedPaths as string[]).slice(0, 120)
        : [];

      if (!repoFullName || !question) {
        res.status(400).json({ error: 'Repository name and question are required.' });
        return;
      }

      const ai = getGeminiClient();
      const prompt = `Repository: ${repoFullName}
Overview: ${architectureOverview}
Currently Inspected File: ${selectedFilePath || 'None'}
${selectedFileContent ? `File Excerpt:\n\`\`\`\n${selectedFileContent.slice(0, 8000)}\n\`\`\`` : ''}

Indexed File Paths in Repo:
${indexedPaths.join('\n')}

Developer Question: ${question}

Answer concisely in 2-5 sentences, grounded strictly in the repository structure and file excerpt above. Include up to 4 exact file paths from the Indexed File Paths list that relate to the answer.`;

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'You are a principal engineer helping a developer onboard onto an unfamiliar GitHub repository. Only cite file paths that exist in the provided Indexed File Paths list.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answer: { type: Type.STRING },
                referencedFiles: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['answer', 'referencedFiles'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as RepoQuestionResponse;
      const validSet = new Set(indexedPaths);
      const validLower = new Map(indexedPaths.map((p) => [p.toLowerCase(), p]));
      const referencedFiles = (parsed.referencedFiles ?? [])
        .map((p) => normalizePathMatch(p, validSet, validLower))
        .filter((p): p is string => Boolean(p));

      res.json({
        answer: parsed.answer || 'Unable to generate an answer.',
        referencedFiles,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to answer repository question.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/repo/blast-radius', async (req, res) => {
    try {
      const owner = typeof req.body?.owner === 'string' ? req.body.owner.trim() : '';
      const repo = typeof req.body?.repo === 'string' ? req.body.repo.trim() : '';
      const branch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : 'main';
      const rawInput = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
      const indexedPaths = Array.isArray(req.body?.indexedPaths)
        ? (req.body.indexedPaths as string[])
        : [];
      const rawLinks = Array.isArray(req.body?.links)
        ? (req.body.links as Array<{ source: string; target: string; kind: string }>)
        : [];

      if (!owner || !repo || !rawInput) {
        res.status(400).json({ error: 'Repository context and an Issue/PR link, #number, or file path are required.' });
        return;
      }

      const validSet = new Set(indexedPaths);
      const validLower = new Map(indexedPaths.map((p) => [p.toLowerCase(), p]));

      // Check if input is a GitHub PR or Issue URL
      const ghIssuePrMatch = rawInput.match(
        /github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)\/(pull|issues)\/(\d+)/i
      );
      const shortNumMatch = rawInput.match(/^#?(\d+)$/);

      let targetType: 'pr' | 'issue' | 'file' = 'file';
      let targetTitle = '';
      let targetUrl: string | undefined;
      let contextText = '';
      let seedFiles: string[] = [];

      if (ghIssuePrMatch) {
        const [, urlOwner, urlRepo, kindStr, numStr] = ghIssuePrMatch;
        if (
          urlOwner.toLowerCase() !== owner.toLowerCase() ||
          urlRepo.toLowerCase() !== repo.toLowerCase()
        ) {
          res.status(409).json({
            switchRepo: `${urlOwner}/${urlRepo}`,
            error: `This ${kindStr === 'pull' ? 'PR' : 'Issue'} belongs to ${urlOwner}/${urlRepo}.`,
          });
          return;
        }
        targetType = kindStr.toLowerCase() === 'pull' ? 'pr' : 'issue';
        const num = Number(numStr);
        const headers = getGitHubHeaders();

        if (targetType === 'pr') {
          const [prRes, filesRes] = await Promise.all([
            fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${num}`, { headers }),
            fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${num}/files?per_page=35`, { headers }),
          ]);
          if (!prRes.ok) {
            const bodyText = await prRes.text();
            res.status(prRes.status).json({ error: formatGitHubError(prRes.status, prRes, bodyText) });
            return;
          }
          const prData = (await prRes.json()) as { title: string; body: string | null; html_url: string; state: string };
          targetTitle = `PR #${num}: ${prData.title}`;
          targetUrl = prData.html_url;
          let changedDetails = '';
          if (filesRes.ok) {
            const prFiles = (await filesRes.json()) as Array<{ filename: string; status: string; changes: number; patch?: string }>;
            seedFiles = prFiles
              .map((f) => normalizePathMatch(f.filename, validSet, validLower))
              .filter((p): p is string => Boolean(p));
            changedDetails = prFiles
              .slice(0, 18)
              .map((f) => `- ${f.filename} (${f.status}, ${f.changes} changes)\n${(f.patch ?? '').slice(0, 450)}`)
              .join('\n');
          }
          contextText = `Pull Request #${num}: ${prData.title}\nState: ${prData.state}\nDescription:\n${(prData.body ?? '').slice(0, 2000)}\n\nChanged Files:\n${changedDetails || 'None listed'}`;
        } else {
          const issueRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${num}`,
            { headers }
          );
          if (!issueRes.ok) {
            const bodyText = await issueRes.text();
            res.status(issueRes.status).json({ error: formatGitHubError(issueRes.status, issueRes, bodyText) });
            return;
          }
          const issueData = (await issueRes.json()) as {
            title: string;
            body: string | null;
            html_url: string;
            state: string;
            labels?: Array<{ name: string }>;
          };
          targetTitle = `Issue #${num}: ${issueData.title}`;
          targetUrl = issueData.html_url;
          const labels = (issueData.labels ?? []).map((l) => l.name).join(', ');
          contextText = `GitHub Issue #${num}: ${issueData.title}\nState: ${issueData.state}\nLabels: ${labels || 'None'}\nBody:\n${(issueData.body ?? '').slice(0, 2800)}`;
        }
      } else if (shortNumMatch) {
        const num = Number(shortNumMatch[1]);
        const headers = getGitHubHeaders();
        const issueRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${num}`,
          { headers }
        );
        if (!issueRes.ok) {
          const bodyText = await issueRes.text();
          res.status(issueRes.status).json({ error: formatGitHubError(issueRes.status, issueRes, bodyText) });
          return;
        }
        const issueData = (await issueRes.json()) as {
          title: string;
          body: string | null;
          html_url: string;
          state: string;
          pull_request?: unknown;
        };
        if (issueData.pull_request) {
          targetType = 'pr';
          targetTitle = `PR #${num}: ${issueData.title}`;
          const filesRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${num}/files?per_page=35`,
            { headers }
          );
          let changedDetails = '';
          if (filesRes.ok) {
            const prFiles = (await filesRes.json()) as Array<{ filename: string; status: string; changes: number; patch?: string }>;
            seedFiles = prFiles
              .map((f) => normalizePathMatch(f.filename, validSet, validLower))
              .filter((p): p is string => Boolean(p));
            changedDetails = prFiles
              .slice(0, 18)
              .map((f) => `- ${f.filename} (${f.status}, ${f.changes} changes)`)
              .join('\n');
          }
          contextText = `Pull Request #${num}: ${issueData.title}\nDescription:\n${(issueData.body ?? '').slice(0, 2000)}\n\nChanged Files:\n${changedDetails}`;
        } else {
          targetType = 'issue';
          targetTitle = `Issue #${num}: ${issueData.title}`;
          contextText = `GitHub Issue #${num}: ${issueData.title}\nDescription:\n${(issueData.body ?? '').slice(0, 2800)}`;
        }
        targetUrl = issueData.html_url;
      } else {
        const matchedFile = normalizePathMatch(rawInput, validSet, validLower);
        if (matchedFile) {
          targetType = 'file';
          targetTitle = `Change Simulation: ${matchedFile}`;
          seedFiles = [matchedFile];
          const rawCode = await fetchRawGitHubFile(owner, repo, branch, matchedFile);
          contextText = `Simulated breaking change or refactor in file "${matchedFile}".\n\nFile Excerpt:\n${(rawCode ?? '').slice(0, 5000)}`;
        } else {
          targetType = 'issue';
          targetTitle = `Bug Simulation: ${rawInput.slice(0, 72)}`;
          contextText = `Reported Bug / Change Description:\n${rawInput}`;
        }
      }

      // Compute 1-hop and 2-hop graph adjacency from real links around seedFiles
      const adjacency = new Map<string, Set<string>>();
      for (const l of rawLinks) {
        if (!adjacency.has(l.source)) adjacency.set(l.source, new Set());
        if (!adjacency.has(l.target)) adjacency.set(l.target, new Set());
        adjacency.get(l.source)!.add(l.target);
        adjacency.get(l.target)!.add(l.source);
      }

      const hop1 = new Set<string>();
      const hop2 = new Set<string>();
      for (const sf of seedFiles) {
        for (const n1 of adjacency.get(sf) ?? []) {
          if (validSet.has(n1) && !seedFiles.includes(n1)) {
            hop1.add(n1);
          }
        }
      }
      for (const h1 of hop1) {
        for (const n2 of adjacency.get(h1) ?? []) {
          if (validSet.has(n2) && !seedFiles.includes(n2) && !hop1.has(n2)) {
            hop2.add(n2);
          }
        }
      }

      const importEdgesList = rawLinks
        .filter((l) => l.kind === 'import')
        .slice(0, 60)
        .map((l) => `${l.source} -> ${l.target}`)
        .join('\n');

      const ai = getGeminiClient();
      const prompt = `Simulate the architectural blast radius for "${owner}/${repo}" given this change or bug context.

Target: ${targetTitle}
Context:
${contextText}

Seed / Epicenter Files Detected: ${seedFiles.join(', ') || 'Identify from context'}
1-Hop Graph Neighbors: ${Array.from(hop1).slice(0, 25).join(', ') || 'None'}
2-Hop Graph Neighbors: ${Array.from(hop2).slice(0, 25).join(', ') || 'None'}

Import Edges in Graph:
${importEdgesList || 'None'}

All Indexed Files in Graph (ONLY RETURN EXACT PATHS FROM THIS LIST):
${indexedPaths.slice(0, 130).join('\n')}

Instructions:
1. Write a concise 2-sentence summary of the blast radius and primary breakage risk.
2. Identify 1 to 4 epicenterPaths (the directly modified or root-cause files from the indexed list).
3. Identify 4 to 14 connected or downstream files (impactedNodes) that could break or require updates if the epicenter changes:
   - Use severity "critical" (highlighted in RED) for direct callers, importers, shared types/contracts, or tests tightly coupled to the change.
   - Use severity "warning" (highlighted in AMBER) for secondary consumers, configuration, UI wrappers, or downstream modules at moderate risk.
   - Give each impacted node a crisp 1-sentence reason explaining specifically what could break, and hopDistance (1 for direct, 2 for indirect).`;

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'You are a principal reliability engineer performing blast-radius impact analysis on a codebase graph. Only cite exact file paths from the provided Indexed Files list.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                epicenterPaths: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                impactedNodes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      filePath: { type: Type.STRING },
                      severity: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      hopDistance: { type: Type.INTEGER },
                    },
                    required: ['filePath', 'severity', 'reason', 'hopDistance'],
                  },
                },
              },
              required: ['summary', 'epicenterPaths', 'impactedNodes'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        summary?: string;
        epicenterPaths?: string[];
        impactedNodes?: Array<{
          filePath: string;
          severity: string;
          reason: string;
          hopDistance: number;
        }>;
      };

      const epicenterPaths = Array.from(
        new Set(
          [...seedFiles, ...(parsed.epicenterPaths ?? [])]
            .map((p) => normalizePathMatch(p, validSet, validLower))
            .filter((p): p is string => Boolean(p))
        )
      ).slice(0, 6);

      const seenImpact = new Set<string>(epicenterPaths);
      const impactedNodes: BlastRadiusImpact[] = [];
      for (const item of parsed.impactedNodes ?? []) {
        const matched = normalizePathMatch(item.filePath, validSet, validLower);
        if (!matched || seenImpact.has(matched)) continue;
        seenImpact.add(matched);
        impactedNodes.push({
          filePath: matched,
          severity: item.severity === 'critical' ? 'critical' : 'warning',
          reason: item.reason,
          hopDistance: Number(item.hopDistance) === 2 ? 2 : 1,
        });
      }

      const payload: BlastRadiusResponse = {
        targetTitle,
        targetType,
        targetUrl,
        summary: parsed.summary || 'Simulated dependency blast radius across connected repository modules.',
        epicenterPaths,
        impactedNodes,
      };
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to simulate blast radius.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/repo/trace-path', async (req, res) => {
    try {
      const owner = typeof req.body?.owner === 'string' ? req.body.owner.trim() : '';
      const repo = typeof req.body?.repo === 'string' ? req.body.repo.trim() : '';
      const branch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : 'main';
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const startFilePath =
        typeof req.body?.startFilePath === 'string' ? req.body.startFilePath.trim() : '';
      const architectureOverview =
        typeof req.body?.architectureOverview === 'string' ? req.body.architectureOverview : '';
      const indexedPaths = Array.isArray(req.body?.indexedPaths)
        ? (req.body.indexedPaths as string[])
        : [];
      const rawLinks = Array.isArray(req.body?.links)
        ? (req.body.links as Array<{ source: string; target: string; kind: string }>)
        : [];

      if (!owner || !repo || (!query && !startFilePath)) {
        res.status(400).json({ error: 'Provide a trace question or select a starting node.' });
        return;
      }

      const validSet = new Set(indexedPaths);
      const validLower = new Map(indexedPaths.map((p) => [p.toLowerCase(), p]));

      let startContent = '';
      if (startFilePath && validSet.has(startFilePath)) {
        startContent = (await fetchRawGitHubFile(owner, repo, branch, startFilePath)) ?? '';
      }

      const importEdgesList = rawLinks
        .filter((l) => l.kind === 'import')
        .slice(0, 75)
        .map((l) => `${l.source} -> ${l.target}`)
        .join('\n');

      const traceGoal = query
        ? `User Question / Flow to Trace: "${query}"${startFilePath ? ` (Context file: ${startFilePath})` : ''}`
        : `Trace the live execution & call path starting from or passing through "${startFilePath}".`;

      const ai = getGeminiClient();
      const prompt = `Trace an exact step-by-step call path through the repository "${owner}/${repo}".

Architecture Overview:
${architectureOverview}

${traceGoal}

${startContent ? `Source Code Excerpt of ${startFilePath}:\n\`\`\`\n${startContent.slice(0, 8000)}\n\`\`\`\n` : ''}
Detected Import Call Edges:
${importEdgesList || 'None extracted'}

Indexed Files in Graph (EVERY step filePath MUST COME VERBATIM FROM THIS LIST):
${indexedPaths.slice(0, 130).join('\n')}

Instructions:
1. Give the traced path a crisp title (e.g., "Authentication Middleware Flow" or "Store Creation & React Hook Binding").
2. Write a 2-sentence summary of how control/data moves along this call chain.
3. Produce 3 to 6 ordered Call Path steps following actual runtime execution or module invocation across the codebase:
   - stepNumber (1, 2, 3...)
   - filePath (exact path from the Indexed Files list)
   - symbolOrAction (the specific function, hook, class, or entry mechanism invoked at this hop)
   - explanation (1-2 concrete sentences explaining what happens at this hop and how it calls or hands off to the next file).`;

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'You are a staff engineer tracing runtime call paths across a real repository. Every filePath must exist verbatim in the provided Indexed Files list.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                summary: { type: Type.STRING },
                steps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      stepNumber: { type: Type.INTEGER },
                      filePath: { type: Type.STRING },
                      symbolOrAction: { type: Type.STRING },
                      explanation: { type: Type.STRING },
                    },
                    required: ['stepNumber', 'filePath', 'symbolOrAction', 'explanation'],
                  },
                },
              },
              required: ['title', 'summary', 'steps'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        title?: string;
        summary?: string;
        steps?: Array<{
          stepNumber: number;
          filePath: string;
          symbolOrAction: string;
          explanation: string;
        }>;
      };

      const steps: CallPathStep[] = [];
      for (const st of parsed.steps ?? []) {
        const matched = normalizePathMatch(st.filePath, validSet, validLower);
        if (!matched) continue;
        steps.push({
          stepNumber: steps.length + 1,
          filePath: matched,
          symbolOrAction: st.symbolOrAction,
          explanation: st.explanation,
        });
      }

      const payload: CallPathResponse = {
        title: parsed.title || 'Traced Call Path',
        summary: parsed.summary || 'Step-by-step execution trajectory across connected modules.',
        steps,
      };
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to trace call path.';
      res.status(500).json({ error: msg });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gitlens server listening on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start Gitlens server:', err);
    process.exit(1);
  });
}
