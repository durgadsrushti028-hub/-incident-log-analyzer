import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Square,
  SquareCheckBig,
} from 'lucide-react';
import { motion } from 'motion/react';
import { evaluateRootCauseMatch } from '../../shared/pipeline.ts';
import type {
  AnalyzeResponse,
  LogSeverity,
  SampleIncidentFull,
} from '../../shared/types.ts';
import {
  CONFIDENCE_META,
  OVERALL_SEVERITY_META,
  PRIORITY_META,
  SEVERITY_META,
  formatDuration,
  formatShortClock,
} from '../lib/format.ts';

interface ResultViewProps {
  result: AnalyzeResponse | null;
  isAnalyzing: boolean;
  serviceHint: string;
  matchedSample: SampleIncidentFull | null;
  completedSteps: number[];
  onToggleStep: (stepNumber: number) => void;
  onJumpToPattern: (patternId: string) => void;
  onJumpToStack: (stackId: string) => void;
  onBackToAnalyzer: () => void;
}

type TimelineFilter = 'all' | 'critical' | 'error' | 'warn' | 'info';

const FILTER_ITEMS: Array<{ value: TimelineFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'critical', label: 'Critical' },
  { value: 'error', label: 'Error' },
  { value: 'warn', label: 'Warning' },
  { value: 'info', label: 'Info' },
];

