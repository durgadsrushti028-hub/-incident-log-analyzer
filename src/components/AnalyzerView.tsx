import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertCircle, ArrowRight, Loader2, Trash2, Upload } from 'lucide-react';
import {
  MAX_LOG_CHARS,
  WINDOW_LABELS,
  type LogWindowOption,
  type PreprocessedSummary,
  type PreprocessOptions,
  type SampleIncidentFull,
} from '../../shared/types.ts';
import { SEVERITY_META, formatBytes, formatShortClock } from '../lib/format.ts';
import { ErrorBurstChart } from './ErrorBurstChart.tsx';

interface AnalyzerViewProps {
  rawLog: string;
  onRawLogChange: (value: string) => void;
  options: PreprocessOptions;
  onOptionsChange: (next: PreprocessOptions) => void;
  samples: SampleIncidentFull[];
  activeSampleId: string | null;
  onSelectSample: (sample: SampleIncidentFull) => void;
  uploadedFileName: string | null;
  onUploadedFile: (name: string, content: string) => void;
  livePreview: PreprocessedSummary;
  isAnalyzing: boolean;
  errorMessage: string | null;
  onAnalyze: () => void;
  onInspectPipeline: () => void;
  onClear: () => void;
}

const WINDOW_OPTIONS: LogWindowOption[] = ['all', '15m', '1h', '6h', '24h'];

