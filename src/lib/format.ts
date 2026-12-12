import type {
  AnalyzeResponse,
  BenchmarkItemResult,
  ConfidenceLevel,
  IncidentOverallSeverity,
  LogSeverity,
  StepPriority,
} from '../../shared/types.ts';

export const SEVERITY_META: Record<
  LogSeverity,
  { label: string; textClass: string; markerClass: string; barHex: string }
> = {
  critical: {
    label: 'Critical',
    textClass: 'text-[#B91C1C] dark:text-[#F87171]',
    markerClass: 'bg-[#991B1B] dark:bg-[#EF4444]',
    barHex: '#991B1B',
  },
  error: {
    label: 'Error',
    textClass: 'text-[#DC2626] dark:text-[#FCA5A5]',
    markerClass: 'bg-[#DC2626] dark:bg-[#F87171]',
    barHex: '#DC2626',
  },
  warn: {
    label: 'Warning',
    textClass: 'text-[#B45309] dark:text-[#FBBF24]',
    markerClass: 'bg-[#D97706] dark:bg-[#F59E0B]',
    barHex: '#D97706',
  },
  info: {
    label: 'Info',
    textClass: 'text-[#1D4ED8] dark:text-[#60A5FA]',
    markerClass: 'bg-[#2563EB] dark:bg-[#60A5FA]',
    barHex: '#64748B',
  },
  debug: {
    label: 'Debug',
    textClass: 'text-[#525E70] dark:text-[#94A3B8]',
    markerClass: 'bg-[#64748B] dark:bg-[#94A3B8]',
    barHex: '#94A3B8',
  },
};

export const OVERALL_SEVERITY_META: Record<
  IncidentOverallSeverity,
  { label: string; textClass: string; barClass: string }
> = {
  critical: {
    label: 'Severity: Critical',
    textClass: 'text-[#B91C1C] dark:text-[#F87171]',
    barClass: 'bg-[#DC2626]',
  },
  high: {
    label: 'Severity: High',
    textClass: 'text-[#C2410C] dark:text-[#FB923C]',
    barClass: 'bg-[#EA580C]',
  },
  medium: {
    label: 'Severity: Medium',
    textClass: 'text-[#B45309] dark:text-[#FBBF24]',
    barClass: 'bg-[#D97706]',
  },
  low: {
    label: 'Severity: Low',
    textClass: 'text-[#1D4ED8] dark:text-[#60A5FA]',
    barClass: 'bg-[#2563EB]',
  },
};

export const CONFIDENCE_META: Record<
  ConfidenceLevel,
  { label: string; textClass: string; meterWidth: string; meterClass: string }
> = {
  high: {
    label: 'Confidence: High',
    textClass: 'text-[#15803D] dark:text-[#4ADE80]',
    meterWidth: 'w-full',
    meterClass: 'bg-[#16A34A] dark:bg-[#4ADE80]',
  },
  medium: {
    label: 'Confidence: Medium',
    textClass: 'text-[#B45309] dark:text-[#FBBF24]',
    meterWidth: 'w-2/3',
    meterClass: 'bg-[#D97706] dark:bg-[#FBBF24]',
  },
  low: {
    label: 'Confidence: Low',
    textClass: 'text-[#525E70] dark:text-[#94A3B8]',
    meterWidth: 'w-1/3',
    meterClass: 'bg-[#64748B] dark:bg-[#94A3B8]',
  },
};

export const PRIORITY_META: Record<StepPriority, { label: string; textClass: string }> = {
  immediate: {
    label: 'Immediate',
    textClass: 'text-[#B91C1C] dark:text-[#F87171]',
  },
  short_term: {
    label: 'Short term',
    textClass: 'text-[#B45309] dark:text-[#FBBF24]',
  },
  follow_up: {
    label: 'Follow-up',
    textClass: 'text-[#525E70] dark:text-[#94A3B8]',
  },
};

