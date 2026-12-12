export type LogSeverity = 'critical' | 'error' | 'warn' | 'info' | 'debug';

export type LogWindowOption = 'all' | '15m' | '1h' | '6h' | '24h';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type IncidentOverallSeverity = 'critical' | 'high' | 'medium' | 'low';

export type StepPriority = 'immediate' | 'short_term' | 'follow_up';

export interface PreprocessOptions {
  service: string;
  window: LogWindowOption;
  topN: number;
  dropRoutineNoise: boolean;
  redactSensitive: boolean;
}

export interface PatternCluster {
  id: string;
  severity: LogSeverity;
  template: string;
  count: number;
  firstSeen: string | null;
  lastSeen: string | null;
  firstLineNumber: number;
  sampleLine: string;
  services: string[];
  hasStackTrace: boolean;
  isChangeEvent: boolean;
  relevanceScore: number;
  sharePct: number;
}

export interface StackTraceGroup {
  id: string;
  exceptionHeader: string;
  topFrame: string;
  frames: string[];
  count: number;
  firstSeen: string | null;
  lastSeen: string | null;
  linkedPatternIds: string[];
}

export interface TimeBucket {
  label: string;
  startIso: string;
  critical: number;
  error: number;
  warn: number;
  info: number;
  total: number;
}

export interface SeverityCounts {
  critical: number;
  error: number;
  warn: number;
  info: number;
  debug: number;
}

export interface CompressionStats {
  rawLines: number;
  nonEmptyLines: number;
  parsedEvents: number;
  eventsAfterWindow: number;
  windowExcluded: number;
  noiseDropped: number;
  uniquePatternsTotal: number;
  patternsKept: number;
  eventsCoveredByTopN: number;
  stackTracesTotal: number;
  uniqueStackTraces: number;
  rawChars: number;
  condensedChars: number;
  rawTokensEst: number;
  condensedTokensEst: number;
  tokenReductionPct: number;
  spanStart: string | null;
  spanEnd: string | null;
  detectedFormat: 'plain' | 'json' | 'nginx' | 'mixed';
  redactionsApplied: number;
  severityCounts: SeverityCounts;
}

export interface PreprocessedSummary {
  service: string;
  window: LogWindowOption;
  topN: number;
  stats: CompressionStats;
  patterns: PatternCluster[];
  allPatternsCount: number;
  changeHighlights: PatternCluster[];
  stackTraces: StackTraceGroup[];
  timelineBuckets: TimeBucket[];
  condensedText: string;
}

export interface TimelineEvent {
  id: string;
  timestamp: string;
  title: string;
  severity: LogSeverity;
  summary: string;
  patternIds: string[];
  occurrenceCount: number;
  stackTraceId: string | null;
}

export interface RootCauseHypothesis {
  rank: number;
  title: string;
  confidence: ConfidenceLevel;
  confidenceRationale: string;
  evidence: string;
  patternIds: string[];
  rulingOutNote: string;
}

export interface NextStepItem {
  step: number;
  priority: StepPriority;
  action: string;
  rationale: string;
  commandOrQuery: string | null;
}

export interface IncidentAnalysis {
  headline: string;
  overallSeverity: IncidentOverallSeverity;
  executiveSummary: string;
  impactScope: string;
  timeline: TimelineEvent[];
  rootCauses: RootCauseHypothesis[];
  nextSteps: NextStepItem[];
}

export interface ModelUsage {
  promptTokenCount: number | null;
  candidatesTokenCount: number | null;
  totalTokenCount: number | null;
}

export interface AnalyzeResponse {
  preprocessed: PreprocessedSummary;
  analysis: IncidentAnalysis;
  modelUsage: ModelUsage;
  durationMs: number;
  analyzedAt: string;
}

export interface ConceptGroup {
  label: string;
  terms: string[];
}

export interface SampleIncidentMeta {
  id: string;
  shortLabel: string;
  title: string;
  service: string;
  stack: string;
  defaultWindow: LogWindowOption;
  summary: string;
  plantedRootCause: string;
  conceptGroups: ConceptGroup[];
  minGroupsForMatch: number;
  rawLineCount: number;
  rawTokensEst: number;
  condensedTokensEst: number;
  tokenReductionPct: number;
  patternsKept: number;
  uniqueStackTraces: number;
}

export interface SampleIncidentFull extends SampleIncidentMeta {
  rawLog: string;
}

export type BenchmarkVerdict = 'matched_top1' | 'matched_top3' | 'missed';

export interface GroundTruthCheck {
  verdict: BenchmarkVerdict;
  matchedRank: number | null;
  matchedConcepts: string[];
  missedConcepts: string[];
  requiredConcepts: number;
}

export interface BenchmarkItemResult {
  sampleId: string;
  title: string;
  service: string;
  stack: string;
  plantedRootCause: string;
  predictedTopCause: string;
  predictedConfidence: ConfidenceLevel;
  verdict: BenchmarkVerdict;
  matchedRank: number | null;
  matchedConcepts: string[];
  missedConcepts: string[];
  rawLines: number;
  rawTokensEst: number;
  condensedTokensEst: number;
  promptTokensActual: number | null;
  tokenReductionPct: number;
  uniquePatternsTotal: number;
  patternsKept: number;
  durationMs: number;
  evaluatedAt: string;
}

export interface SavedRun {
  id: string;
  title: string;
  service: string;
  sampleId: string | null;
  createdAt: string;
  rawLogExcerpt: string;
  options: PreprocessOptions;
  result: AnalyzeResponse;
  completedSteps: number[];
}

export const WINDOW_LABELS: Record<LogWindowOption, string> = {
  all: 'All timestamps',
  '15m': 'Last 15 minutes',
  '1h': 'Last 1 hour',
  '6h': 'Last 6 hours',
  '24h': 'Last 24 hours',
};

export const MAX_LOG_CHARS = 1_500_000;
