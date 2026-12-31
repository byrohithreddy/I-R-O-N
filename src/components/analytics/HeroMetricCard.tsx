import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { IRON_PALETTE, TrendDelta } from './analyticsTheme';

export interface SparkPoint {
  label: string;
  value: number;
}

export type HeroChartVariant = 'area' | 'bar' | 'line' | 'gauge';

interface HeroMetricCardProps {
  title: string;
  value: string;
  unit?: string;
  metaText: string;
  delta: TrendDelta;
  variant: HeroChartVariant;
  series?: SparkPoint[];
  accentColor?: string;
  /** Used when variant === 'gauge' (0..100). */
  gaugePct?: number;
  gaugeLabel?: string;
  valueFormatter?: (v: number) => string;
}

const MiniSparkTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ value?: number; payload?: SparkPoint }>;
  formatter?: (v: number) => string;
}> = ({ active, payload, formatter }) => {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0]?.payload;
  const raw = typeof payload[0]?.value === 'number' ? payload[0].value : 0;
  return (
    <div className="rounded-md border border-[#C3CEC0] bg-white px-2 py-1 text-[10.5px] shadow-sm pointer-events-none whitespace-nowrap">
      <div className="text-[#6B776D] font-medium">{pt?.label}</div>
      <div className="font-mono tabular-nums font-bold text-[#1F2B24]">
        {formatter ? formatter(raw) : raw.toLocaleString()}
      </div>
    </div>
  );
};

