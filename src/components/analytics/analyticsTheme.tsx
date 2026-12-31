import React from 'react';
import { DriveStatus } from '../../types';

/**
 * Harmonized analytics color system derived strictly from IRON's
 * 4-color institutional palette: Forest (#395144), Moss (#4E6C50),
 * Bronze (#AA8B56), and Ivory (#F0EBCE), plus earthy terracotta for
 * decline / rejection semantics.
 */
export const IRON_PALETTE = {
  // Primary greens (growth, primary volume, cleared, active)
  deepPine: '#273A30',
  forest: '#395144',
  moss: '#4E6C50',
  sage: '#6D8B74',
  softSage: '#9EB3A0',
  mist: '#CBD5C9',
  fog: '#EEF1EC',

  // Warm metallic accents (offers, highlights, watch, hold)
  burnishedGold: '#8F6F37',
  bronzeText: '#765B30',
  bronze: '#AA8B56',
  sandstone: '#C9B486',
  ivory: '#F0EBCE',
  ivoryWash: '#F7F3E3',

  // Earthy terracotta (falling, rejected, drop-off, cancelled)
  deepClay: '#8B4742',
  terracotta: '#A65D57',
  softClay: '#C99691',
  clayWash: '#F7EDEB',

  // Neutrals
  slateMoss: '#768278',
  inkPrimary: '#1F2B24',
  inkSecondary: '#525E54',
  inkMuted: '#6B776D',
  border: '#DDE3DA',
  surface: '#FFFFFF',
  canvas: '#F6F7F4',
  positiveWash: '#EAF0EA',
} as const;

export const BRANCH_PALETTE = [
  '#395144', // Forest
  '#4E6C50', // Moss
  '#AA8B56', // Bronze
  '#6D8B74', // Sage
  '#8F6F37', // Burnished Gold
  '#2F4E44', // Pine Teal
  '#A65D57', // Earthy Terracotta
  '#5C7864', // Woodland
  '#917B5C', // Warm Umber
  '#7C8E7A', // Lichen
  '#B89C68', // Antique Brass
  '#768278', // Slate Moss
];

export const BRANCH_COLORS: Record<string, string> = {
  CSE: '#395144',
  'CSE-DS': '#4E6C50',
  'CSE AIML': '#6D8B74',
  'CSE-CS': '#2F4E44',
  CSIT: '#5C7864',
  ECE: '#AA8B56',
  EEE: '#8F6F37',
  MECH: '#A65D57',
  CIVIL: '#607D73',
  AERO: '#7C8E7A',
  MBA: '#917B5C',
  Other: '#768278',
};

export function getBranchColor(branch: string, index = 0): string {
  return BRANCH_COLORS[branch] || BRANCH_PALETTE[index % BRANCH_PALETTE.length];
}

export const OUTCOME_COLORS: Record<string, string> = {
  'Placed Offers': '#395144',
  'Active In-Progress': '#4E6C50',
  'On HOLD': '#AA8B56',
  'Eliminated / Rejected': '#A65D57',
  'Did Not Attend': '#768278',
  Ineligible: '#B8C0B7',
};

export const DRIVE_STATUS_COLORS: Record<DriveStatus, string> = {
  COMPLETED: '#395144',
  ONGOING: '#4E6C50',
  UPCOMING: '#AA8B56',
  CANCELLED: '#A65D57',
  EXPIRED: '#8C968D',
  DRAFT: '#768278',
};

export const GENDER_COLORS: Record<string, string> = {
  Male: '#395144',
  Female: '#AA8B56',
  'Other / Unspecified': '#6D8B74',
};

export interface TrendDelta {
  direction: 'up' | 'down' | 'flat';
  pctChange: number | null;
  absChange: number;
  label: string;
  comparisonNote: string;
}

/**
 * Compares the latest data point (or latest half when >= 4 periods)
 * against the immediately preceding baseline to produce a genuine,
 * non-fabricated growth / decline readout.
 */