export function ResultView({
  result,
  isAnalyzing,
  serviceHint,
  matchedSample,
  completedSteps,
  onToggleStep,
  onJumpToPattern,
  onJumpToStack,
  onBackToAnalyzer,
}: ResultViewProps) {
  const [expandedTimeline, setExpandedTimeline] = useState<Set<string>>(new Set());
  const [expandedRuleOut, setExpandedRuleOut] = useState<Set<number>>(new Set());
  const [severityFilter, setSeverityFilter] = useState<TimelineFilter>('all');
  const [showGroundTruth, setShowGroundTruth] = useState(false);
  const [copiedStep, setCopiedStep] = useState<number | null>(null);

  useEffect(() => {
    if (!result) return;
    // Open the earliest event and first critical/error event by default so the collapsible layout reads clearly
    const initial = new Set<string>();
    if (result.analysis.timeline[0]) {
      initial.add(result.analysis.timeline[0].id);
    }
    const firstHigh = result.analysis.timeline.find(
      (t) => t.severity === 'critical' || t.severity === 'error',
    );
    if (firstHigh) {
      initial.add(firstHigh.id);
    }
    setExpandedTimeline(initial);
    setExpandedRuleOut(new Set());
    setSeverityFilter('all');
    setShowGroundTruth(false);
  }, [result]);

  const patternMap = useMemo(() => {
    const map = new Map<string, AnalyzeResponse['preprocessed']['patterns'][number]>();
    if (result) {
      for (const p of result.preprocessed.patterns) map.set(p.id, p);
    }
    return map;
  }, [result]);

  const stackMap = useMemo(() => {
    const map = new Map<string, AnalyzeResponse['preprocessed']['stackTraces'][number]>();
    if (result) {
      for (const st of result.preprocessed.stackTraces) map.set(st.id, st);
    }
    return map;
  }, [result]);

  const groundTruthCheck = useMemo(() => {
    if (!result || !matchedSample) return null;
    return evaluateRootCauseMatch(
      matchedSample.conceptGroups,
      matchedSample.minGroupsForMatch,
      result.analysis.rootCauses,
    );
  }, [result, matchedSample]);

  if (isAnalyzing) {
    return (
      <div className="mx-auto max-w-[1220px] space-y-8" aria-busy="true" aria-live="polite">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#1B4FD8] dark:text-[#6B95FA]">
            Running incident analysis for {serviceHint || 'service'}
          </p>
          <div className="h-8 w-2/3 animate-pulse rounded bg-[#E4E8EF] dark:bg-[#1E2533]" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-[#ECEFF4] dark:bg-[#181E2A]" />
        </div>

        <div className="grid grid-cols-2 divide-y border-y border-[#E2E6EC] py-5 sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:border-[#242C3A] dark:divide-[#242C3A]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2 px-4 py-2 first:pl-0">
              <div className="h-3 w-20 animate-pulse rounded bg-[#E8ECF2] dark:bg-[#1B2230]" />
              <div className="h-6 w-28 animate-pulse rounded bg-[#DFE4EC] dark:bg-[#232B3B]" />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.06fr_0.94fr]">
          <div className="space-y-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-20 animate-pulse rounded-lg border border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#121720]"
              />
            ))}
          </div>
          <div className="space-y-6">
            <div className="h-64 animate-pulse rounded-lg border border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#121720]" />
            <div className="h-52 animate-pulse rounded-lg border border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#121720]" />
          </div>
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center py-24 text-center">
        <h1 className="text-xl font-semibold text-[#11161F] dark:text-[#EDF1F7]">
          No incident report yet
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#525E70] dark:text-[#94A3B8]">
          Paste raw server logs or select one of the planted sample scenarios to generate a collapsible timeline, ranked root-cause hypotheses, and debugging steps.
        </p>
        <button
          type="button"
          onClick={onBackToAnalyzer}
          className="mt-6 h-10 rounded-md bg-[#1B4FD8] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1641B3]"
        >
          Go to analyzer
        </button>
      </div>
    );
  }

  const { preprocessed, analysis, modelUsage, durationMs } = result;
  const stats = preprocessed.stats;
  const overallMeta = OVERALL_SEVERITY_META[analysis.overallSeverity];

  const filteredTimeline =
    severityFilter === 'all'
      ? analysis.timeline
      : analysis.timeline.filter((ev) => {
          if (severityFilter === 'info') return ev.severity === 'info' || ev.severity === 'debug';
          return ev.severity === severityFilter;
        });

  const allExpanded =
    filteredTimeline.length > 0 && filteredTimeline.every((ev) => expandedTimeline.has(ev.id));

  function toggleTimelineItem(id: string) {
    setExpandedTimeline((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleToggleAllTimeline() {
    if (allExpanded) {
      setExpandedTimeline(new Set());
    } else {
      setExpandedTimeline(new Set(filteredTimeline.map((ev) => ev.id)));
    }
  }

  function toggleRuleOut(rank: number) {
    setExpandedRuleOut((prev) => {
      const next = new Set(prev);
      if (next.has(rank)) next.delete(rank);
      else next.add(rank);
      return next;
    });
  }

  async function handleCopyCommand(stepNumber: number, command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedStep(stepNumber);
      window.setTimeout(() => {
        setCopiedStep((curr) => (curr === stepNumber ? null : curr));
      }, 1600);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  }

  const completedSet = new Set(completedSteps);
  const effectivePromptTokens = modelUsage.promptTokenCount ?? stats.condensedTokensEst;
  const spanLabel =
    stats.spanStart && stats.spanEnd
      ? `${formatShortClock(stats.spanStart)} – ${formatShortClock(stats.spanEnd)} UTC`
      : 'Timestamps inferred';

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-[1220px] space-y-8"
    >
      {/* Header summary */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#525E70] dark:text-[#94A3B8]">
          <span className={`font-semibold ${overallMeta.textClass}`}>{overallMeta.label}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[#1F2937] dark:text-[#DCE3EE]">{preprocessed.service}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{spanLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">Diagnosed in {formatDuration(durationMs)}</span>
        </div>

        <h1 className="max-w-4xl text-[28px] font-semibold leading-tight tracking-[-0.025em] text-[#11161F] dark:text-[#EDF1F7]">
          {analysis.headline}
        </h1>

        <p className="max-w-3xl text-[15px] leading-relaxed text-[#3E495B] dark:text-[#B2BDD0]">
          {analysis.executiveSummary}
        </p>

        <p className="text-xs text-[#525E70] dark:text-[#8E9BB0]">
          <span className="font-medium text-[#2A3342] dark:text-[#CBD5E1]">Impact scope: </span>
          {analysis.impactScope}
        </p>
      </header>

      {/* Single flat 4-column compression strip */}
      <div className="grid grid-cols-2 border-y border-[#E2E6EC] sm:grid-cols-4 sm:divide-x sm:divide-[#E2E6EC] dark:border-[#242C3A] dark:sm:divide-[#242C3A]">
        <div className="py-4 pr-4">
          <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Raw log input</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
            ~{stats.rawTokensEst.toLocaleString()} tok
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#606D80] tabular-nums dark:text-[#8E9BB0]">
            {stats.rawLines.toLocaleString()} lines · {stats.uniquePatternsTotal} unique
          </div>
        </div>

        <div className="py-4 sm:px-5">
          <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Condensed digest</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
            ~{stats.condensedTokensEst.toLocaleString()} tok
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#606D80] tabular-nums dark:text-[#8E9BB0]">
            {stats.patternsKept} patterns kept · {stats.noiseDropped} noise dropped
          </div>
        </div>

        <div className="border-t border-[#E2E6EC] py-4 pr-4 sm:border-t-0 sm:px-5 dark:border-[#242C3A]">
          <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Input reduction</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
            {stats.tokenReductionPct}% saved
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#606D80] tabular-nums dark:text-[#8E9BB0]">
            {modelUsage.promptTokenCount !== null
              ? `${effectivePromptTokens.toLocaleString()} API tok incl. schema`
              : `${stats.redactionsApplied} sensitive masked`}
          </div>
        </div>

        <div className="border-t border-[#E2E6EC] py-4 sm:border-t-0 sm:pl-5 dark:border-[#242C3A]">
          <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Stack traces</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
            {stats.uniqueStackTraces} unique
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#606D80] tabular-nums dark:text-[#8E9BB0]">
            {stats.stackTracesTotal > 0
              ? `Collapsed from ${stats.stackTracesTotal} occurrences`
              : 'None present in logs'}
          </div>
        </div>
      </div>

      {/* Optional sample verification reveal */}
      {matchedSample && groundTruthCheck && (
        <div className="rounded-lg border border-[#E2E6EC] bg-white px-5 py-3.5 dark:border-[#242C3A] dark:bg-[#121720]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#465164] dark:text-[#A4B0C2]">
              Sample scenario loaded: <span className="font-medium text-[#11161F] dark:text-[#EDF1F7]">{matchedSample.title}</span>
              {showGroundTruth && (
                <>
                  <span className="mx-2" aria-hidden="true">·</span>
                  <span
                    className={
                      groundTruthCheck.verdict === 'matched_top1'
                        ? 'font-semibold text-[#15803D] dark:text-[#4ADE80]'
                        : groundTruthCheck.verdict === 'matched_top3'
                          ? 'font-semibold text-[#B45309] dark:text-[#FBBF24]'
                          : 'font-semibold text-[#DC2626] dark:text-[#FCA5A5]'
                    }
                  >
                    {groundTruthCheck.verdict === 'matched_top1'
                      ? 'Matched planted root cause at rank 1'
                      : groundTruthCheck.verdict === 'matched_top3'
                        ? `Matched planted root cause at rank ${groundTruthCheck.matchedRank}`
                        : 'Did not meet keyword match threshold'}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowGroundTruth((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4FD8] hover:underline underline-offset-4 dark:text-[#6B95FA] whitespace-nowrap shrink-0"
            >
              {showGroundTruth ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Hide planted root cause
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Compare with planted root cause
                </>
              )}
            </button>
          </div>

          {showGroundTruth && (
            <div className="mt-3 space-y-1.5 border-t border-[#ECEFF4] pt-3 text-sm text-[#2A3342] dark:border-[#1E2533] dark:text-[#D1D9E6]">
              <p>{matchedSample.plantedRootCause}</p>
              <p className="text-xs text-[#525E70] dark:text-[#94A3B8]">
                Matched concepts ({groundTruthCheck.matchedConcepts.length}/{matchedSample.conceptGroups.length}):{' '}
                {groundTruthCheck.matchedConcepts.join(' · ') || 'None'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Main 2-column Result workspace matching wireframe 2 */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[1.06fr_0.94fr]">
        {/* Left: Collapsible severity-coded timeline */}
        <section aria-labelledby="timeline-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id="timeline-heading"
              className="text-lg font-semibold tracking-[-0.015em] text-[#11161F] dark:text-[#EDF1F7]"
            >
              Incident timeline
            </h2>
            <button
              type="button"
              onClick={handleToggleAllTimeline}
              className="text-xs font-medium text-[#465164] hover:text-[#11161F] dark:text-[#9AA7BC] dark:hover:text-white whitespace-nowrap shrink-0"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          </div>

          <div
            className="inline-flex flex-wrap items-center gap-1 rounded-md bg-[#EAECEF] p-1 dark:bg-[#171D28]"
            role="tablist"
            aria-label="Filter timeline by severity"
          >
            {FILTER_ITEMS.map((item) => {
              const active = severityFilter === item.value;
              const count =
                item.value === 'all'
                  ? analysis.timeline.length
                  : analysis.timeline.filter((ev) =>
                      item.value === 'info'
                        ? ev.severity === 'info' || ev.severity === 'debug'
                        : ev.severity === item.value,
                    ).length;
              return (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSeverityFilter(item.value)}
                  className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? 'bg-white text-[#11161F] shadow-2xs dark:bg-[#242D3D] dark:text-white'
                      : 'text-[#525E70] hover:text-[#11161F] dark:text-[#94A3B8] dark:hover:text-white'
                  }`}
                >
                  {item.label} {count}
                </button>
              );
            })}
          </div>

          {filteredTimeline.length === 0 ? (
            <div className="rounded-lg border border-[#E2E6EC] bg-white px-5 py-10 text-center text-sm text-[#525E70] dark:border-[#242C3A] dark:bg-[#121720] dark:text-[#94A3B8]">
              No timeline entries match the selected severity filter.
            </div>
          ) : (
            <ol className="relative space-y-3 pl-5 before:absolute before:top-4 before:bottom-4 before:left-[5px] before:w-px before:bg-[#D8DEE7] dark:before:bg-[#283244]">
              {filteredTimeline.map((ev) => {
                const isOpen = expandedTimeline.has(ev.id);
                const sev = SEVERITY_META[ev.severity as LogSeverity] ?? SEVERITY_META.info;
                const linkedStack = ev.stackTraceId ? stackMap.get(ev.stackTraceId) : undefined;
                const linkedPatterns = ev.patternIds
                  .map((id) => patternMap.get(id))
                  .filter((p): p is NonNullable<typeof p> => Boolean(p));

                return (
                  <li key={ev.id} className="relative">
                    <span
                      aria-hidden="true"
                      className={`absolute top-[22px] -left-[19px] h-[9px] w-[9px] rounded-xs ${sev.markerClass} ring-4 ring-[#F6F7F9] dark:ring-[#0B0E14]`}
                    />

                    <div className="rounded-lg border border-[#E2E6EC] bg-white transition-colors hover:border-[#CCD3DF] dark:border-[#242C3A] dark:bg-[#121720] dark:hover:border-[#323E54]">
                      <button
                        type="button"
                        onClick={() => toggleTimelineItem(ev.id)}
                        aria-expanded={isOpen}
                        className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                            <span className="font-mono font-medium text-[#11161F] dark:text-[#EDF1F7]">
                              {ev.timestamp}
                            </span>
                            <span className="text-[#9AA5B4]" aria-hidden="true">·</span>
                            <span className={`font-medium ${sev.textClass}`}>{sev.label}</span>
                            <span className="text-[#9AA5B4]" aria-hidden="true">·</span>
                            <span className="font-mono text-[#606D80] dark:text-[#8E9BB0]">
                              {ev.occurrenceCount.toLocaleString()}{' '}
                              {ev.occurrenceCount === 1 ? 'event' : 'events'}
                            </span>
                          </div>
                          <div className="text-[14.5px] font-medium leading-snug text-[#11161F] dark:text-[#EDF1F7]">
                            {ev.title}
                          </div>
                        </div>

                        <span className="mt-1 shrink-0 text-[#606D80] dark:text-[#8E9BB0]">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: -3 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.14 }}
                          className="space-y-3 border-t border-[#ECEFF4] px-4 py-3.5 text-sm dark:border-[#1E2533]"
                        >
                          <p className="leading-relaxed text-[#3E495B] dark:text-[#B8C2D4]">
                            {ev.summary}
                          </p>

                          {linkedPatterns.length > 0 && (
                            <div className="space-y-1.5">
                              {linkedPatterns.slice(0, 2).map((p) => (
                                <div
                                  key={p.id}
                                  className="flex items-start justify-between gap-3 rounded bg-[#F5F7FA] px-3 py-2 font-mono text-[11.5px] leading-relaxed text-[#253042] dark:bg-[#0D1118] dark:text-[#CBD5E1]"
                                >
                                  <span className="break-all">
                                    <span className="font-semibold text-[#1B4FD8] dark:text-[#6B95FA]">
                                      {p.id}
                                    </span>{' '}
                                    (x{p.count}) {p.template}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onJumpToPattern(p.id)}
                                    className="shrink-0 font-sans text-xs font-medium text-[#1B4FD8] hover:underline underline-offset-4 dark:text-[#6B95FA]"
                                  >
                                    Inspect
                                  </button>
                                </div>
                              ))}
                              {linkedPatterns.length > 2 && (
                                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-[#525E70] dark:text-[#94A3B8]">
                                  <span>Additional patterns:</span>
                                  {linkedPatterns.slice(2).map((p) => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => onJumpToPattern(p.id)}
                                      className="font-mono text-[#1B4FD8] hover:underline underline-offset-4 dark:text-[#6B95FA]"
                                    >
                                      {p.id}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {linkedStack && (
                            <div className="overflow-hidden rounded bg-[#0F141C] text-[#E2E8F0]">
                              <div className="flex items-center justify-between border-b border-[#202938] px-3 py-1.5 text-[11px] text-[#9AA7BC]">
                                <span className="font-mono">
                                  {linkedStack.id} · repeated {linkedStack.count}×
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onJumpToStack(linkedStack.id)}
                                  className="text-[#8AB0FF] hover:underline underline-offset-4"
                                >
                                  Full trace
                                </button>
                              </div>
                              <pre className="overflow-x-auto px-3 py-2 font-mono text-[11.5px] leading-relaxed">
                                {linkedStack.frames.slice(0, 5).join('\n')}
                              </pre>
                            </div>
                          )}
                        </motion.div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Right: Likely root causes + Suggested next steps */}
        <div className="space-y-8">
          <section aria-labelledby="causes-heading" className="space-y-4">
            <h2
              id="causes-heading"
              className="text-lg font-semibold tracking-[-0.015em] text-[#11161F] dark:text-[#EDF1F7]"
            >
              Likely root causes
            </h2>

            <div className="divide-y divide-[#E6EAF0] overflow-hidden rounded-lg border border-[#E2E6EC] bg-white dark:divide-[#1F2735] dark:border-[#242C3A] dark:bg-[#121720]">
              {analysis.rootCauses.map((rc) => {
                const conf = CONFIDENCE_META[rc.confidence] ?? CONFIDENCE_META.low;
                const isPrimary = rc.rank === 1;
                const showRuleOut = expandedRuleOut.has(rc.rank);

                return (
                  <article
                    key={rc.rank}
                    className={`space-y-2.5 p-5 ${
                      isPrimary ? 'bg-[#F8FAFE] dark:bg-[#141B29]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <h3 className="text-[15.5px] font-semibold leading-snug text-[#11161F] dark:text-[#EDF1F7]">
                        <span className="mr-2 font-mono text-sm text-[#525E70] tabular-nums dark:text-[#8E9BB0]">
                          {rc.rank}.
                        </span>
                        {rc.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className={`font-medium ${conf.textClass}`}>{conf.label}</span>
                      <span
                        className="h-1 w-14 overflow-hidden bg-[#E2E6EC] dark:bg-[#252E3F]"
                        aria-hidden="true"
                      >
                        <span className={`block h-full ${conf.meterWidth} ${conf.meterClass}`} />
                      </span>
                      {rc.patternIds.length > 0 && (
                        <>
                          <span className="text-[#9AA5B4]" aria-hidden="true">·</span>
                          <span className="flex flex-wrap items-center gap-1.5 font-mono">
                            {rc.patternIds.map((pid) => (
                              <button
                                key={pid}
                                type="button"
                                onClick={() => onJumpToPattern(pid)}
                                className="text-[#1B4FD8] hover:underline underline-offset-4 dark:text-[#6B95FA]"
                              >
                                {pid}
                              </button>
                            ))}
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-sm leading-relaxed text-[#354052] dark:text-[#C2CCDC]">
                      {rc.evidence}
                    </p>

                    <p className="text-xs leading-relaxed text-[#525E70] dark:text-[#94A3B8]">
                      {rc.confidenceRationale}
                    </p>

                    {rc.rulingOutNote && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => toggleRuleOut(rc.rank)}
                          aria-expanded={showRuleOut}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#465164] hover:text-[#11161F] dark:text-[#9AA7BC] dark:hover:text-white"
                        >
                          {showRuleOut ? (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          How to confirm or rule out
                        </button>
                        {showRuleOut && (
                          <p className="mt-1.5 text-xs leading-relaxed text-[#465164] dark:text-[#A8B4C7]">
                            {rc.rulingOutNote}
                          </p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          <section aria-labelledby="steps-heading" className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2
                id="steps-heading"
                className="text-lg font-semibold tracking-[-0.015em] text-[#11161F] dark:text-[#EDF1F7]"
              >
                Suggested next steps
              </h2>
              <span className="font-mono text-xs text-[#606D80] tabular-nums dark:text-[#8E9BB0]">
                {completedSteps.length}/{analysis.nextSteps.length} checked
              </span>
            </div>

            <ol className="divide-y divide-[#E6EAF0] overflow-hidden rounded-lg border border-[#E2E6EC] bg-white dark:divide-[#1F2735] dark:border-[#242C3A] dark:bg-[#121720]">
              {analysis.nextSteps.map((step) => {
                const done = completedSet.has(step.step);
                const priority = PRIORITY_META[step.priority] ?? PRIORITY_META.short_term;
                const isCopied = copiedStep === step.step;

                return (
                  <li key={step.step} className="p-4">
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => onToggleStep(step.step)}
                        aria-pressed={done}
                        aria-label={`Mark step ${step.step} ${done ? 'incomplete' : 'complete'}`}
                        className="mt-0.5 shrink-0 text-[#525E70] transition-colors hover:text-[#1B4FD8] dark:text-[#8E9BB0] dark:hover:text-[#6B95FA]"
                      >
                        {done ? (
                          <SquareCheckBig className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80]" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span className={`font-medium ${priority.textClass}`}>
                            {priority.label}
                          </span>
                          <span className="text-[#9AA5B4]" aria-hidden="true">·</span>
                          <span className="font-mono text-[#606D80] tabular-nums dark:text-[#8E9BB0]">
                            Step {step.step}
                          </span>
                        </div>

                        <p
                          className={`text-sm font-medium leading-snug ${
                            done
                              ? 'text-[#6D798C] line-through dark:text-[#707D92]'
                              : 'text-[#11161F] dark:text-[#EDF1F7]'
                          }`}
                        >
                          {step.action}
                        </p>

                        <p className="text-xs leading-relaxed text-[#525E70] dark:text-[#94A3B8]">
                          {step.rationale}
                        </p>

                        {step.commandOrQuery && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded bg-[#0F141C] px-3 py-2 text-[#E2E8F0]">
                            <code className="overflow-x-auto font-mono text-[11.5px] whitespace-pre">
                              {step.commandOrQuery}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopyCommand(step.step, step.commandOrQuery!)}
                              aria-label="Copy command"
                              className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#9AA7BC] transition-colors hover:text-white"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                  Copy
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </div>
    </motion.div>
  );
}
