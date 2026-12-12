import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSearch,
  FlaskConical,
  Layers,
  ListTree,
  Menu,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { preprocessLogs } from '../shared/pipeline.ts';
import { getAllSampleIncidents } from '../shared/samples.ts';
import type {
  AnalyzeResponse,
  BenchmarkItemResult,
  PreprocessOptions,
  SampleIncidentFull,
  SavedRun,
} from '../shared/types.ts';
import { AnalyzerView } from './components/AnalyzerView.tsx';
import { BenchmarkView } from './components/BenchmarkView.tsx';
import { PipelineView, type PipelineTab } from './components/PipelineView.tsx';
import { ResultView } from './components/ResultView.tsx';
import { buildIncidentMarkdown, downloadTextFile, formatRelativeDate } from './lib/format.ts';
import {
  loadBenchmarkResults,
  loadSavedRuns,
  loadThemePreference,
  persistBenchmarkResults,
  persistSavedRuns,
  persistThemePreference,
} from './lib/storage.ts';

type WorkspaceView = 'analyzer' | 'result' | 'pipeline' | 'benchmarks';

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string; icon: typeof FileSearch }> = [
  { id: 'analyzer', label: 'Analyzer', icon: FileSearch },
  { id: 'result', label: 'Result', icon: ListTree },
  { id: 'pipeline', label: 'Pipeline', icon: Layers },
  { id: 'benchmarks', label: 'Benchmarks', icon: FlaskConical },
];

const VIEW_TITLES: Record<WorkspaceView, string> = {
  analyzer: 'Analyzer',
  result: 'Result',
  pipeline: 'Pipeline',
  benchmarks: 'Benchmarks',
};