export function computeTrendDelta(
  values: number[],
  unit = '',
  mode: 'last-vs-prev' | 'half-vs-half' = 'last-vs-prev'
): TrendDelta {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) {
    return {
      direction: 'flat',
      pctChange: null,
      absChange: 0,
      label: 'Single period',
      comparisonNote: 'Need 2+ periods for trend',
    };
  }

  let current = clean[clean.length - 1];
  let previous = clean[clean.length - 2];
  let comparisonNote = 'vs prior period';

  if (mode === 'half-vs-half' && clean.length >= 4) {
    const mid = Math.floor(clean.length / 2);
    const prevSlice = clean.slice(0, mid);
    const currSlice = clean.slice(mid);
    previous = prevSlice.reduce((a, b) => a + b, 0) / prevSlice.length;
    current = currSlice.reduce((a, b) => a + b, 0) / currSlice.length;
    comparisonNote = 'recent avg vs earlier';
  }

  const diff = current - previous;
  const epsilon = 0.01;

  if (Math.abs(diff) <= epsilon) {
    return {
      direction: 'flat',
      pctChange: 0,
      absChange: 0,
      label: '0.0%',
      comparisonNote,
    };
  }

  if (previous <= 0) {
    const sign = diff > 0 ? '+' : '';
    return {
      direction: diff > 0 ? 'up' : 'down',
      pctChange: null,
      absChange: diff,
      label: `${sign}${Number.isInteger(diff) ? diff : diff.toFixed(1)}${unit}`,
      comparisonNote,
    };
  }

  const pct = (diff / Math.abs(previous)) * 100;
  const clampedDisplay =
    Math.abs(pct) > 999
      ? pct > 0
        ? '>999%'
        : '<-999%'
      : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;

  return {
    direction: diff > 0 ? 'up' : 'down',
    pctChange: pct,
    absChange: diff,
    label: clampedDisplay,
    comparisonNote,
  };
}

/**
 * Returns harmonized background & accessible ink colors for a heatmap cell
 * given a value ratio between 0 and 1.
 */
export function getHeatmapStyle(
  ratio: number,
  hasData: boolean
): {
  bg: string;
  text: string;
  border: string;
} {
  if (!hasData) {
    return { bg: '#F6F7F4', text: '#8C968D', border: '#E8ECE6' };
  }
  if (ratio <= 0) {
    return { bg: '#F5EAE8', text: '#8B4742', border: '#E8D5D2' };
  }
  if (ratio < 0.2) {
    return { bg: '#EEF1EC', text: '#395144', border: '#DDE3DA' };
  }
  if (ratio < 0.4) {
    return { bg: '#D2DFD1', text: '#1F2B24', border: '#C1D1C0' };
  }
  if (ratio < 0.65) {
    return { bg: '#8AA48C', text: '#FFFFFF', border: '#7B957D' };
  }
  if (ratio < 0.85) {
    return { bg: '#4E6C50', text: '#FFFFFF', border: '#435E45' };
  }
  return { bg: '#395144', text: '#F0EBCE', border: '#2D4036' };
}

/**
 * Clean, single-elevation tooltip surface used consistently across Recharts views.
 */
export const IronTooltipBox: React.FC<{
  title?: string;
  subtitle?: string;
  rows: Array<{ label: string; value: string; color?: string }>;
}> = ({ title, subtitle, rows }) => (
  <div className="rounded-lg border border-[#C3CEC0] bg-white px-3 py-2 shadow-sm text-xs">
    {title && <div className="font-semibold text-[#1F2B24] leading-snug">{title}</div>}
    {subtitle && <div className="text-[10.5px] text-[#6B776D] mb-1.5">{subtitle}</div>}
    <div className={`space-y-1 ${title && !subtitle ? 'mt-1.5' : ''}`}>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#525E54]">
            {r.color && (
              <span
                className="h-2 w-2 rounded-[2px] shrink-0"
                style={{ backgroundColor: r.color }}
                aria-hidden="true"
              />
            )}
            <span>{r.label}</span>
          </span>
          <span className="font-mono tabular-nums font-semibold text-[#1F2B24]">{r.value}</span>
        </div>
      ))}
    </div>
  </div>
);
