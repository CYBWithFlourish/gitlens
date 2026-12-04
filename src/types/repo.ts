export type NodeRole =
  | 'root'
  | 'directory'
  | 'entry'
  | 'core'
  | 'ui'
  | 'api'
  | 'config'
  | 'test'
  | 'docs'
  | 'asset';

export interface GraphNode {
  id: string;
  name: string;
  path: string;
  type: 'tree' | 'blob';
  role: NodeRole;
  depth: number;
  size: number;
  extension: string;
  language: string;
  degree: number;
  cluster: string;
  zLayer: number;
}

export interface GraphLink {
  source: string;
  target: string;
  kind: 'hierarchy' | 'import';
  weight: number;
}

export interface OnboardingStep {
  stepNumber: number;
  title: string;
  filePath: string;
  whyRead: string;
  whatToLookFor: string;
  keySymbols: string[];
  estimatedMinutes: number;
}

export interface OnboardingPath {
  id: string;
  persona: string;
  goal: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  steps: OnboardingStep[];
}

export interface LanguageStat {
  name: string;
  count: number;
  percentage: number;
}

export interface RepoSummary {
  owner: string;
  repo: string;
  fullName: string;
  description: string;
  url: string;
  defaultBranch: string;
  stars: number;
  forks: number;
  openIssues: number;
  language: string;
  topics: string[];
  license: string | null;
  avatarUrl: string;
  totalFilesInTree: number;
  indexedNodesCount: number;
  languageBreakdown: LanguageStat[];
}

export interface SubsystemSummary {
  name: string;
  description: string;
  keyPaths: string[];
}

export interface RepoAnalysisResponse {
  repo: RepoSummary;
  nodes: GraphNode[];
  links: GraphLink[];
  architectureOverview: string;
  subsystems: SubsystemSummary[];
  onboardingPaths: OnboardingPath[];
  aiWarning?: string;
}

export interface FileComponentItem {
  name: string;
  kind: string;
  summary: string;
}

export interface FileBreakdown {
  purpose: string;
  roleLabel: string;
  keyComponents: FileComponentItem[];
  dependenciesAndFlow: string;
  contributorTips: string;
}

export interface FileImportRef {
  raw: string;
  resolvedPath: string | null;
}

export interface FileDetailResponse {
  path: string;
  name: string;
  size: number;
  lineCount: number;
  language: string;
  htmlUrl: string;
  content: string;
  truncated: boolean;
  imports: FileImportRef[];
  breakdown: FileBreakdown | null;
  aiError?: string;
}

export interface RepoQuestionResponse {
  answer: string;
  referencedFiles: string[];
}

export interface BlastRadiusImpact {
  filePath: string;
  severity: 'critical' | 'warning';
  reason: string;
  hopDistance: number;
}

export interface BlastRadiusResponse {
  targetTitle: string;
  targetType: 'pr' | 'issue' | 'file';
  targetUrl?: string;
  summary: string;
  epicenterPaths: string[];
  impactedNodes: BlastRadiusImpact[];
}

export interface CallPathStep {
  stepNumber: number;
  filePath: string;
  symbolOrAction: string;
  explanation: string;
}

export interface CallPathResponse {
  title: string;
  summary: string;
  steps: CallPathStep[];
}