export default function App() {
  const samples = useMemo(() => getAllSampleIncidents(), []);
  const defaultSample = samples[0];

  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [view, setView] = useState<WorkspaceView>('analyzer');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [rawLog, setRawLog] = useState<string>(defaultSample.rawLog);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(defaultSample.id);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [options, setOptions] = useState<PreprocessOptions>({
    service: defaultSample.service,
    window: defaultSample.defaultWindow,
    topN: 12,
    dropRoutineNoise: true,
    redactSensitive: true,
  });

  const [savedRuns, setSavedRuns] = useState<SavedRun[]>(() => loadSavedRuns());
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [currentResult, setCurrentResult] = useState<AnalyzeResponse | null>(null);
  const [resultSampleId, setResultSampleId] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const [focusedPatternId, setFocusedPatternId] = useState<string | null>(null);
  const [focusedStackId, setFocusedStackId] = useState<string | null>(null);
  const [pipelineTab, setPipelineTab] = useState<PipelineTab>('patterns');
  const [pipelineSource, setPipelineSource] = useState<'editor' | 'result'>('editor');
  const [transientCompletedSteps, setTransientCompletedSteps] = useState<number[]>([]);
  const [copiedPromptHeader, setCopiedPromptHeader] = useState(false);

  const [benchmarkResults, setBenchmarkResults] = useState<Record<string, BenchmarkItemResult>>(
    () => loadBenchmarkResults(),
  );
  const [benchmarkAnalyses, setBenchmarkAnalyses] = useState<Record<string, AnalyzeResponse>>({});
  const [runningBenchId, setRunningBenchId] = useState<string | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const stopBatchRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    persistThemePreference(theme);
  }, [theme]);

  const livePreview = useMemo(() => preprocessLogs(rawLog, options), [rawLog, options]);

  const pipelineSummary =
    pipelineSource === 'result' && currentResult ? currentResult.preprocessed : livePreview;

  const activeRun = activeRunId ? savedRuns.find((r) => r.id === activeRunId) ?? null : null;
  const completedSteps = activeRun ? activeRun.completedSteps : transientCompletedSteps;

  const matchedSampleForResult = resultSampleId
    ? samples.find((s) => s.id === resultSampleId) ?? null
    : null;

  function handleSelectSample(sample: SampleIncidentFull) {
    setRawLog(sample.rawLog);
    setActiveSampleId(sample.id);
    setUploadedFileName(null);
    setAnalyzeError(null);
    setOptions((prev) => ({
      ...prev,
      service: sample.service,
      window: sample.defaultWindow,
    }));
  }

  function handleRawLogChange(next: string) {
    setRawLog(next);
    setActiveSampleId(null);
    setUploadedFileName(null);
    setAnalyzeError(null);
  }

  function handleUploadedFile(name: string, content: string) {
    setRawLog(content);
    setActiveSampleId(null);
    setUploadedFileName(name);
    setAnalyzeError(null);
    const inferred = name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 48);
    if (inferred) {
      setOptions((prev) => ({ ...prev, service: inferred }));
    }
  }

  function handleClear() {
    setRawLog('');
    setActiveSampleId(null);
    setUploadedFileName(null);
    setAnalyzeError(null);
  }

  async function handleAnalyze() {
    if (!rawLog.trim() || isAnalyzing) return;
    setAnalyzeError(null);
    setIsAnalyzing(true);
    setView('result');

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawLog, options }),
      });

      const data = (await response.json()) as AnalyzeResponse & { error?: string };
      if (!response.ok) {
        setAnalyzeError(data.error || 'Analysis failed. Please check the server logs and retry.');
        setView('analyzer');
        return;
      }

      const runId = `run_${Date.now()}`;
      const newRun: SavedRun = {
        id: runId,
        title: data.analysis.headline,
        service: data.preprocessed.service,
        sampleId: activeSampleId,
        createdAt: data.analyzedAt,
        rawLogExcerpt: rawLog.slice(0, 4000),
        options: { ...options },
        result: data,
        completedSteps: [],
      };

      setCurrentResult(data);
      setResultSampleId(activeSampleId);
      setActiveRunId(runId);
      setSavedRuns((prev) => {
        const next = [newRun, ...prev].slice(0, 10);
        persistSavedRuns(next);
        return next;
      });
    } catch {
      setAnalyzeError('Could not reach the backend analysis server. Please retry.');
      setView('analyzer');
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleToggleStep(stepNumber: number) {
    if (!activeRunId) {
      setTransientCompletedSteps((prev) =>
        prev.includes(stepNumber) ? prev.filter((s) => s !== stepNumber) : [...prev, stepNumber],
      );
      return;
    }
    setSavedRuns((prev) => {
      const next = prev.map((run) => {
        if (run.id !== activeRunId) return run;
        const exists = run.completedSteps.includes(stepNumber);
        const updated = exists
          ? run.completedSteps.filter((s) => s !== stepNumber)
          : [...run.completedSteps, stepNumber];
        return { ...run, completedSteps: updated };
      });
      persistSavedRuns(next);
      return next;
    });
  }

  function handleOpenSavedRun(run: SavedRun) {
    setCurrentResult(run.result);
    setActiveRunId(run.id);
    setResultSampleId(run.sampleId);
    setAnalyzeError(null);
    setView('result');
    setMobileNavOpen(false);
  }

  function handleDeleteSavedRun(runId: string) {
    setSavedRuns((prev) => {
      const next = prev.filter((r) => r.id !== runId);
      persistSavedRuns(next);
      return next;
    });
    if (activeRunId === runId) {
      setActiveRunId(null);
    }
  }

  function handleJumpToPattern(patternId: string) {
    setFocusedStackId(null);
    setFocusedPatternId(patternId);
    setPipelineTab('patterns');
    setPipelineSource('result');
    setView('pipeline');
  }

  function handleJumpToStack(stackId: string) {
    setFocusedPatternId(null);
    setFocusedStackId(stackId);
    setPipelineTab('stacks');
    setPipelineSource('result');
    setView('pipeline');
  }

  function handleExportIncident() {
    if (!currentResult) return;
    const slug = currentResult.preprocessed.service.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    downloadTextFile(`incident-${slug || 'report'}.md`, buildIncidentMarkdown(currentResult));
  }

  async function handleCopyDigestFromHeader() {
    if (!pipelineSummary.condensedText) return;
    try {
      await navigator.clipboard.writeText(pipelineSummary.condensedText);
      setCopiedPromptHeader(true);
      window.setTimeout(() => setCopiedPromptHeader(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  }

  async function runBenchmarkCase(sampleId: string): Promise<boolean> {
    setRunningBenchId(sampleId);
    setBatchError(null);
    try {
      const response = await fetch('/api/benchmark/run-one', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sampleId,
          topN: options.topN,
          dropRoutineNoise: options.dropRoutineNoise,
        }),
      });
      const data = (await response.json()) as {
        result?: BenchmarkItemResult;
        analysisResponse?: AnalyzeResponse;
        error?: string;
      };
      if (!response.ok || !data.result) {
        setBatchError(data.error || 'Benchmark evaluation failed.');
        return false;
      }

      setBenchmarkResults((prev) => {
        const next = { ...prev, [sampleId]: data.result! };
        persistBenchmarkResults(next);
        return next;
      });
      if (data.analysisResponse) {
        setBenchmarkAnalyses((prev) => ({ ...prev, [sampleId]: data.analysisResponse! }));
      }
      return true;
    } catch {
      setBatchError('Network error while executing benchmark test.');
      return false;
    } finally {
      setRunningBenchId(null);
    }
  }

  async function handleRunAllBenchmarks() {
    stopBatchRef.current = false;
    setIsBatchRunning(true);
    setBatchError(null);
    for (const sample of samples) {
      if (stopBatchRef.current) break;
      const ok = await runBenchmarkCase(sample.id);
      if (!ok) break;
    }
    setIsBatchRunning(false);
  }

  function handleStopBatch() {
    stopBatchRef.current = true;
  }

  function handleOpenBenchmarkReport(sampleId: string) {
    const analysis = benchmarkAnalyses[sampleId];
    const sample = samples.find((s) => s.id === sampleId);
    if (!analysis || !sample) return;
    setRawLog(sample.rawLog);
    setActiveSampleId(sample.id);
    setCurrentResult(analysis);
    setResultSampleId(sample.id);
    setActiveRunId(null);
    setTransientCompletedSteps([]);
    setView('result');
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white px-4 py-5 dark:bg-[#10141D]">
      <div className="space-y-7 overflow-y-auto">
        <div className="flex items-center justify-between px-2">
          <button
            type="button"
            onClick={() => {
              setView('analyzer');
              setMobileNavOpen(false);
            }}
            className="font-display text-[19px] font-bold tracking-[-0.03em] text-[#11161F] whitespace-nowrap shrink-0 dark:text-[#EDF1F7]"
          >
            Tracefold
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="rounded p-1 text-[#525E70] hover:text-[#11161F] lg:hidden dark:text-[#94A3B8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'pipeline') {
                    setFocusedPatternId(null);
                    setFocusedStackId(null);
                    setPipelineSource(rawLog.trim() ? 'editor' : 'result');
                  }
                  setView(item.id);
                  setMobileNavOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EEF2F9] text-[#1B4FD8] dark:bg-[#1A2438] dark:text-[#7BA2FF]'
                    : 'text-[#465164] hover:bg-[#F3F5F8] hover:text-[#11161F] dark:text-[#9AA7BC] dark:hover:bg-[#171D28] dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[#ECEFF4] pt-5 dark:border-[#1E2533]">
          <div className="px-2.5 text-xs font-medium text-[#606D80] dark:text-[#7E8BA0]">
            Recent analyses
          </div>
          {savedRuns.length === 0 ? (
            <p className="px-2.5 text-xs leading-relaxed text-[#7A8699] dark:text-[#69758A]">
              Completed reports appear here for quick recall.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {savedRuns.map((run) => {
                const isSelected = view === 'result' && activeRunId === run.id;
                return (
                  <li key={run.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenSavedRun(run)}
                      className={`min-w-0 flex-1 rounded-md px-2.5 py-2 text-left transition-colors ${
                        isSelected
                          ? 'bg-[#F1F4F9] text-[#11161F] dark:bg-[#192131] dark:text-white'
                          : 'text-[#3E495B] hover:bg-[#F5F7FA] dark:text-[#A4B0C2] dark:hover:bg-[#161C27]'
                      }`}
                    >
                      <div className="truncate text-xs font-medium">{run.title}</div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[#6B778C] tabular-nums dark:text-[#7A879C]">
                        {run.service} · {formatRelativeDate(run.createdAt)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedRun(run.id)}
                      aria-label={`Remove saved report ${run.title}`}
                      className="rounded p-1 text-[#8A96A8] opacity-0 transition-opacity hover:text-[#DC2626] group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="border-t border-[#ECEFF4] pt-3 dark:border-[#1E2533]">
        <button
          type="button"
          onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
          className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-xs font-medium text-[#465164] transition-colors hover:bg-[#F3F5F8] hover:text-[#11161F] dark:text-[#9AA7BC] dark:hover:bg-[#171D28] dark:hover:text-white"
        >
          {theme === 'light' ? (
            <>
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              Dark appearance
            </>
          ) : (
            <>
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              Light appearance
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F7F9] text-[#11161F] dark:bg-[#0B0E14] dark:text-[#EDF1F7]">
      {/* Desktop sidebar */}
      <aside className="hidden w-[252px] shrink-0 border-r border-[#E2E6EC] lg:sticky lg:top-0 lg:block lg:h-screen dark:border-[#1E2533]">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#0B0E14]/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] border-r border-[#E2E6EC] dark:border-[#1E2533]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#E2E6EC] bg-[#F6F7F9]/95 px-5 backdrop-blur-xs lg:px-8 dark:border-[#1E2533] dark:bg-[#0B0E14]/95">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded p-1.5 text-[#465164] hover:bg-[#EAECEF] lg:hidden dark:text-[#9AA7BC] dark:hover:bg-[#171D28]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 truncate whitespace-nowrap">
              <span className="text-[#606D80] dark:text-[#8E9BB0]">Tracefold</span>
              <span className="text-[#AEB7C4] dark:text-[#485366]" aria-hidden="true">/</span>
              <span className="font-medium text-[#11161F] dark:text-[#EDF1F7]">
                {VIEW_TITLES[view]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {view === 'analyzer' && (
              <button
                type="button"
                onClick={() => setView('benchmarks')}
                className="h-8 rounded-md border border-[#D4DAE3] bg-white px-3 text-xs font-medium text-[#11161F] transition-colors hover:bg-[#F3F5F8] dark:border-[#2B3445] dark:bg-[#121720] dark:text-[#EDF1F7] dark:hover:bg-[#1A2130] whitespace-nowrap shrink-0"
              >
                Run benchmarks
              </button>
            )}

            {view === 'result' && (
              <>
                {currentResult && (
                  <button
                    type="button"
                    onClick={handleExportIncident}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D4DAE3] bg-white px-3 text-xs font-medium text-[#11161F] transition-colors hover:bg-[#F3F5F8] dark:border-[#2B3445] dark:bg-[#121720] dark:text-[#EDF1F7] dark:hover:bg-[#1A2130] whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Export report
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setView('analyzer')}
                  className="h-8 rounded-md bg-[#1B4FD8] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1641B3] whitespace-nowrap shrink-0"
                >
                  New analysis
                </button>
              </>
            )}

            {view === 'pipeline' && pipelineSummary.stats.nonEmptyLines > 0 && (
              <button
                type="button"
                onClick={() => void handleCopyDigestFromHeader()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D4DAE3] bg-white px-3 text-xs font-medium text-[#11161F] transition-colors hover:bg-[#F3F5F8] dark:border-[#2B3445] dark:bg-[#121720] dark:text-[#EDF1F7] dark:hover:bg-[#1A2130] whitespace-nowrap shrink-0"
              >
                {copiedPromptHeader ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy digest
                  </>
                )}
              </button>
            )}

            {view === 'benchmarks' && (
              <button
                type="button"
                onClick={() => setView('analyzer')}
                className="h-8 rounded-md border border-[#D4DAE3] bg-white px-3 text-xs font-medium text-[#11161F] transition-colors hover:bg-[#F3F5F8] dark:border-[#2B3445] dark:bg-[#121720] dark:text-[#EDF1F7] dark:hover:bg-[#1A2130] whitespace-nowrap shrink-0"
              >
                Open analyzer
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-5 py-7 lg:px-9 lg:py-9">
          {view === 'analyzer' && (
            <AnalyzerView
              rawLog={rawLog}
              onRawLogChange={handleRawLogChange}
              options={options}
              onOptionsChange={setOptions}
              samples={samples}
              activeSampleId={activeSampleId}
              onSelectSample={handleSelectSample}
              uploadedFileName={uploadedFileName}
              onUploadedFile={handleUploadedFile}
              livePreview={livePreview}
              isAnalyzing={isAnalyzing}
              errorMessage={analyzeError}
              onAnalyze={() => void handleAnalyze()}
              onInspectPipeline={() => {
                setFocusedPatternId(null);
                setFocusedStackId(null);
                setPipelineTab('patterns');
                setPipelineSource('editor');
                setView('pipeline');
              }}
              onClear={handleClear}
            />
          )}

          {view === 'result' && (
            <ResultView
              result={currentResult}
              isAnalyzing={isAnalyzing}
              serviceHint={options.service}
              matchedSample={matchedSampleForResult}
              completedSteps={completedSteps}
              onToggleStep={handleToggleStep}
              onJumpToPattern={handleJumpToPattern}
              onJumpToStack={handleJumpToStack}
              onBackToAnalyzer={() => setView('analyzer')}
            />
          )}

          {view === 'pipeline' && (
            <PipelineView
              summary={pipelineSummary}
              focusedPatternId={focusedPatternId}
              focusedStackId={focusedStackId}
              initialTab={pipelineTab}
              onGoToAnalyzer={() => setView('analyzer')}
            />
          )}

          {view === 'benchmarks' && (
            <BenchmarkView
              samples={samples}
              results={benchmarkResults}
              runningId={runningBenchId}
              isBatchRunning={isBatchRunning}
              batchError={batchError}
              onRunSingle={(id) => void runBenchmarkCase(id)}
              onRunAll={() => void handleRunAllBenchmarks()}
              onStopBatch={handleStopBatch}
              onLoadSample={(sample) => {
                handleSelectSample(sample);
                setView('analyzer');
              }}
              onOpenSampleResult={handleOpenBenchmarkReport}
              hasCachedAnalysis={(id) => Boolean(benchmarkAnalyses[id])}
            />
          )}
        </main>
      </div>
    </div>
  );
}
