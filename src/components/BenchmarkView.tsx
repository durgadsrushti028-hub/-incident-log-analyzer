import { Fragment, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, Download, Loader2, Play, Square } from 'lucide-react';
import type { BenchmarkItemResult, SampleIncidentFull } from '../../shared/types.ts';
import { buildBenchmarkMarkdown, downloadTextFile, formatDuration } from '../lib/format.ts';

interface BenchmarkViewProps {
  samples: SampleIncidentFull[];
  results: Record<string, BenchmarkItemResult>;
  runningId: string | null;
  isBatchRunning: boolean;
  batchError: string | null;
  onRunSingle: (sampleId: string) => void;
  onRunAll: () => void;
  onStopBatch: () => void;
  onLoadSample: (sample: SampleIncidentFull) => void;
  onOpenSampleResult: (sampleId: string) => void;
  hasCachedAnalysis: (sampleId: string) => boolean;
}

export function BenchmarkView({
  samples,
  results,
  runningId,
  isBatchRunning,
  batchError,
  onRunSingle,
  onRunAll,
  onStopBatch,
  onLoadSample,
  onOpenSampleResult,
  hasCachedAnalysis,
}: BenchmarkViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const orderedResults = samples
    .map((s) => results[s.id])
    .filter((r): r is BenchmarkItemResult => Boolean(r));

  const deterministicAvgReduction =
    samples.length > 0
      ? (samples.reduce((sum, s) => sum + s.tokenReductionPct, 0) / samples.length).toFixed(1)
      : '0.0';

  const evaluatedCount = orderedResults.length;
  const top1Matches = orderedResults.filter((r) => r.verdict === 'matched_top1').length;
  const top3Matches = orderedResults.filter(
    (r) => r.verdict === 'matched_top1' || r.verdict === 'matched_top3',
  ).length;
  const measuredAvgReduction =
    evaluatedCount > 0
      ? (orderedResults.reduce((sum, r) => sum + r.tokenReductionPct, 0) / evaluatedCount).toFixed(1)
      : deterministicAvgReduction;

  function handleExport() {
    if (orderedResults.length === 0) return;
    downloadTextFile('tracefold-benchmark-report.md', buildBenchmarkMarkdown(orderedResults));
  }

  return (
    <div className="mx-auto max-w-[1220px] space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] text-[#11161F] dark:text-[#EDF1F7]">
            Planted root-cause benchmarks
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#525E70] dark:text-[#94A3B8]">
            Verify token compression and diagnostic accuracy across five realistic outage datasets spanning PostgreSQL, Nginx, Python Celery, structured JSON Redis logs, and mTLS rotation.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            disabled={evaluatedCount === 0}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-[#D4DAE3] bg-white px-4 text-sm font-medium text-[#11161F] transition-colors hover:bg-[#F3F5F8] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#2B3445] dark:bg-[#121720] dark:text-[#EDF1F7] dark:hover:bg-[#1A2130] whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4 text-[#525E70] dark:text-[#94A3B8]" aria-hidden="true" />
            Export Markdown
          </button>

          {isBatchRunning ? (
            <button
              type="button"
              onClick={onStopBatch}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-[#11161F] px-4 text-sm font-medium text-white transition-colors hover:bg-[#242D3D] dark:bg-[#EDF1F7] dark:text-[#0B0E14] whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              Stop suite
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunAll}
              disabled={runningId !== null}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-[#1B4FD8] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1641B3] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Run all {samples.length} tests
            </button>
          )}
        </div>
      </div>

      {/* Measured outcome statement directly reflecting evaluation metrics */}
      <section className="rounded-lg border border-[#E2E6EC] bg-white p-6 dark:border-[#242C3A] dark:bg-[#121720]">
        <p className="max-w-3xl text-base leading-relaxed text-[#1B2230] dark:text-[#E2E8F0]">
          {evaluatedCount > 0 ? (
            <>
              Log-compression pipeline cut input tokens by an average of{' '}
              <span className="font-mono font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
                {measuredAvgReduction}%
              </span>{' '}
              while correctly identifying the planted root cause at rank 1 in{' '}
              <span className="font-mono font-semibold text-[#11161F] tabular-nums dark:text-white">
                {top1Matches} of {evaluatedCount}
              </span>{' '}
              evaluated test incidents
              {top3Matches > top1Matches ? ` (${top3Matches} of ${evaluatedCount} within top 3).` : '.'}
            </>
          ) : (
            <>
              Pre-processing pipeline deterministically reduces input tokens by an average of{' '}
              <span className="font-mono font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
                {deterministicAvgReduction}%
              </span>{' '}
              across {samples.length} prepared test incidents. Run the benchmark suite to measure live root-cause identification accuracy.
            </>
          )}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-6 border-t border-[#ECEFF4] pt-4 sm:grid-cols-4 dark:border-[#1E2533]">
          <div>
            <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Test incidents</div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
              {evaluatedCount} / {samples.length} run
            </div>
          </div>
          <div>
            <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Avg token reduction</div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
              {measuredAvgReduction}%
            </div>
          </div>
          <div>
            <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Rank 1 accuracy</div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
              {evaluatedCount > 0 ? `${top1Matches} / ${evaluatedCount}` : 'Not run'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Top 3 accuracy</div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
              {evaluatedCount > 0 ? `${top3Matches} / ${evaluatedCount}` : 'Not run'}
            </div>
          </div>
        </div>
      </section>

      {batchError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#2A1215] dark:text-[#FCA5A5]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{batchError}</span>
        </div>
      )}

      {/* Incidents evaluation table */}
      <div className="overflow-hidden rounded-lg border border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#121720]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-[#525E70] dark:border-[#242C3A] dark:text-[#94A3B8]">
                <th className="w-10 px-3 py-3" />
                <th className="px-3 py-3">Incident</th>
                <th className="w-28 px-3 py-3 text-right">Raw lines</th>
                <th className="w-44 px-3 py-3 text-right">Est. tokens</th>
                <th className="w-24 px-3 py-3 text-right">Saved</th>
                <th className="w-36 px-3 py-3">Verdict</th>
                <th className="w-40 px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF4] dark:divide-[#1E2533]">
              {samples.map((sample) => {
                const res = results[sample.id];
                const isRunning = runningId === sample.id;
                const isOpen = expandedId === sample.id;
                const canInspect = hasCachedAnalysis(sample.id);

                return (
                  <Fragment key={sample.id}>
                    <tr className="transition-colors hover:bg-[#F8F9FB] dark:hover:bg-[#171D28]">
                      <td className="px-3 py-3.5">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : sample.id)}
                          aria-expanded={isOpen}
                          aria-label={`Toggle details for ${sample.title}`}
                          className="text-[#606D80] hover:text-[#11161F] dark:text-[#8E9BB0] dark:hover:text-white"
                        >
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-3.5">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : sample.id)}
                          className="text-left"
                        >
                          <div className="font-medium text-[#11161F] dark:text-[#EDF1F7]">
                            {sample.title}
                          </div>
                          <div className="mt-0.5 text-xs text-[#525E70] dark:text-[#8E9BB0]">
                            <span className="font-mono">{sample.service}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{sample.stack}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{sample.patternsKept} patterns</span>
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs text-[#3E495B] tabular-nums dark:text-[#B8C2D4]">
                        {sample.rawLineCount.toLocaleString()}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs text-[#3E495B] tabular-nums dark:text-[#B8C2D4]">
                        {sample.rawTokensEst.toLocaleString()} → {sample.condensedTokensEst.toLocaleString()}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
                        {sample.tokenReductionPct}%
                      </td>
                      <td className="px-3 py-3.5 text-xs">
                        {isRunning ? (
                          <span className="inline-flex items-center gap-1.5 text-[#1B4FD8] dark:text-[#6B95FA]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Evaluating…
                          </span>
                        ) : !res ? (
                          <span className="text-[#6D798C] dark:text-[#7E8BA0]">Not run</span>
                        ) : res.verdict === 'matched_top1' ? (
                          <span className="font-medium text-[#15803D] dark:text-[#4ADE80]">
                            Matched #1 · {formatDuration(res.durationMs)}
                          </span>
                        ) : res.verdict === 'matched_top3' ? (
                          <span className="font-medium text-[#B45309] dark:text-[#FBBF24]">
                            Matched #{res.matchedRank} · {formatDuration(res.durationMs)}
                          </span>
                        ) : (
                          <span className="font-medium text-[#DC2626] dark:text-[#FCA5A5]">
                            Missed · {formatDuration(res.durationMs)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-3 text-xs font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onLoadSample(sample)}
                            className="text-[#465164] hover:text-[#11161F] dark:text-[#9AA7BC] dark:hover:text-white"
                          >
                            Load
                          </button>
                          {canInspect && (
                            <button
                              type="button"
                              onClick={() => onOpenSampleResult(sample.id)}
                              className="text-[#1B4FD8] hover:underline underline-offset-4 dark:text-[#6B95FA]"
                            >
                              Report
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRunSingle(sample.id)}
                            disabled={runningId !== null}
                            className="text-[#1B4FD8] hover:underline underline-offset-4 disabled:opacity-40 dark:text-[#6B95FA]"
                          >
                            {res ? 'Re-run' : 'Run'}
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isOpen && (
                      <tr className="bg-[#FAFBFD] dark:bg-[#0E131B]">
                        <td colSpan={7} className="px-11 py-4">
                          <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
                            <div className="space-y-1">
                              <div className="font-medium text-[#465164] dark:text-[#9AA7BC]">
                                Planted ground-truth root cause
                              </div>
                              <p className="leading-relaxed text-[#1B2230] dark:text-[#DCE3EE]">
                                {sample.plantedRootCause}
                              </p>
                            </div>
                            <div className="space-y-1">
                              <div className="font-medium text-[#465164] dark:text-[#9AA7BC]">
                                {res
                                  ? `Model rank #1 prediction (confidence: ${res.predictedConfidence})`
                                  : 'Scoring concepts checked'}
                              </div>
                              {res ? (
                                <>
                                  <p className="leading-relaxed text-[#1B2230] dark:text-[#DCE3EE]">
                                    {res.predictedTopCause}
                                  </p>
                                  <p className="pt-1 text-[#525E70] dark:text-[#8E9BB0]">
                                    Matched: {res.matchedConcepts.join(' · ') || 'None'}
                                    {res.promptTokensActual !== null && (
                                      <span className="ml-2 font-mono tabular-nums">
                                        ({res.promptTokensActual.toLocaleString()} billed prompt tok)
                                      </span>
                                    )}
                                  </p>
                                </>
                              ) : (
                                <p className="leading-relaxed text-[#525E70] dark:text-[#94A3B8]">
                                  Requires matching at least {sample.minGroupsForMatch} of{' '}
                                  {sample.conceptGroups.length} concepts:{' '}
                                  {sample.conceptGroups.map((g) => g.label).join(' · ')}.
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
