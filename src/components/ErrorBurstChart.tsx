import { useState } from 'react';
import type { TimeBucket } from '../../shared/types.ts';

interface ErrorBurstChartProps {
  buckets: TimeBucket[];
  compact?: boolean;
}

export function ErrorBurstChart({ buckets, compact = false }: ErrorBurstChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (buckets.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center text-xs text-[#606D80] dark:text-[#8E9BB0]">
        No parsed timestamps available to plot event distribution.
      </div>
    );
  }

  const maxTotal = Math.max(1, ...buckets.map((b) => b.total));
  const active = hoveredIdx !== null ? buckets[hoveredIdx] : null;
  const startLabel = buckets[0]?.label ?? '';
  const midLabel = buckets.length > 2 ? buckets[Math.floor(buckets.length / 2)]?.label ?? '' : '';
  const endLabel = buckets.length > 1 ? buckets[buckets.length - 1]?.label ?? '' : '';
  const chartHeightClass = compact ? 'h-20' : 'h-32';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525E70] dark:text-[#94A3B8]">
        <div className="flex items-center gap-4 tabular-nums font-mono">
          {active ? (
            <>
              <span className="font-medium text-[#11161F] dark:text-[#EDF1F7]">{active.label} UTC</span>
              <span>Crit {active.critical}</span>
              <span className="text-[#DC2626] dark:text-[#FCA5A5]">Err {active.error}</span>
              <span className="text-[#B45309] dark:text-[#FBBF24]">Warn {active.warn}</span>
              <span>Info {active.info}</span>
            </>
          ) : (
            <span className="font-sans">Hover a time slice to inspect per-interval severity counts.</span>
          )}
        </div>
        <div className="flex items-center gap-3.5 text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 bg-[#991B1B] dark:bg-[#EF4444]" aria-hidden="true" />
            Critical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 bg-[#DC2626] dark:bg-[#F87171]" aria-hidden="true" />
            Error
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 bg-[#D97706] dark:bg-[#F59E0B]" aria-hidden="true" />
            Warning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 bg-[#CBD5E1] dark:bg-[#3B475C]" aria-hidden="true" />
            Info
          </span>
        </div>
      </div>

      <div
        className={`flex items-end gap-1 border-b border-[#E2E6EC] pb-0.5 dark:border-[#242C3A] ${chartHeightClass}`}
        onMouseLeave={() => setHoveredIdx(null)}
        role="img"
        aria-label="Log volume grouped by timestamp and severity"
      >
        {buckets.map((b, idx) => {
          const totalHeightPct = b.total > 0 ? Math.max(6, (b.total / maxTotal) * 100) : 0;
          const critPct = b.total > 0 ? (b.critical / b.total) * 100 : 0;
          const errPct = b.total > 0 ? (b.error / b.total) * 100 : 0;
          const warnPct = b.total > 0 ? (b.warn / b.total) * 100 : 0;
          const infoPct = b.total > 0 ? (b.info / b.total) * 100 : 0;
          const isHovered = hoveredIdx === idx;

          return (
            <button
              key={`${b.startIso}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              aria-label={`${b.label} UTC: ${b.critical} critical, ${b.error} error, ${b.warn} warning, ${b.info} info`}
              className={`group flex h-full flex-1 flex-col justify-end rounded-t-xs transition-opacity focus-visible:outline-2 ${
                hoveredIdx !== null && !isHovered ? 'opacity-45' : 'opacity-100'
              }`}
            >
              <span
                className="flex w-full flex-col overflow-hidden rounded-t-[2px]"
                style={{ height: `${totalHeightPct}%` }}
              >
                {b.critical > 0 && (
                  <span
                    className="w-full bg-[#991B1B] dark:bg-[#EF4444]"
                    style={{ height: `${critPct}%` }}
                  />
                )}
                {b.error > 0 && (
                  <span
                    className="w-full bg-[#DC2626] dark:bg-[#F87171]"
                    style={{ height: `${errPct}%` }}
                  />
                )}
                {b.warn > 0 && (
                  <span
                    className="w-full bg-[#D97706] dark:bg-[#F59E0B]"
                    style={{ height: `${warnPct}%` }}
                  />
                )}
                {b.info > 0 && (
                  <span
                    className="w-full bg-[#CBD5E1] dark:bg-[#3B475C]"
                    style={{ height: `${infoPct}%` }}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between font-mono text-[11px] text-[#606D80] tabular-nums dark:text-[#8E9BB0]">
        <span>{startLabel} UTC</span>
        {midLabel && <span>{midLabel} UTC</span>}
        {endLabel && <span>{endLabel} UTC</span>}
      </div>
    </div>
  );
}