export const HeroMetricCard: React.FC<HeroMetricCardProps> = ({
  title,
  value,
  unit,
  metaText,
  delta,
  variant,
  series = [],
  accentColor = IRON_PALETTE.forest,
  gaugePct = 0,
  gaugeLabel,
  valueFormatter,
}) => {
  const safeId = title.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const isUp = delta.direction === 'up';
  const isDown = delta.direction === 'down';

  const trendColor = isUp
    ? IRON_PALETTE.forest
    : isDown
    ? IRON_PALETTE.deepClay
    : IRON_PALETTE.bronzeText;

  const trendIcon = isUp ? (
    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
  ) : isDown ? (
    <ArrowDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
  ) : (
    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
  );

  // Use trend-aware stroke color for sparklines so declining metrics visually stand out
  const strokeColor = isDown ? IRON_PALETTE.terracotta : accentColor;
  const maxVal = series.length > 0 ? Math.max(...series.map((s) => s.value)) : 0;
  const clampedGauge = Math.max(0, Math.min(100, gaugePct));
  const gaugeColor =
    clampedGauge >= 30
      ? IRON_PALETTE.forest
      : clampedGauge >= 15
      ? IRON_PALETTE.moss
      : clampedGauge >= 5
      ? IRON_PALETTE.bronze
      : IRON_PALETTE.terracotta;

  // Semi-circle arc math for gauge variant
  const radius = 34;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - clampedGauge / 100);

  return (
    <div className="iron-card p-3 sm:p-3.5 flex flex-col justify-between gap-1.5 sm:gap-2 min-w-0">
      {/* Top row: Label & directional trend text (no pill wrapper) */}
      <div className="flex items-start justify-between gap-1 min-w-0">
        <span className="text-[11px] sm:text-[11.5px] font-medium text-[#525E54] leading-tight truncate">
          {title}
        </span>
        <span
          className="inline-flex items-center gap-0.5 text-[10px] sm:text-[10.5px] font-mono tabular-nums font-semibold shrink-0 whitespace-nowrap"
          style={{ color: trendColor }}
          title={delta.comparisonNote}
        >
          {trendIcon}
          <span>{delta.label}</span>
        </span>
      </div>

      {/* Primary KPI numeral */}
      <div className="flex items-baseline gap-1 min-w-0">
        <span
          className="font-mono tabular-nums text-[20px] sm:text-[22px] xl:text-2xl font-bold leading-none tracking-tight"
          style={{ color: isDown && variant === 'gauge' ? IRON_PALETTE.deepClay : IRON_PALETTE.forest }}
        >
          {value}
        </span>
        {unit && (
          <span className="text-[10.5px] sm:text-[11px] font-semibold text-[#6B776D] shrink-0">{unit}</span>
        )}
      </div>

      {/* Embedded interactive mini chart */}
      <div className="h-[40px] sm:h-[46px] w-full min-w-0">
        {variant === 'gauge' ? (
          <div className="flex h-full items-center justify-center relative">
            <svg
              viewBox="0 0 92 48"
              className="h-[40px] sm:h-[46px] w-[78px] sm:w-[92px] overflow-visible"
              role="img"
              aria-label={`${title} gauge ${clampedGauge.toFixed(1)}%`}
            >
              <path
                d="M 12 44 A 34 34 0 0 1 80 44"
                fill="none"
                stroke="#E4E9E1"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M 12 44 A 34 34 0 0 1 80 44"
                fill="none"
                stroke={gaugeColor}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 400ms cubic-bezier(0.16, 1, 0.3, 1)' }}
              />
              <text
                x="46"
                y="40"
                textAnchor="middle"
                fill={IRON_PALETTE.inkSecondary}
                fontSize="9"
                fontWeight="600"
                fontFamily="'IBM Plex Mono', ui-monospace, monospace"
              >
                {gaugeLabel || `${clampedGauge.toFixed(0)}%`}
              </text>
            </svg>
          </div>
        ) : series.length === 0 ? (
          <div className="flex h-full items-center text-[10px] text-[#8C968D] border-t border-dashed border-[#DDE3DA]">
            No period trend yet
          </div>
        ) : variant === 'area' ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 4, right: 2, left: 2, bottom: 1 }}>
              <defs>
                <linearGradient id={`grad-${safeId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={strokeColor} stopOpacity={0.32} />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <Tooltip
                cursor={{ stroke: '#C3CEC0', strokeWidth: 1 }}
                content={<MiniSparkTooltip formatter={valueFormatter} />}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={strokeColor}
                strokeWidth={2}
                fill={`url(#grad-${safeId})`}
                dot={false}
                activeDot={{ r: 3.5, fill: strokeColor, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : variant === 'bar' ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 4, right: 1, left: 1, bottom: 1 }} barCategoryGap="18%">
              <Tooltip
                cursor={{ fill: '#EEF1EC' }}
                content={<MiniSparkTooltip formatter={valueFormatter} />}
              />
              <Bar dataKey="value" radius={[2.5, 2.5, 0, 0]} isAnimationActive={false}>
                {series.map((entry, idx) => {
                  const isLast = idx === series.length - 1;
                  const isPeak = entry.value === maxVal && maxVal > 0;
                  const fill = isDown && isLast
                    ? IRON_PALETTE.terracotta
                    : isLast
                    ? strokeColor
                    : isPeak
                    ? IRON_PALETTE.bronze
                    : IRON_PALETTE.softSage;
                  return <Cell key={`${entry.label}-${idx}`} fill={fill} />;
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 5, right: 4, left: 4, bottom: 2 }}>
              <Tooltip
                cursor={{ stroke: '#C3CEC0', strokeWidth: 1 }}
                content={<MiniSparkTooltip formatter={valueFormatter} />}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke={strokeColor}
                strokeWidth={2}
                dot={(props) => {
                  const { cx, cy, index } = props;
                  if (typeof cx !== 'number' || typeof cy !== 'number') return <g key={index} />;
                  const isLast = index === series.length - 1;
                  return (
                    <circle
                      key={index}
                      cx={cx}
                      cy={cy}
                      r={isLast ? 3.5 : 2}
                      fill={isLast ? strokeColor : '#FFFFFF'}
                      stroke={strokeColor}
                      strokeWidth={1.5}
                    />
                  );
                }}
                activeDot={{ r: 4, fill: strokeColor, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Quiet metadata footer */}
      <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#525E54] font-mono tabular-nums border-t border-[#EEF1EC] pt-1.5 min-w-0">
        <span className="truncate">{metaText}</span>
        {delta.comparisonNote !== 'Need 2+ periods for trend' && (
          <span className="font-sans text-[10px] text-[#6B776D] shrink-0 hidden xl:inline">
            {delta.comparisonNote}
          </span>
        )}
      </div>
    </div>
  );
};