export function AnalyzerView({
  rawLog,
  onRawLogChange,
  options,
  onOptionsChange,
  samples,
  activeSampleId,
  onSelectSample,
  uploadedFileName,
  onUploadedFile,
  livePreview,
  isAnalyzing,
  errorMessage,
  onAnalyze,
  onInspectPipeline,
  onClear,
}: AnalyzerViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const stats = livePreview.stats;
  const hasLogs = rawLog.trim().length > 0;
  const previewPatterns = livePreview.patterns.slice(0, 6);

  async function ingestFile(file: File) {
    setFileError(null);
    if (file.size > MAX_LOG_CHARS) {
      setFileError(`File "${file.name}" is ${formatBytes(file.size)}. Please upload logs under 1.5 MB.`);
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setFileError(`File "${file.name}" appears to be empty.`);
        return;
      }
      onUploadedFile(file.name, text);
    } catch {
      setFileError(`Could not read "${file.name}".`);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void ingestFile(file);
    }
    event.target.value = '';
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget === event.target) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void ingestFile(file);
    }
  }

  const activeSample = activeSampleId ? samples.find((s) => s.id === activeSampleId) : null;

  return (
    <div className="mx-auto max-w-[1220px] space-y-8">
      <div className="space-y-2">
        <h1 className="text-[28px] font-semibold tracking-[-0.025em] text-[#11161F] dark:text-[#EDF1F7]">
          Incident log analyzer
        </h1>
        <p className="max-w-2xl text-[15px] leading-relaxed text-[#525E70] dark:text-[#98A4B8]">
          Paste or upload raw application and proxy logs. Repeated errors are deduplicated, normalized, and paired with unique stack traces before generating a timeline and ranked root causes.
        </p>
      </div>

      {/* Interactive sample scenario switcher */}
      <div className="flex flex-wrap items-center gap-2 border-y border-[#E2E6EC] py-3 dark:border-[#222A38]">
        <span className="mr-2 text-xs font-medium text-[#525E70] dark:text-[#94A3B8]">
          Sample datasets
        </span>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Load sample incident logs">
          {samples.map((sample) => {
            const isActive = activeSampleId === sample.id;
            return (
              <button
                key={sample.id}
                type="button"
                onClick={() => onSelectSample(sample)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#11161F] text-white dark:bg-[#EDF1F7] dark:text-[#0B0E14]'
                    : 'text-[#394455] hover:bg-[#EAECEF] hover:text-[#11161F] dark:text-[#B5C0D0] dark:hover:bg-[#1B2230] dark:hover:text-white'
                }`}
              >
                {sample.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {(errorMessage || fileError) && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#2A1215] dark:text-[#FCA5A5]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-medium">{fileError ?? errorMessage}</p>
            {errorMessage && hasLogs && (
              <button
                type="button"
                onClick={onInspectPipeline}
                className="text-xs underline underline-offset-4 hover:opacity-80"
              >
                Open deterministic compression output instead
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main 2-column split matching input workflow */}
      <div className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-[minmax(0,1fr)_328px]">
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative flex flex-col overflow-hidden rounded-lg border transition-colors ${
            isDragging
              ? 'border-[#1B4FD8] ring-2 ring-[#1B4FD8]/20'
              : 'border-[#D7DCE4] dark:border-[#242C3A]'
          } bg-[#0F141C]`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#202938] px-4 py-2.5 text-xs text-[#9AA7BC]">
            <div className="flex min-w-0 items-center gap-2 truncate">
              <span className="font-medium text-[#E6ECF5]">Raw logs</span>
              <span aria-hidden="true">·</span>
              <span className="truncate font-mono tabular-nums">
                {uploadedFileName
                  ? uploadedFileName
                  : activeSample
                    ? `${activeSample.service} (${activeSample.stack})`
                    : 'Paste text or drop a .log / .json file'}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="font-mono tabular-nums text-[#8D9BB0]">
                {hasLogs
                  ? `${stats.rawLines.toLocaleString()} lines · ${formatBytes(stats.rawChars)}`
                  : '0 lines'}
              </span>
              {hasLogs && (
                <button
                  type="button"
                  onClick={onClear}
                  className="inline-flex items-center gap-1 text-xs text-[#9AA7BC] transition-colors hover:text-white whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>
          </div>

          <textarea
            value={rawLog}
            onChange={(e) => onRawLogChange(e.target.value)}
            spellCheck={false}
            aria-label="Raw incident logs input"
            placeholder={
              '2026-12-02 10:14:03 ERROR [payments-api] db timeout after 30s req_id=req_8f2a91\n2026-12-02 10:14:09 WARN [payments-api] retry 3 of 3 payments-api\n2026-12-02 10:15:12 ERROR [payments-api] checkout 500 response\nTraceback (most recent call last):\n  File "app.py", line 85, in charge'
            }
            className="min-h-[390px] w-full flex-1 resize-y bg-transparent p-4 font-mono text-[12.5px] leading-[1.65] text-[#E4EBF5] placeholder:text-[#5C6A80] focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#202938] bg-[#0C1017] px-4 py-2.5 text-xs text-[#8D9BB0]">
            <span>
              Before sending to the model: deduplicate lines, cluster repeated templates, preserve multi-line stack traces, and keep the top {options.topN} patterns.
            </span>
          </div>

          {isDragging && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0F141C]/90">
              <div className="text-center text-sm font-medium text-white">
                Drop log file to load into analyzer
              </div>
            </div>
          )}
        </div>

        {/* Right Options column */}
        <aside className="flex flex-col justify-between rounded-lg border border-[#E2E6EC] bg-white p-5 dark:border-[#242C3A] dark:bg-[#121720]">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#11161F] dark:text-[#EDF1F7]">
                Options
              </h2>
              <span className="font-mono text-xs text-[#606D80] dark:text-[#8E9BB0]">
                {hasLogs ? `Format: ${stats.detectedFormat}` : 'Idle'}
              </span>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".log,.txt,.json,.ndjson,.out,.csv,text/plain,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-[#D4DAE3] bg-[#F8F9FB] px-4 text-sm font-medium text-[#11161F] transition-colors hover:bg-[#EFF2F6] dark:border-[#2B3445] dark:bg-[#171D28] dark:text-[#EDF1F7] dark:hover:bg-[#1E2634]"
              >
                <Upload className="h-4 w-4 text-[#525E70] dark:text-[#94A3B8]" aria-hidden="true" />
                Upload log file
              </button>
            </div>

            <div className="space-y-3.5">
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-[#465164] dark:text-[#A4B0C2]">
                  Service
                </span>
                <input
                  type="text"
                  value={options.service}
                  onChange={(e) => onOptionsChange({ ...options, service: e.target.value })}
                  placeholder="e.g. payments-api"
                  maxLength={80}
                  className="h-10 w-full rounded-md border border-[#D4DAE3] bg-white px-3 font-mono text-sm text-[#11161F] placeholder:text-[#8A96A8] focus:border-[#1B4FD8] focus:outline-none dark:border-[#2B3445] dark:bg-[#0F141C] dark:text-[#EDF1F7]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-[#465164] dark:text-[#A4B0C2]">
                  Time window
                </span>
                <select
                  value={options.window}
                  onChange={(e) =>
                    onOptionsChange({ ...options, window: e.target.value as LogWindowOption })
                  }
                  className="h-10 w-full rounded-md border border-[#D4DAE3] bg-white px-3 text-sm text-[#11161F] focus:border-[#1B4FD8] focus:outline-none dark:border-[#2B3445] dark:bg-[#0F141C] dark:text-[#EDF1F7]"
                >
                  {WINDOW_OPTIONS.map((win) => (
                    <option key={win} value={win}>
                      {WINDOW_LABELS[win]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#465164] dark:text-[#A4B0C2]">
                    Top N unique patterns
                  </span>
                  <span className="font-mono font-medium text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
                    {options.topN}
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={30}
                  step={1}
                  value={options.topN}
                  onChange={(e) =>
                    onOptionsChange({ ...options, topN: Number(e.target.value) })
                  }
                  className="w-full accent-[#1B4FD8]"
                />
              </label>

              <div className="space-y-2.5 pt-1">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm text-[#2A3342] dark:text-[#D1D9E6]">
                  <span>Drop routine health noise</span>
                  <input
                    type="checkbox"
                    checked={options.dropRoutineNoise}
                    onChange={(e) =>
                      onOptionsChange({ ...options, dropRoutineNoise: e.target.checked })
                    }
                    className="h-4 w-4 rounded accent-[#1B4FD8]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm text-[#2A3342] dark:text-[#D1D9E6]">
                  <span>Redact emails, tokens, and IPs</span>
                  <input
                    type="checkbox"
                    checked={options.redactSensitive}
                    onChange={(e) =>
                      onOptionsChange({ ...options, redactSensitive: e.target.checked })
                    }
                    className="h-4 w-4 rounded accent-[#1B4FD8]"
                  />
                </label>
              </div>
            </div>

            {/* Live deterministic compression readout */}
            <div className="space-y-2 border-t border-[#E6EAF0] pt-4 text-xs dark:border-[#242C3A]">
              <div className="flex items-center justify-between">
                <span className="text-[#525E70] dark:text-[#94A3B8]">Unique patterns kept</span>
                <span className="font-mono font-medium text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
                  {hasLogs ? `${stats.patternsKept} of ${stats.uniquePatternsTotal}` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#525E70] dark:text-[#94A3B8]">Stack traces collapsed</span>
                <span className="font-mono font-medium text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
                  {hasLogs && stats.stackTracesTotal > 0
                    ? `${stats.stackTracesTotal} to ${stats.uniqueStackTraces}`
                    : hasLogs
                      ? '0'
                      : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#525E70] dark:text-[#94A3B8]">Estimated tokens</span>
                <span className="font-mono font-medium text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
                  {hasLogs
                    ? `${stats.rawTokensEst.toLocaleString()} → ${stats.condensedTokensEst.toLocaleString()}`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between pt-0.5">
                <span className="font-medium text-[#2A3342] dark:text-[#D1D9E6]">Token reduction</span>
                <span className="font-mono text-sm font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
                  {hasLogs ? `${stats.tokenReductionPct}%` : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-2.5">
            <button
              type="button"
              onClick={onAnalyze}
              disabled={!hasLogs || isAnalyzing || livePreview.patterns.length === 0}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#1B4FD8] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1641B3] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Analyzing incident…
                </>
              ) : (
                'Analyze incident'
              )}
            </button>

            <button
              type="button"
              onClick={onInspectPipeline}
              disabled={!hasLogs}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 text-xs font-medium text-[#465164] transition-colors hover:text-[#11161F] disabled:cursor-not-allowed disabled:opacity-40 dark:text-[#9AA7BC] dark:hover:text-white"
            >
              Inspect condensed patterns
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </aside>
      </div>

      {/* Live pre-processing preview section */}
      {hasLogs && (
        <section className="space-y-6 border-t border-[#E2E6EC] pt-8 dark:border-[#222A38]">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-[#11161F] dark:text-[#EDF1F7]">
                Live pre-compression preview
              </h2>
              <p className="mt-0.5 text-sm text-[#525E70] dark:text-[#94A3B8]">
                {stats.eventsAfterWindow.toLocaleString()} parsed events
                <span className="mx-1.5" aria-hidden="true">·</span>
                {stats.noiseDropped.toLocaleString()} routine noise dropped
                <span className="mx-1.5" aria-hidden="true">·</span>
                {stats.redactionsApplied.toLocaleString()} sensitive values masked
              </p>
            </div>
            <button
              type="button"
              onClick={onInspectPipeline}
              className="text-sm font-medium text-[#1B4FD8] hover:underline underline-offset-4 dark:text-[#6B95FA] whitespace-nowrap shrink-0"
            >
              View full digest ({stats.patternsKept} patterns)
            </button>
          </div>

          <div className="rounded-lg border border-[#E2E6EC] bg-white p-5 dark:border-[#242C3A] dark:bg-[#121720]">
            <ErrorBurstChart buckets={livePreview.timelineBuckets} compact />
          </div>

          {previewPatterns.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#121720]">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E6EC] text-xs font-medium text-[#525E70] dark:border-[#242C3A] dark:text-[#94A3B8]">
                      <th className="w-16 px-4 py-2.5">ID</th>
                      <th className="w-24 px-4 py-2.5">Level</th>
                      <th className="px-4 py-2.5">Normalized pattern</th>
                      <th className="w-20 px-4 py-2.5 text-right">Count</th>
                      <th className="w-36 px-4 py-2.5 text-right">First seen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF4] dark:divide-[#1E2533]">
                    {previewPatterns.map((p) => {
                      const meta = SEVERITY_META[p.severity];
                      return (
                        <tr
                          key={p.id}
                          className="transition-colors hover:bg-[#F8F9FB] dark:hover:bg-[#171D28]"
                        >
                          <td className="px-4 py-2.5 font-mono text-xs text-[#525E70] tabular-nums dark:text-[#94A3B8]">
                            {p.id}
                          </td>
                          <td className={`px-4 py-2.5 text-xs font-medium ${meta.textClass}`}>
                            {meta.label}
                          </td>
                          <td className="max-w-[540px] truncate px-4 py-2.5 font-mono text-xs text-[#1B2230] dark:text-[#DCE3EE]">
                            {p.template}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-medium text-[#11161F] tabular-nums dark:text-[#EDF1F7]">
                            {p.count.toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-[#525E70] tabular-nums dark:text-[#94A3B8]">
                            {formatShortClock(p.firstSeen)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
