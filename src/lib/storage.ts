import type { BenchmarkItemResult, SavedRun } from '../../shared/types.ts';

const RUNS_KEY = 'tracefold.saved_runs.v1';
const BENCH_KEY = 'tracefold.benchmark_results.v1';
const THEME_KEY = 'tracefold.theme.v1';
const MAX_RUNS = 10;

export function loadSavedRuns(): SavedRun[] {
  try {
    const raw = window.localStorage.getItem(RUNS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedRun[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedRuns(runs: SavedRun[]): void {
  try {
    window.localStorage.setItem(RUNS_KEY, JSON.stringify(runs.slice(0, MAX_RUNS)));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadBenchmarkResults(): Record<string, BenchmarkItemResult> {
  try {
    const raw = window.localStorage.getItem(BENCH_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, BenchmarkItemResult>)
      : {};
  } catch {
    return {};
  }
}

export function persistBenchmarkResults(results: Record<string, BenchmarkItemResult>): void {
  try {
    window.localStorage.setItem(BENCH_KEY, JSON.stringify(results));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
  } catch {
    // Ignore storage read error
  }
  return 'light';
}

export function persistThemePreference(theme: 'light' | 'dark'): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage write error
  }
}
