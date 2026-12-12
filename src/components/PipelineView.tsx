import { Fragment, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Search } from 'lucide-react';
import type { LogSeverity, PreprocessedSummary } from '../../shared/types.ts';
import { SEVERITY_META, formatBytes, formatShortClock } from '../lib/format.ts';
import { ErrorBurstChart } from './ErrorBurstChart.tsx';

interface PipelineViewProps {
  summary: PreprocessedSummary;
  focusedPatternId: string | null;
  focusedStackId: string | null;
  initialTab?: PipelineTab;
  onGoToAnalyzer: () => void;
}

export type PipelineTab = 'patterns' | 'stacks' | 'prompt';

export function PipelineView({
  summary,
  focusedPatternId,
  focusedStackId,
  initialTab = 'patterns',
  onGoToAnalyzer,
}: PipelineViewProps) {
  const [tab, setTab] = useState<PipelineTab>(initialTab);
  const [search, setSearch] = useState('');
  const [sevFilter, setSevFilter] = useState<'all' | LogSeverity>('all');
  const [expandedPattern, setExpandedPattern] = useState<string | null>(focusedPatternId);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (focusedPatternId) {
      setTab('patterns');
      setExpandedPattern(focusedPatternId);
      setSearch('');
      setSevFilter('all');
    }
  }, [focusedPatternId]);

  useEffect(() => {
    if (focusedStackId) {
      setTab('stacks');
    }
  }, [focusedStackId]);

  const stats = summary.stats;
  const hasLogs = stats.nonEmptyLines > 0;

  const filteredPatterns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.patterns.filter((p) => {
      if (sevFilter !== 'all' && p.severity !== sevFilter) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.template.toLowerCase().includes(q) ||
        p.sampleLine.toLowerCase().includes(q)
      );
    });
  }, [summary.patterns, search, sevFilter]);

  async function copyBlock(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === key ? null : curr));
      }, 1500);
    } catch {
      // Clipboard blocked
    }
  }

  if (!hasLogs) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center py-24 text-center">
        <h1 className="text-xl font-semibold text-[#11161F] dark:text-[#EDF1F7]">
          Nothing compressed yet
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#525E70] dark:text-[#94A3B8]">
          Add logs in the Analyzer first to inspect deduplicated patterns, extracted stack traces, and the exact condensed prompt.
        </p>
        <button
          type="button"
          onClick={onGoToAnalyzer}
          className="mt-6 h-10 rounded-md bg-[#1B4FD8] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1641B3]"
        >
          Open analyzer
        </button>
      </div>
    );
  }

  const remainingPct = Math.max(2, Number((100 - stats.tokenReductionPct).toFixed(1)));

  return (
    <div className="mx-auto max-w-[1220px] space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-[28px] font-semibold tracking-[-0.025em] text-[#11161F] dark:text-[#EDF1F7]">
          Compression pipeline
        </h1>
        <p className="text-sm text-[#525E70] dark:text-[#94A3B8]">
          Deterministic pre-processing applied to <span className="font-mono text-[#11161F] dark:text-[#EDF1F7]">{summary.service}</span> before calling the language model.
        </p>
      </div>

      {/* Token footprint visual bar */}
      <section className="space-y-4 rounded-lg border border-[#E2E6EC] bg-white p-5 dark:border-[#242C3A] dark:bg-[#121720]">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <div className="text-xs text-[#525E70] dark:text-[#94A3B8]">Estimated prompt token reduction</div>
            <div className="mt-0.5 font-mono text-2xl font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
              {stats.tokenReductionPct}% smaller payload
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-[#525E70] tabular-nums dark:text-[#94A3B8]">
            <span>Format: {stats.detectedFormat}</span>
            <span aria-hidden="true">·</span>
            <span>{stats.windowExcluded} outside window</span>
            <span aria-hidden="true">·</span>
            <span>{stats.noiseDropped} routine noise dropped</span>
            <span aria-hidden="true">·</span>
            <span>{stats.redactionsApplied} fields masked</span>
          </div>
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="space-y-1">
            <div className="flex justify-between font-mono tabular-nums">
              <span className="text-[#465164] dark:text-[#A4B0C2]">Raw input</span>
              <span className="text-[#11161F] dark:text-[#EDF1F7]">
                ~{stats.rawTokensEst.toLocaleString()} tokens ({stats.rawLines.toLocaleString()} lines · {formatBytes(stats.rawChars)})
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-xs bg-[#D8DEE7] dark:bg-[#2B3547]" />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between font-mono tabular-nums">
              <span className="text-[#465164] dark:text-[#A4B0C2]">Condensed digest</span>
              <span className="text-[#11161F] dark:text-[#EDF1F7]">
                ~{stats.condensedTokensEst.toLocaleString()} tokens ({stats.patternsKept} of {stats.uniquePatternsTotal} patterns · {formatBytes(stats.condensedChars)})
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-xs bg-[#EFF2F6] dark:bg-[#19202D]">
              <div
                className="h-full rounded-xs bg-[#1B4FD8] dark:bg-[#4F7DF3]"
                style={{ width: `${remainingPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-[#E2E6EC] bg-white p-5 dark:border-[#242C3A] dark:bg-[#121720]">
        <h2 className="mb-3 text-sm font-semibold text-[#11161F] dark:text-[#EDF1F7]">
          Severity distribution over time
        </h2>
        <ErrorBurstChart buckets={summary.timelineBuckets} />
      </section>

      {/* Sub-view segmented bar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            className="inline-flex items-center gap-1 rounded-md bg-[#EAECEF] p-1 dark:bg-[#171D28]"
            role="tablist"
            aria-label="Pipeline output sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'patterns'}
              onClick={() => setTab('patterns')}
              className={`rounded-sm px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                tab === 'patterns'
                  ? 'bg-white text-[#11161F] shadow-2xs dark:bg-[#242D3D] dark:text-white'
                  : 'text-[#525E70] hover:text-[#11161F] dark:text-[#94A3B8] dark:hover:text-white'
              }`}
            >
              Clustered patterns ({summary.patterns.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'stacks'}
              onClick={() => setTab('stacks')}
              className={`rounded-sm px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                tab === 'stacks'
                  ? 'bg-white text-[#11161F] shadow-2xs dark:bg-[#242D3D] dark:text-white'
                  : 'text-[#525E70] hover:text-[#11161F] dark:text-[#94A3B8] dark:hover:text-white'
              }`}
            >
              Stack traces ({summary.stackTraces.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'prompt'}
              onClick={() => setTab('prompt')}
              className={`rounded-sm px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'prompt'
                  ? 'bg-white text-[#11161F] shadow-2xs dark:bg-[#242D3D] dark:text-white'
                  : 'text-[#525E70] hover:text-[#11161F] dark:text-[#94A3B8] dark:hover:text-white'
              }`}
            >
              Condensed prompt
            </button>
          </div>

          {tab === 'patterns' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#6B778C]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter patterns…"
                  aria-label="Filter clustered patterns"
                  className="h-9 w-52 rounded-md border border-[#D4DAE3] bg-white pr-3 pl-8 text-xs text-[#11161F] placeholder:text-[#8A96A8] focus:border-[#1B4FD8] focus:outline-none dark:border-[#2B3445] dark:bg-[#121720] dark:text-[#EDF1F7]"
                />
              </div>
              <select
                value={sevFilter}
                onChange={(e) => setSevFilter(e.target.value as 'all' | LogSeverity)}
                aria-label="Filter patterns by level"
                className="h-9 rounded-md border border-[#D4DAE3] bg-white px-2.5 text-xs text-[#11161F] focus:border-[#1B4FD8] focus:outline-none dark:border-[#2B3445] dark:bg-[#121720] dark:text-[#EDF1F7]"
              >
                <option value="all">All levels</option>
                <option value="critical">Critical</option>
                <option value="error">Error</option>
                <option value="warn">Warning</option>
                <option value="info">Info</option>
                <option value="debug">Debug</option>
              </select>
            </div>
          )}
        </div>

        {tab === 'patterns' && (
          <div className="overflow-hidden rounded-lg border border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#121720]">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E6EC] text-xs font-medium text-[#525E70] dark:border-[#242C3A] dark:text-[#94A3B8]">
                    <th className="w-10 px-3 py-3" />
                    <th className="w-16 px-2 py-3">ID</th>
                    <th className="w-24 px-3 py-3">Level</th>
                    <th className="px-3 py-3">Normalized signature</th>
                    <th className="w-24 px-3 py-3 text-right">Count</th>
                    <th className="w-28 px-3 py-3 text-right">First seen</th>
                    <th className="w-28 px-4 py-3 text-right">Last seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF4] dark:divide-[#1E2533]">
                  {filteredPatterns.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-sm text-[#525E70] dark:text-[#94A3B8]"
                      >
                        No patterns match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredPatterns.map((p) => {
                      const meta = SEVERITY_META[p.severity];
                      const isOpen = expandedPattern === p.id;
                      return (
                        <Fragment key={p.id}>
                          <tr
                            onClick={() => setExpandedPattern(isOpen ? null : p.id)}
                            className={`cursor-pointer transition-colors ${
                              isOpen
                                ? 'bg-[#F5F8FE] dark:bg-[#161E2E]'
                                : 'hover:bg-[#F8F9FB] dark:hover:bg-[#171D28]'
                            }`}
                          >
                            <td className="px-3 py-2.5 text-[#606D80] dark:text-[#8E9BB0]">
                              {isOpen ? (
                                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                              )}
                            </td>
                            <td className="px-2 py-2.5 font-mono text-xs font-medium text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
                              {p.id}
                            </td>
                            <td className={`px-3 py-2.5 text-xs font-medium ${meta.textClass}`}>
                              {meta.label}
                            </td>
                            <td className="max-w-[500px] px-3 py-2.5 font-mono text-xs text-[#1B2230] dark:text-[#DCE3EE]">
                              <div className="truncate">{p.template}</div>
                              {(p.isChangeEvent || p.hasStackTrace) && (
                                <div className="mt-0.5 font-sans text-[11px] text-[#525E70] dark:text-[#8E9BB0]">
                                  {[
                                    p.isChangeEvent ? 'Change or threshold signal' : null,
                                    p.hasStackTrace ? 'Includes stack trace' : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs font-medium text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
                              {p.count.toLocaleString()}
                              <span className="ml-1 text-[#6D798C] font-normal">
                                ({p.sharePct}%)
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs text-[#525E70] tabular-nums dark:text-[#94A3B8]">
                              {formatShortClock(p.firstSeen)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs text-[#525E70] tabular-nums dark:text-[#94A3B8]">
                              {formatShortClock(p.lastSeen)}
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-[#FAFBFD] dark:bg-[#0E131B]">
                              <td colSpan={7} className="px-11 py-4">
                                <div className="space-y-3 text-xs">
                                  <div className="space-y-1">
                                    <div className="font-medium text-[#465164] dark:text-[#9AA7BC]">
                                      Full normalized template
                                    </div>
                                    <pre className="overflow-x-auto rounded bg-[#EFF2F6] p-3 font-mono text-[11.5px] whitespace-pre-wrap break-all text-[#11161F] dark:bg-[#151C28] dark:text-[#E2E8F0]">
                                      {p.template}
                                    </pre>
                                  </div>
                                  <div className="space-y-1">
                                    <div className="font-medium text-[#465164] dark:text-[#9AA7BC]">
                                      Representative raw line (line {p.firstLineNumber}, rank score {p.relevanceScore})
                                    </div>
                                    <pre className="overflow-x-auto rounded bg-[#0F141C] p-3 font-mono text-[11.5px] whitespace-pre-wrap break-all text-[#DCE3EE]">
                                      {p.sampleLine}
                                    </pre>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'stacks' && (
          <div className="space-y-4">
            {summary.stackTraces.length === 0 ? (
              <div className="rounded-lg border border-[#E2E6EC] bg-white px-5 py-12 text-center text-sm text-[#525E70] dark:border-[#242C3A] dark:bg-[#121720] dark:text-[#94A3B8]">
                No multi-line stack traces were detected in these logs.
              </div>
            ) : (
              summary.stackTraces.map((st) => {
                const isFocused = focusedStackId === st.id;
                return (
                  <div
                    key={st.id}
                    className={`overflow-hidden rounded-lg border ${
                      isFocused
                        ? 'border-[#1B4FD8] dark:border-[#4F7DF3]'
                        : 'border-[#E2E6EC] dark:border-[#242C3A]'
                    } bg-white dark:bg-[#121720]`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6EC] px-4 py-3 text-xs dark:border-[#242C3A]">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-mono font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                          {st.id} · {st.exceptionHeader}
                        </div>
                        <div className="font-mono text-[#525E70] tabular-nums dark:text-[#94A3B8]">
                          Repeated {st.count}× · {formatShortClock(st.firstSeen)} to{' '}
                          {formatShortClock(st.lastSeen)}
                          {st.linkedPatternIds.length > 0 && ` · Patterns ${st.linkedPatternIds.join(', ')}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyBlock(st.id, st.frames.join('\n'))}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#465164] hover:text-[#11161F] dark:text-[#9AA7BC] dark:hover:text-white"
                      >
                        {copiedId === st.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Copy trace
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="overflow-x-auto bg-[#0F141C] p-4 font-mono text-xs leading-relaxed text-[#E2E8F0]">
                      {st.frames.join('\n')}
                    </pre>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'prompt' && (
          <div className="overflow-hidden rounded-lg border border-[#D7DCE4] bg-[#0F141C] dark:border-[#242C3A]">
            <div className="flex items-center justify-between border-b border-[#202938] px-4 py-2.5 text-xs text-[#9AA7BC]">
              <span className="font-mono tabular-nums">
                Serialized digest · ~{stats.condensedTokensEst.toLocaleString()} tokens ·{' '}
                {formatBytes(stats.condensedChars)}
              </span>
              <button
                type="button"
                onClick={() => void copyBlock('digest', summary.condensedText)}
                className="inline-flex items-center gap-1.5 text-xs text-[#CBD5E1] hover:text-white"
              >
                {copiedId === 'digest' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy digest
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-[540px] overflow-auto p-4 font-mono text-[12px] leading-[1.65] text-[#E4EBF5]">
              {summary.condensedText}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