export function formatBytes(chars: number): string {
  if (chars < 1024) return `${chars} B`;
  const kb = chars / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function formatShortClock(fullTs: string | null): string {
  if (!fullTs) return '—';
  const parts = fullTs.split(' ');
  return parts[1] ?? fullTs;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function buildIncidentMarkdown(res: AnalyzeResponse): string {
  const { preprocessed, analysis, modelUsage, durationMs, analyzedAt } = res;
  const s = preprocessed.stats;
  const lines: string[] = [
    `# Incident Report: ${analysis.headline}`,
    '',
    `- **Service:** \`${preprocessed.service}\``,
    `- **Overall severity:** ${analysis.overallSeverity}`,
    `- **Analyzed at:** ${analyzedAt} (${formatDuration(durationMs)})`,
    `- **Log span (UTC):** ${s.spanStart ?? 'unknown'} to ${s.spanEnd ?? 'unknown'}`,
    `- **Compression:** ${s.rawLines.toLocaleString()} lines (~${s.rawTokensEst.toLocaleString()} est. tokens) -> ${s.patternsKept} unique patterns (~${s.condensedTokensEst.toLocaleString()} est. tokens, **${s.tokenReductionPct}% reduction**)`,
  ];

  if (modelUsage.promptTokenCount !== null) {
    lines.push(
      `- **Model usage:** ${modelUsage.promptTokenCount.toLocaleString()} prompt tokens, ${(modelUsage.candidatesTokenCount ?? 0).toLocaleString()} output tokens`,
    );
  }

  lines.push(
    '',
    '## Executive Summary',
    '',
    analysis.executiveSummary,
    '',
    `**Impact scope:** ${analysis.impactScope}`,
    '',
    '## Incident Timeline',
    '',
  );

  for (const ev of analysis.timeline) {
    const refs = ev.patternIds.length > 0 ? ` (${ev.patternIds.join(', ')})` : '';
    lines.push(`- **${ev.timestamp}** [${ev.severity.toUpperCase()}] ${ev.title} — x${ev.occurrenceCount}${refs}`);
    lines.push(`  - ${ev.summary}`);
  }

  lines.push('', '## Likely Root Causes', '');
  for (const rc of analysis.rootCauses) {
    lines.push(`### ${rc.rank}. ${rc.title} (Confidence: ${rc.confidence})`);
    lines.push('');
    lines.push(`- **Rationale:** ${rc.confidenceRationale}`);
    lines.push(`- **Evidence:** ${rc.evidence}`);
    if (rc.patternIds.length > 0) {
      lines.push(`- **Patterns:** ${rc.patternIds.join(', ')}`);
    }
    lines.push(`- **How to rule out:** ${rc.rulingOutNote}`);
    lines.push('');
  }

  lines.push('## Suggested Next Steps', '');
  for (const step of analysis.nextSteps) {
    lines.push(`${step.step}. **[${step.priority}]** ${step.action} — ${step.rationale}`);
    if (step.commandOrQuery) {
      lines.push(`   \`\`\`\n   ${step.commandOrQuery}\n   \`\`\``);
    }
  }

  lines.push('', '## Condensed Log Digest Sent to Model', '', '```text', preprocessed.condensedText, '```', '');
  return lines.join('\n');
}

export function buildBenchmarkMarkdown(results: BenchmarkItemResult[]): string {
  const count = results.length;
  const top1 = results.filter((r) => r.verdict === 'matched_top1').length;
  const top3 = results.filter((r) => r.verdict === 'matched_top1' || r.verdict === 'matched_top3').length;
  const avgReduction =
    count > 0 ? (results.reduce((acc, r) => acc + r.tokenReductionPct, 0) / count).toFixed(1) : '0.0';
  const totalRaw = results.reduce((acc, r) => acc + r.rawTokensEst, 0);
  const totalCondensed = results.reduce((acc, r) => acc + r.condensedTokensEst, 0);

  const lines: string[] = [
    '# Tracefold — Incident Log Analyzer Benchmark Report',
    '',
    `> Designed a log-compression pipeline plus LLM analysis that cut input tokens by **${avgReduction}%** while correctly identifying the root cause in **${top1} of ${count}** test incidents (${top3} of ${count} within top 3 hypotheses).`,
    '',
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Aggregate raw tokens (est.):** ${totalRaw.toLocaleString()}`,
    `- **Aggregate condensed tokens (est.):** ${totalCondensed.toLocaleString()}`,
    '',
    '## Per-Incident Results',
    '',
    '| Incident | Service | Raw lines | Est. tokens | Reduction | Rank #1 prediction | Verdict | Latency |',
    '| --- | --- | ---: | ---: | ---: | --- | --- | ---: |',
  ];

  for (const r of results) {
    const verdictLabel =
      r.verdict === 'matched_top1'
        ? 'Matched #1'
        : r.verdict === 'matched_top3'
          ? `Matched #${r.matchedRank}`
          : 'Missed';
    lines.push(
      `| ${r.title} | \`${r.service}\` | ${r.rawLines} | ${r.rawTokensEst} -> ${r.condensedTokensEst} | ${r.tokenReductionPct}% | ${r.predictedTopCause.replace(/\|/g, '/')} (${r.predictedConfidence}) | ${verdictLabel} | ${formatDuration(r.durationMs)} |`,
    );
  }

  lines.push('', '## Planted vs. Diagnosed Details', '');
  for (const r of results) {
    lines.push(`### ${r.title} (\`${r.service}\`)`);
    lines.push(`- **Planted root cause:** ${r.plantedRootCause}`);
    lines.push(`- **Predicted rank #1:** ${r.predictedTopCause} (confidence: ${r.predictedConfidence})`);
    lines.push(`- **Matched concepts:** ${r.matchedConcepts.join(', ') || 'None'}`);
    if (r.missedConcepts.length > 0) {
      lines.push(`- **Unmentioned concepts:** ${r.missedConcepts.join(', ')}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
