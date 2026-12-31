import React, { useState } from 'react';

export interface FunnelStage {
  id: string;
  label: string;
  sublabel?: string;
  count: number;
  color?: string;
  note?: string;
}

interface ConversionFunnelProps {
  stages: FunnelStage[];
  emptyMessage?: string;
  compact?: boolean;
  valueSuffix?: string;
}

const DEFAULT_STAGE_COLORS = [
  '#395144',
  '#4E6C50',
  '#648063',
  '#7F9471',
  '#AA8B56',
  '#8F6F37',
];

export const ConversionFunnel: React.FC<ConversionFunnelProps> = ({
  stages,
  emptyMessage = 'No funnel data recorded yet.',
  compact = false,
  valueSuffix = '',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (stages.length === 0) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-12 text-xs text-[#525E54]">
        {emptyMessage}
      </div>
    );
  }

  const maxCount = Math.max(...stages.map((s) => s.count), 0);
  const topCount = stages[0]?.count || 0;

  if (maxCount === 0) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-12 text-xs text-[#525E54]">
        {emptyMessage}
      </div>
    );
  }

  // Geometry in SVG units (width 220, row heights depend on compact / stage count)
  const svgW = 220;
  const centerX = svgW / 2;
  const maxBarW = 212;
  const minBarW = 48;
  const rowGap = compact ? 5 : 6;
  const rowH = stages.length >= 6 ? 38 : compact ? 46 : 54;

  // Map count -> visual width using blended linear + square-root scale so steep drop-offs stay legible
  const getWidth = (count: number): number => {
    if (count <= 0) return minBarW;
    const ratio = Math.min(1, count / Math.max(1, maxCount));
    const visualRatio = Math.pow(ratio, 0.58);
    return Math.max(minBarW, minBarW + (maxBarW - minBarW) * visualRatio);
  };

  // Build trapezoid vertices: top edge = current stage width, bottom edge = next stage width (tapered funnel)
  const stageWidths = stages.map((s) => getWidth(s.count));
  const totalSvgH = stages.length * rowH + (stages.length - 1) * rowGap;

  const activeIdx = hoveredIdx !== null && stages[hoveredIdx] ? hoveredIdx : stages.length - 1;
  const activeStage = stages[activeIdx];
  const prevStageForActive = activeIdx > 0 ? stages[activeIdx - 1] : null;
  const activeOfTop = topCount > 0 ? ((activeStage.count / topCount) * 100).toFixed(1) : '0.0';
  const activeFromPrev =
    prevStageForActive && prevStageForActive.count > 0
      ? ((activeStage.count / prevStageForActive.count) * 100).toFixed(1)
      : null;
  const activeDrop =
    prevStageForActive ? Math.max(0, prevStageForActive.count - activeStage.count) : 0;

  return (
    <div className="space-y-3">
      {/* Desktop & tablet aligned funnel layout (left labels · center SVG trapezoid · right metrics) */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(120px,1.05fr)_220px_minmax(108px,0.95fr)] items-stretch gap-x-3 sm:gap-x-4 gap-y-0">
        {/* Column 1: Stage Labels */}
        <div
          className="flex flex-col justify-between"
          style={{ gap: `${rowGap}px` }}
        >
          {stages.map((stage, idx) => {
            const isHovered = hoveredIdx === idx;
            const prev = idx > 0 ? stages[idx - 1] : null;
            const stepPct =
              prev && prev.count > 0 ? ((stage.count / prev.count) * 100).toFixed(0) : null;

            return (
              <div
                key={stage.id}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className={`flex flex-col justify-center rounded-lg px-2 transition-colors duration-150 cursor-default ${
                  isHovered ? 'bg-[#EEF1EC]' : ''
                }`}
                style={{ height: `${rowH}px` }}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-[3px] shrink-0"
                    style={{
                      backgroundColor:
                        stage.color || DEFAULT_STAGE_COLORS[idx % DEFAULT_STAGE_COLORS.length],
                    }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-[#1F2B24] truncate">
                    {stage.label}
                  </span>
                </div>
                <div className="mt-0.5 pl-4 flex items-center gap-1.5 text-[11px] text-[#525E54] min-w-0">
                  {stage.sublabel && <span className="truncate">{stage.sublabel}</span>}
                  {stage.note && (
                    <>
                      {stage.sublabel && <span aria-hidden="true">·</span>}
                      <span className="shrink-0 text-[#765B30] font-medium">{stage.note}</span>
                    </>
                  )}
                  <span className="sm:hidden font-mono tabular-nums text-[#395144] font-semibold">
                    {stepPct !== null ? `· ${stepPct}%` : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Column 2: Tapered SVG Funnel Graphic (shown on sm+ next to labels, hidden in narrow col handled cleanly below) */}
        <div className="hidden sm:flex items-center justify-center">
          <svg
            viewBox={`0 0 ${svgW} ${totalSvgH}`}
            className="w-[220px] h-auto overflow-visible"
            role="img"
            aria-label="Recruitment funnel chart"
          >
            {stages.map((stage, idx) => {
              const yTop = idx * (rowH + rowGap);
              const yBottom = yTop + rowH;
              const wTop = stageWidths[idx];
              const wBottom =
                idx < stages.length - 1
                  ? Math.min(wTop, stageWidths[idx + 1] + (wTop - stageWidths[idx + 1]) * 0.22)
                  : Math.max(minBarW * 0.88, wTop * 0.9);

              // Ensure smooth tapering when a later stage exceeds an earlier stage (edge case with overrides)
              const safeBottomW = stageWidths[idx + 1]
                ? idx < stages.length - 1
                  ? stageWidths[idx + 1] > wTop
                    ? wTop
                    : Math.max(minBarW * 0.85, wBottom)
                  : safeLastW(wTop)
                : safeLastW(wTop);

              function safeLastW(top: number) {
                return Math.max(minBarW * 0.85, top * 0.9);
              }

              const x1 = centerX - wTop / 2;
              const x2 = centerX + wTop / 2;
              const x3 = centerX + safeBottomW / 2;
              const x4 = centerX - safeBottomW / 2;

              const fill =
                stage.color || DEFAULT_STAGE_COLORS[idx % DEFAULT_STAGE_COLORS.length];
              const isHovered = hoveredIdx === idx;
              const isDimmed = hoveredIdx !== null && !isHovered;

              const pctOfTop = topCount > 0 ? ((stage.count / topCount) * 100).toFixed(1) : '0.0';

              return (
                <g
                  key={stage.id}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                  style={{
                    opacity: isDimmed ? 0.42 : 1,
                    transition: 'opacity 150ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  <polygon
                    points={`${x1},${yTop} ${x2},${yTop} ${x3},${yBottom} ${x4},${yBottom}`}
                    fill={fill}
                    stroke={isHovered ? '#1F2B24' : 'transparent'}
                    strokeWidth={isHovered ? 1.5 : 0}
                    strokeLinejoin="round"
                  />
                  <text
                    x={centerX}
                    y={yTop + rowH / 2 + (rowH >= 46 ? -1 : 4)}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize={rowH >= 46 ? '13' : '11.5'}
                    fontWeight="700"
                    fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                  >
                    {stage.count.toLocaleString()}
                  </text>
                  {rowH >= 46 && (
                    <text
                      x={centerX}
                      y={yTop + rowH / 2 + 12}
                      textAnchor="middle"
                      fill="#F0EBCE"
                      fontSize="9.5"
                      fontWeight="500"
                      fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                    >
                      {pctOfTop}%
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Column 3: Right Numeric Readout & Step Conversion */}
        <div
          className="flex flex-col justify-between text-right"
          style={{ gap: `${rowGap}px` }}
        >
          {stages.map((stage, idx) => {
            const isHovered = hoveredIdx === idx;
            const pctOfTop = topCount > 0 ? ((stage.count / topCount) * 100).toFixed(1) : '0.0';
            const prev = idx > 0 ? stages[idx - 1] : null;
            const stepPct =
              prev && prev.count > 0 ? ((stage.count / prev.count) * 100).toFixed(1) : null;
            const drop = prev ? prev.count - stage.count : 0;

            return (
              <div
                key={stage.id}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className={`flex flex-col justify-center rounded-lg px-2 transition-colors duration-150 cursor-default ${
                  isHovered ? 'bg-[#EEF1EC]' : ''
                }`}
                style={{ height: `${rowH}px` }}
              >
                <div className="font-mono tabular-nums text-xs font-bold text-[#1F2B24]">
                  {stage.count.toLocaleString()}
                  {valueSuffix ? <span className="font-normal text-[#525E54]"> {valueSuffix}</span> : null}
                  <span className="ml-1.5 text-[11px] font-medium text-[#525E54]">
                    {pctOfTop}%
                  </span>
                </div>
                <div className="mt-0.5 font-mono tabular-nums text-[10.5px] text-[#525E54]">
                  {stepPct !== null ? (
                    <>
                      <span className="text-[#395144] font-semibold">{stepPct}% kept</span>
                      {drop > 0 && (
                        <>
                          <span className="mx-1 text-[#C3CEC0]" aria-hidden="true">·</span>
                          <span className="text-[#765B30]">-{drop.toLocaleString()}</span>
                        </>
                      )}
                    </>
                  ) : (
                    <span>Baseline (100%)</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile stacked centered trapezoid bars (< sm viewports, tap to inspect) */}
      <div className="sm:hidden space-y-1.5 pt-1">
        {stages.map((stage, idx) => {
          const widthPct = Math.max(30, (stageWidths[idx] / maxBarW) * 100);
          const fill = stage.color || DEFAULT_STAGE_COLORS[idx % DEFAULT_STAGE_COLORS.length];
          const isSelected = hoveredIdx === idx;
          return (
            <button
              key={`mob-${stage.id}`}
              type="button"
              onClick={() => setHoveredIdx(isSelected ? null : idx)}
              className="flex w-full justify-center focus-visible:outline-none"
              aria-label={`Inspect ${stage.label}: ${stage.count}`}
            >
              <div
                className={`flex h-9 items-center justify-center rounded-md px-2 text-[11px] font-mono font-bold tabular-nums text-white transition-transform duration-150 ${
                  isSelected ? 'ring-2 ring-[#1F2B24] scale-[1.02]' : ''
                }`}
                style={{ width: `${widthPct}%`, backgroundColor: fill }}
              >
                <span className="truncate">{stage.count.toLocaleString()}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Quiet inline readout bar (updates on hover, shows final stage conversion by default) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DDE3DA] pt-2.5 text-[11px] text-[#525E54]">
        <span className="font-medium text-[#1F2B24] truncate">
          {hoveredIdx !== null ? activeStage.label : 'Overall Funnel Yield'}
        </span>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
          <span>
            <strong className="text-[#395144]">{activeOfTop}%</strong> of total
          </span>
          {activeFromPrev !== null && (
            <>
              <span className="text-[#C3CEC0]" aria-hidden="true">·</span>
              <span>
                <strong className="text-[#395144]">{activeFromPrev}%</strong> from prev
              </span>
            </>
          )}
          {prevStageForActive && activeDrop > 0 && (
            <>
              <span className="text-[#C3CEC0]" aria-hidden="true">·</span>
              <span className="text-[#765B30]">-{activeDrop.toLocaleString()} drop</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
