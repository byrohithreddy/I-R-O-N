import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  Activity,
  ArrowUpDown,
  BarChart3,
  Briefcase,
  Calendar,
  Compass,
  Download,
  Filter,
  Globe,
  GraduationCap,
  Grid3x3,
  Layers,
  LayoutGrid,
  PieChart as PieChartIcon,
  Radar as RadarIcon,
  RotateCcw,
  Search,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { DriveStatus } from '../../types';
import { ironStorage } from '../../services/storage';
import { getIstCalendarDate } from '../../utils/date';
import { ConversionFunnel, FunnelStage } from '../analytics/ConversionFunnel';
import { HeroMetricCard, SparkPoint } from '../analytics/HeroMetricCard';
import {
  computeTrendDelta,
  DRIVE_STATUS_COLORS,
  GENDER_COLORS,
  getBranchColor,
  getHeatmapStyle,
  IRON_PALETTE,
  IronTooltipBox,
  OUTCOME_COLORS,
} from '../analytics/analyticsTheme';

interface TpoGlobalAnalyticsProps {
  onNavigateToDrive: (driveId: string) => void;
}

const DRIVE_STATUS_OPTIONS: Array<'ALL' | DriveStatus> = [
  'ALL',
  'UPCOMING',
  'ONGOING',
  'COMPLETED',
  'CANCELLED',
  'DRAFT',
];

type SortField =
  | 'companyName'
  | 'driveDate'
  | 'applied'
  | 'attended'
  | 'attendanceRate'
  | 'selected'
  | 'conversionRate'
  | 'packageNum';

const CGPA_BANDS = [
  { label: '≥ 9.0', short: '9.0+', min: 9.0, max: 10.5 },
  { label: '8.0 – 8.9', short: '8.0–8.9', min: 8.0, max: 8.999 },
  { label: '7.0 – 7.9', short: '7.0–7.9', min: 7.0, max: 7.999 },
  { label: '6.0 – 6.9', short: '6.0–6.9', min: 6.0, max: 6.999 },
  { label: '< 6.0', short: '< 6.0', min: 0, max: 5.999 },
];

/** Extract numeric LPA value from free-form strings like "12 LPA", "6.5 - 8 LPA", "₹10.2 lpa". */
function parsePackageLpa(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').trim();
  const rangeMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)/i);
  if (rangeMatch) {
    const low = parseFloat(rangeMatch[1]);
    const high = parseFloat(rangeMatch[2]);
    if (Number.isFinite(low) && Number.isFinite(high)) {
      return (low + high) / 2;
    }
  }
  const singleMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!singleMatch) return null;
  const val = parseFloat(singleMatch[1]);
  if (!Number.isFinite(val) || val <= 0 || val > 500) return null;
  return val;
}

function getStatusTextClass(status: DriveStatus): string {
  if (status === 'COMPLETED') return 'text-[#395144] font-semibold';
  if (status === 'ONGOING') return 'text-[#4E6C50] font-semibold';
  if (status === 'UPCOMING') return 'text-[#765B30] font-semibold';
  if (status === 'CANCELLED') return 'text-[#8B4742] font-semibold';
  return 'text-[#525E54]';
}

function formatMonthLabel(m: string): string {
  if (m === 'Undated') return 'Undated';
  const [yr, mo] = m.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = parseInt(mo, 10) - 1;
  return names[idx] ? `${names[idx]} '${yr.slice(2)}` : m;
}

function formatShortCompany(name: string, maxLen = 14): string {
  if (name.length <= maxLen) return name;
  return `${name.slice(0, maxLen - 1)}…`;
}

/** Custom SVG cell renderer for the Branch Share Treemap. */
interface TreemapNodeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  size?: number;
  color?: string;
  share?: number;
  depth?: number;
}

const BranchTreemapCell: React.FC<TreemapNodeProps> = ({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  name,
  size = 0,
  color = IRON_PALETTE.forest,
  share = 0,
  depth = 0,
}) => {
  if (depth !== 1 || width < 4 || height < 4) return null;
  const showName = width >= 46 && height >= 28;
  const showValue = width >= 54 && height >= 46;
  const isLightFill = color === '#CBD5C9' || color === '#F0EBCE' || color === '#C9B486';
  const ink = isLightFill ? IRON_PALETTE.inkPrimary : '#FFFFFF';
  const subInk = isLightFill ? IRON_PALETTE.inkSecondary : IRON_PALETTE.ivory;

  return (
    <g>
      <rect
        x={x + 1.5}
        y={y + 1.5}
        width={Math.max(0, width - 3)}
        height={Math.max(0, height - 3)}
        rx={6}
        fill={color}
        stroke="#FFFFFF"
        strokeWidth={1.5}
        className="transition-opacity duration-150 hover:opacity-90 cursor-pointer"
      />
      {showName && (
        <text
          x={x + 10}
          y={y + 20}
          fill={ink}
          fontSize={width > 110 ? 12 : 10.5}
          fontWeight={700}
          fontFamily="'IBM Plex Sans', system-ui, sans-serif"
          pointerEvents="none"
        >
          {name && name.length > Math.floor((width - 14) / 7)
            ? `${name.slice(0, Math.max(3, Math.floor((width - 18) / 7)))}…`
            : name}
        </text>
      )}
      {showValue && (
        <text
          x={x + 10}
          y={y + 36}
          fill={subInk}
          fontSize="10"
          fontWeight={600}
          fontFamily="'IBM Plex Mono', ui-monospace, monospace"
          pointerEvents="none"
        >
          {size.toLocaleString()} ({share.toFixed(1)}%)
        </text>
      )}
    </g>
  );
};

export const TpoGlobalAnalytics: React.FC<TpoGlobalAnalyticsProps> = ({
  onNavigateToDrive,
}) => {
  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DriveStatus>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [academicYearFilter, setAcademicYearFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);

  // Interactive chart states
  const [funnelMode, setFunnelMode] = useState<'entries' | 'unique'>('entries');
  const [momentumMode, setMomentumMode] = useState<'volume' | 'cumulative' | 'yield'>('volume');
  const [driveChartSort, setDriveChartSort] = useState<'applied' | 'selected' | 'conversion'>('applied');
  const [driveChartLayout, setDriveChartLayout] = useState<'grouped' | 'stacked'>('grouped');
  const [branchMetric, setBranchMetric] = useState<'applied' | 'attended' | 'selected'>('applied');
  const [genderMetric, setGenderMetric] = useState<'applied' | 'selected'>('selected');
  const [hoveredHeatCell, setHoveredHeatCell] = useState<{
    branch: string;
    band: string;
    applied: number;
    attended: number;
    selected: number;
    rate: number;
  } | null>(null);

  // Table state
  const [matrixTab, setMatrixTab] = useState<'drives' | 'branches'>('drives');
  const [sortField, setSortField] = useState<SortField>('driveDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Snapshot all data once from client cache (zero extra DB calls)
  const drives = ironStorage.getDrives();
  const students = ironStorage.getStudents();
  const applications = ironStorage.getApplications();
  const rounds = ironStorage.getRounds();
  const candidates = ironStorage.getCandidates();
  const batches = ironStorage.getBatches();
  const batchStudents = ironStorage.getBatchStudents();
  const evaluations = ironStorage.getEvaluations();
  const roundResults = ironStorage.getRoundResults();
  const placements = ironStorage.getPlacements();

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const batchDriveMap = useMemo(() => new Map(batches.map((b) => [b.id, b.driveId])), [batches]);
  const roundMap = useMemo(() => new Map(rounds.map((r) => [r.id, r])), [rounds]);

  // Distinct filter options
  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.branch) set.add(s.branch);
    });
    placements.forEach((p) => {
      if (p.branch) set.add(p.branch);
    });
    return Array.from(set).sort();
  }, [students, placements]);

  const yearOptions = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.academicYear) set.add(s.academicYear);
    });
    return Array.from(set).sort();
  }, [students]);

  const activeFilterCount = [
    searchQuery.trim() !== '',
    statusFilter !== 'ALL',
    branchFilter !== 'ALL',
    academicYearFilter !== 'ALL',
    genderFilter !== 'ALL',
    dateFrom !== '',
    dateTo !== '',
  ].filter(Boolean).length;

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setBranchFilter('ALL');
    setAcademicYearFilter('ALL');
    setGenderFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  // Core analytics aggregation over filtered drives & students
  const analytics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filteredDrives = drives.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (dateFrom && d.driveDate && d.driveDate < dateFrom) return false;
      if (dateTo && d.driveDate && d.driveDate > dateTo) return false;
      if (q) {
        const hay = `${d.companyName} ${d.jobRole} ${d.location || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const driveIds = new Set(filteredDrives.map((d) => d.id));
    const driveMap = new Map(filteredDrives.map((d) => [d.id, d]));

    const studentMatchesFilter = (studentId: string, fallbackBranch?: string): boolean => {
      const s = studentMap.get(studentId);
      if (branchFilter !== 'ALL') {
        const b = s?.branch || fallbackBranch || 'Other';
        if (b !== branchFilter) return false;
      }
      if (academicYearFilter !== 'ALL') {
        if (!s || s.academicYear !== academicYearFilter) return false;
      }
      if (genderFilter !== 'ALL') {
        const g = (s?.gender || '').toUpperCase();
        if (g !== genderFilter) return false;
      }
      return true;
    };

    const attendedByDrive = new Map<string, Set<string>>();
    const holdByDrive = new Map<string, Set<string>>();
    const activeByDrive = new Map<string, Set<string>>();
    const rejectedByDrive = new Map<string, Set<string>>();

    const addToMapSet = (map: Map<string, Set<string>>, key: string, sid: string) => {
      let set = map.get(key);
      if (!set) {
        set = new Set();
        map.set(key, set);
      }
      set.add(sid);
    };

    batchStudents.forEach((bs) => {
      const dId = batchDriveMap.get(bs.batchId) || roundMap.get(bs.roundId)?.driveId;
      if (!dId || !driveIds.has(dId)) return;
      if (!studentMatchesFilter(bs.studentId)) return;
      addToMapSet(attendedByDrive, dId, bs.studentId);
    });

    evaluations.forEach((ev) => {
      const dId = batchDriveMap.get(ev.batchId);
      if (!dId || !driveIds.has(dId)) return;
      if (!studentMatchesFilter(ev.studentId)) return;
      addToMapSet(attendedByDrive, dId, ev.studentId);
    });

    roundResults.forEach((rr) => {
      if (!driveIds.has(rr.driveId)) return;
      if (!studentMatchesFilter(rr.studentId)) return;
      addToMapSet(attendedByDrive, rr.driveId, rr.studentId);
      if (rr.result === 'REJECTED') {
        addToMapSet(rejectedByDrive, rr.driveId, rr.studentId);
      }
    });

    candidates.forEach((c) => {
      if (!driveIds.has(c.driveId)) return;
      if (!studentMatchesFilter(c.studentId)) return;
      if (c.sourceRoundId) {
        addToMapSet(attendedByDrive, c.driveId, c.studentId);
      }
      if (c.entryStatus === 'HOLD') addToMapSet(holdByDrive, c.driveId, c.studentId);
      if (c.entryStatus === 'ACTIVE') addToMapSet(activeByDrive, c.driveId, c.studentId);
    });

    const filteredApps = applications.filter(
      (a) => driveIds.has(a.driveId) && studentMatchesFilter(a.studentId)
    );
    const filteredPlacements = placements.filter(
      (p) => driveIds.has(p.driveId) && studentMatchesFilter(p.studentId, p.branch)
    );

    const placedByDrive = new Map<string, Set<string>>();
    filteredPlacements.forEach((p) => {
      addToMapSet(attendedByDrive, p.driveId, p.studentId);
      addToMapSet(placedByDrive, p.driveId, p.studentId);
    });

    const uniqueAppliedSet = new Set<string>();
    const uniqueAttendedSet = new Set<string>();
    const uniquePlacedSet = new Set<string>();
    let eligibleEntries = 0;

    let outcomePlaced = 0;
    let outcomeActive = 0;
    let outcomeHold = 0;
    let outcomeRejected = 0;
    let outcomeNotAttended = 0;
    let outcomeIneligible = 0;

    const branchStats: Record<
      string,
      {
        branch: string;
        applied: number;
        eligible: number;
        attended: number;
        selected: number;
        drivesSet: Set<string>;
        cgpaSum: number;
        cgpaCnt: number;
        allCgpaSum: number;
        allCgpaCnt: number;
      }
    > = {};
    const ensureBranch = (branch: string) => {
      if (!branchStats[branch]) {
        branchStats[branch] = {
          branch,
          applied: 0,
          eligible: 0,
          attended: 0,
          selected: 0,
          drivesSet: new Set(),
          cgpaSum: 0,
          cgpaCnt: 0,
          allCgpaSum: 0,
          allCgpaCnt: 0,
        };
      }
      return branchStats[branch];
    };

    const cgpaBuckets = CGPA_BANDS.map((b) => ({
      ...b,
      applied: 0,
      attended: 0,
      selected: 0,
    }));
    const findBucket = (cgpa: number) =>
      cgpaBuckets.find((b) => cgpa >= b.min && cgpa <= b.max) || cgpaBuckets[cgpaBuckets.length - 1];

    // Branch × CGPA Heatmap cells
    const heatmap = new Map<string, { applied: number; attended: number; selected: number }>();
    const bumpHeat = (branch: string, band: string, key: 'applied' | 'attended' | 'selected') => {
      const k = `${branch}||${band}`;
      let cell = heatmap.get(k);
      if (!cell) {
        cell = { applied: 0, attended: 0, selected: 0 };
        heatmap.set(k, cell);
      }
      cell[key] += 1;
    };

    const genderStats: Record<string, { label: string; applied: number; attended: number; selected: number }> = {};
    const ensureGender = (raw?: string) => {
      const key = (raw || '').trim().toUpperCase();
      const normalized =
        key === 'MALE' || key === 'M'
          ? 'MALE'
          : key === 'FEMALE' || key === 'F'
          ? 'FEMALE'
          : 'OTHER';
      const label = normalized === 'MALE' ? 'Male' : normalized === 'FEMALE' ? 'Female' : 'Other / Unspecified';
      if (!genderStats[normalized]) {
        genderStats[normalized] = { label, applied: 0, attended: 0, selected: 0 };
      }
      return genderStats[normalized];
    };

    const monthlyMap = new Map<
      string,
      { month: string; drives: number; applied: number; attended: number; selected: number; pkgSum: number; pkgCnt: number }
    >();
    const ensureMonth = (driveDate?: string) => {
      const m = driveDate && /^\d{4}-\d{2}/.test(driveDate) ? driveDate.slice(0, 7) : 'Undated';
      let item = monthlyMap.get(m);
      if (!item) {
        item = { month: m, drives: 0, applied: 0, attended: 0, selected: 0, pkgSum: 0, pkgCnt: 0 };
        monthlyMap.set(m, item);
      }
      return item;
    };

    const driveAppCounts = new Map<string, number>();
    filteredDrives.forEach((d) => {
      const mo = ensureMonth(d.driveDate);
      mo.drives += 1;
      const p = parsePackageLpa(d.package);
      if (p !== null) {
        mo.pkgSum += p;
        mo.pkgCnt += 1;
      }
    });

    const appPairSeen = new Set<string>();
    filteredApps.forEach((a) => {
      const pairKey = `${a.driveId}::${a.studentId}`;
      appPairSeen.add(pairKey);
      uniqueAppliedSet.add(a.studentId);
      driveAppCounts.set(a.driveId, (driveAppCounts.get(a.driveId) || 0) + 1);

      const s = studentMap.get(a.studentId);
      const branch = s?.branch || 'Other';
      const bs = ensureBranch(branch);
      bs.applied += 1;
      bs.drivesSet.add(a.driveId);

      const isEligible = a.eligibilityStatus === 'ELIGIBLE' || a.eligibilityStatus === 'OVERRIDDEN';
      if (isEligible) {
        eligibleEntries += 1;
        bs.eligible += 1;
      }

      const isAttended = Boolean(attendedByDrive.get(a.driveId)?.has(a.studentId));
      const isPlaced = Boolean(placedByDrive.get(a.driveId)?.has(a.studentId));
      const isHold = Boolean(holdByDrive.get(a.driveId)?.has(a.studentId));
      const isActive = Boolean(activeByDrive.get(a.driveId)?.has(a.studentId));
      const isRejected = Boolean(rejectedByDrive.get(a.driveId)?.has(a.studentId));

      const gStat = ensureGender(s?.gender);
      gStat.applied += 1;

      const cgpa = s?.cgpa;
      const bucket = typeof cgpa === 'number' && !Number.isNaN(cgpa) ? findBucket(cgpa) : null;
      if (bucket && typeof cgpa === 'number') {
        bucket.applied += 1;
        bumpHeat(branch, bucket.short, 'applied');
        bs.allCgpaSum += cgpa;
        bs.allCgpaCnt += 1;
      }

      const m = ensureMonth(driveMap.get(a.driveId)?.driveDate);
      m.applied += 1;

      if (isAttended) {
        uniqueAttendedSet.add(a.studentId);
        bs.attended += 1;
        gStat.attended += 1;
        if (bucket) {
          bucket.attended += 1;
          bumpHeat(branch, bucket.short, 'attended');
        }
        m.attended += 1;
      }

      if (isPlaced) outcomePlaced += 1;
      else if (isHold) outcomeHold += 1;
      else if (isRejected || a.status === 'REJECTED') outcomeRejected += 1;
      else if (isAttended && isActive) outcomeActive += 1;
      else if (!isEligible) outcomeIneligible += 1;
      else outcomeNotAttended += 1;
    });

    let totalAttendedEntries = 0;
    attendedByDrive.forEach((set) => {
      totalAttendedEntries += set.size;
      set.forEach((sid) => uniqueAttendedSet.add(sid));
    });

    const offerPackages: number[] = [];
    filteredPlacements.forEach((p) => {
      uniquePlacedSet.add(p.studentId);
      const s = studentMap.get(p.studentId);
      const branch = s?.branch || p.branch || 'Other';
      const bs = ensureBranch(branch);
      bs.selected += 1;
      bs.drivesSet.add(p.driveId);
      if (typeof s?.cgpa === 'number' && !Number.isNaN(s.cgpa)) {
        bs.cgpaSum += s.cgpa;
        bs.cgpaCnt += 1;
      }

      const pairKey = `${p.driveId}::${p.studentId}`;
      if (!appPairSeen.has(pairKey)) {
        outcomePlaced += 1;
      }

      const gStat = ensureGender(s?.gender);
      gStat.selected += 1;

      if (typeof s?.cgpa === 'number' && !Number.isNaN(s.cgpa)) {
        const b = findBucket(s.cgpa);
        b.selected += 1;
        bumpHeat(branch, b.short, 'selected');
      }

      const drv = driveMap.get(p.driveId);
      ensureMonth(drv?.driveDate).selected += 1;

      const pkgNum = parsePackageLpa(p.package || drv?.package);
      if (pkgNum !== null) {
        offerPackages.push(pkgNum);
      }
    });

    const totalApplications = filteredApps.length;
    const totalAttended = totalAttendedEntries;
    const totalSelected = filteredPlacements.length;

    // Package distribution buckets with cumulative offer share %
    const pkgBucketsRaw = [
      { label: '< 4 LPA', min: 0, max: 3.999, drives: 0, offers: 0 },
      { label: '4 – 7 LPA', min: 4, max: 6.999, drives: 0, offers: 0 },
      { label: '7 – 10 LPA', min: 7, max: 9.999, drives: 0, offers: 0 },
      { label: '10 – 15 LPA', min: 10, max: 14.999, drives: 0, offers: 0 },
      { label: '15+ LPA', min: 15, max: Infinity, drives: 0, offers: 0 },
      { label: 'Unlisted', min: -1, max: -1, drives: 0, offers: 0 },
    ];
    filteredDrives.forEach((d) => {
      const val = parsePackageLpa(d.package);
      const b =
        val === null
          ? pkgBucketsRaw[pkgBucketsRaw.length - 1]
          : pkgBucketsRaw.find((pb) => pb.min >= 0 && val >= pb.min && val <= pb.max) ||
            pkgBucketsRaw[pkgBucketsRaw.length - 1];
      b.drives += 1;
    });
    filteredPlacements.forEach((p) => {
      const drv = driveMap.get(p.driveId);
      const val = parsePackageLpa(p.package || drv?.package);
      const b =
        val === null
          ? pkgBucketsRaw[pkgBucketsRaw.length - 1]
          : pkgBucketsRaw.find((pb) => pb.min >= 0 && val >= pb.min && val <= pb.max) ||
            pkgBucketsRaw[pkgBucketsRaw.length - 1];
      b.offers += 1;
    });
    const totalOffersCount = pkgBucketsRaw.reduce((sum, b) => sum + b.offers, 0);
    let runningOffers = 0;
    const pkgBuckets = pkgBucketsRaw.map((b) => {
      runningOffers += b.offers;
      return {
        ...b,
        cumOfferPct:
          totalOffersCount > 0 ? Number(((runningOffers / totalOffersCount) * 100).toFixed(1)) : 0,
      };
    });

    const avgPackage =
      offerPackages.length > 0
        ? offerPackages.reduce((a, b) => a + b, 0) / offerPackages.length
        : (() => {
            const drivePkgs = filteredDrives
              .map((d) => parsePackageLpa(d.package))
              .filter((n): n is number => n !== null);
            return drivePkgs.length > 0
              ? drivePkgs.reduce((a, b) => a + b, 0) / drivePkgs.length
              : null;
          })();
    const maxPackage =
      offerPackages.length > 0
        ? Math.max(...offerPackages)
        : (() => {
            const drivePkgs = filteredDrives
              .map((d) => parsePackageLpa(d.package))
              .filter((n): n is number => n !== null);
            return drivePkgs.length > 0 ? Math.max(...drivePkgs) : null;
          })();

    // Round-type 100% stacked rates
    const roundTypeMap = new Map<
      string,
      { type: string; evaluated: number; selected: number; hold: number; rejected: number }
    >();
    roundResults.forEach((rr) => {
      if (!driveIds.has(rr.driveId)) return;
      if (!studentMatchesFilter(rr.studentId)) return;
      const r = roundMap.get(rr.roundId);
      const type = r?.roundType || 'Other';
      let item = roundTypeMap.get(type);
      if (!item) {
        item = { type, evaluated: 0, selected: 0, hold: 0, rejected: 0 };
        roundTypeMap.set(type, item);
      }
      item.evaluated += 1;
      if (rr.result === 'SELECTED') item.selected += 1;
      else if (rr.result === 'HOLD') item.hold += 1;
      else item.rejected += 1;
    });
    const roundTypeStats = Array.from(roundTypeMap.values())
      .map((rt) => ({
        ...rt,
        passPct: rt.evaluated > 0 ? Number(((rt.selected / rt.evaluated) * 100).toFixed(1)) : 0,
        holdPct: rt.evaluated > 0 ? Number(((rt.hold / rt.evaluated) * 100).toFixed(1)) : 0,
        rejectPct: rt.evaluated > 0 ? Number(((rt.rejected / rt.evaluated) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.evaluated - a.evaluated);

    // Per-drive table & chart rows
    const driveRows = filteredDrives.map((d) => {
      const applied = driveAppCounts.get(d.id) || 0;
      const attended = attendedByDrive.get(d.id)?.size || 0;
      const selected = placedByDrive.get(d.id)?.size || 0;
      const placedCgpas = Array.from(placedByDrive.get(d.id) || [])
        .map((sid) => studentMap.get(sid)?.cgpa)
        .filter((n): n is number => typeof n === 'number' && !Number.isNaN(n));
      const avgPlacedCgpa =
        placedCgpas.length > 0
          ? placedCgpas.reduce((a, b) => a + b, 0) / placedCgpas.length
          : null;
      const pkgVal = parsePackageLpa(d.package);
      return {
        id: d.id,
        companyName: d.companyName,
        shortName: formatShortCompany(d.companyName, 14),
        jobRole: d.jobRole,
        driveDate: d.driveDate || '',
        status: d.status,
        packageLabel: d.package || '—',
        packageNum: pkgVal ?? -1,
        packageVal: pkgVal,
        applied,
        attended,
        selected,
        notAttended: Math.max(0, applied - attended),
        attendedNotSelected: Math.max(0, attended - selected),
        attendanceRate: applied > 0 ? (attended / applied) * 100 : 0,
        conversionRate: applied > 0 ? (selected / applied) * 100 : 0,
        offerYieldFromAttended: attended > 0 ? (selected / attended) * 100 : 0,
        avgPlacedCgpa,
      };
    });

    const outcomeSlices = [
      { label: 'Placed Offers', value: outcomePlaced, color: OUTCOME_COLORS['Placed Offers'] },
      { label: 'Active In-Progress', value: outcomeActive, color: OUTCOME_COLORS['Active In-Progress'] },
      { label: 'On HOLD', value: outcomeHold, color: OUTCOME_COLORS['On HOLD'] },
      { label: 'Eliminated / Rejected', value: outcomeRejected, color: OUTCOME_COLORS['Eliminated / Rejected'] },
      { label: 'Did Not Attend', value: outcomeNotAttended, color: OUTCOME_COLORS['Did Not Attend'] },
      { label: 'Ineligible', value: outcomeIneligible, color: OUTCOME_COLORS['Ineligible'] },
    ].filter((s) => s.value > 0);

    // Sort monthly trend & compute cumulative totals and yield %
    let cumApplied = 0;
    let cumAttended = 0;
    let cumSelected = 0;
    const monthlyTrend = Array.from(monthlyMap.values())
      .sort((a, b) => {
        if (a.month === 'Undated') return 1;
        if (b.month === 'Undated') return -1;
        return a.month.localeCompare(b.month);
      })
      .map((m) => {
        cumApplied += m.applied;
        cumAttended += m.attended;
        cumSelected += m.selected;
        const avgPkg = m.pkgCnt > 0 ? Number((m.pkgSum / m.pkgCnt).toFixed(2)) : 0;
        const yieldPct = m.applied > 0 ? Number(((m.selected / m.applied) * 100).toFixed(1)) : 0;
        const turnoutPct = m.applied > 0 ? Number(((m.attended / m.applied) * 100).toFixed(1)) : 0;
        return {
          ...m,
          label: formatMonthLabel(m.month),
          cumApplied,
          cumAttended,
          cumSelected,
          avgPkg,
          yieldPct,
          turnoutPct,
        };
      });

    // Chronological drive series (fallback for hero sparklines when < 2 distinct months exist)
    const chronologicalDrives = [...driveRows]
      .sort((a, b) => {
        if (!a.driveDate && b.driveDate) return 1;
        if (a.driveDate && !b.driveDate) return -1;
        return a.driveDate.localeCompare(b.driveDate);
      })
      .slice(-10);

    const branchList = Object.values(branchStats).sort((a, b) => b.applied - a.applied);

    return {
      filteredDrives,
      totalDrives: filteredDrives.length,
      activeDrives: filteredDrives.filter((d) => d.status === 'UPCOMING' || d.status === 'ONGOING').length,
      completedDrives: filteredDrives.filter((d) => d.status === 'COMPLETED').length,
      totalApplications,
      eligibleEntries,
      totalAttended,
      totalSelected,
      uniqueApplied: uniqueAppliedSet.size,
      uniqueAttended: uniqueAttendedSet.size,
      uniquePlaced: uniquePlacedSet.size,
      avgPackage,
      maxPackage,
      hasOfferPackages: offerPackages.length > 0,
      branchList,
      cgpaBuckets: cgpaBuckets.map((b) => ({
        ...b,
        yieldPct: b.applied > 0 ? Number(((b.selected / b.applied) * 100).toFixed(1)) : 0,
      })),
      heatmap,
      genderList: Object.values(genderStats).filter((g) => g.applied > 0 || g.selected > 0),
      pkgBuckets,
      roundTypeStats,
      outcomeSlices,
      outcomeTotal: outcomeSlices.reduce((s, x) => s + x.value, 0),
      monthlyTrend,
      chronologicalDrives,
      driveRows,
    };
  }, [
    drives,
    applications,
    placements,
    batchStudents,
    evaluations,
    roundResults,
    candidates,
    batchDriveMap,
    roundMap,
    studentMap,
    searchQuery,
    statusFilter,
    branchFilter,
    academicYearFilter,
    genderFilter,
    dateFrom,
    dateTo,
  ]);

  // Hero KPI Sparkline Series (prefer real monthly buckets; fall back to chronological drives when < 2 months)
  const heroTrends = useMemo(() => {
    const datedMonths = analytics.monthlyTrend.filter((m) => m.month !== 'Undated');
    const useMonthly = datedMonths.length >= 2;

    const drivesSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({ label: m.label, value: m.drives }))
      : analytics.chronologicalDrives.map((_, i) => ({
          label: `Drive #${i + 1}`,
          value: i + 1,
        }));

    const appliedSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({ label: m.label, value: m.applied }))
      : analytics.chronologicalDrives.map((d) => ({ label: d.shortName, value: d.applied }));

    const attendedSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({ label: m.label, value: m.attended }))
      : analytics.chronologicalDrives.map((d) => ({ label: d.shortName, value: d.attended }));

    const selectedSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({ label: m.label, value: m.selected }))
      : analytics.chronologicalDrives.map((d) => ({ label: d.shortName, value: d.selected }));

    const yieldSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({ label: m.label, value: m.yieldPct }))
      : analytics.chronologicalDrives.map((d) => ({
          label: d.shortName,
          value: Number(d.conversionRate.toFixed(1)),
        }));

    const pkgSeries: SparkPoint[] = useMonthly
      ? datedMonths
          .filter((m) => m.avgPkg > 0)
          .map((m) => ({ label: m.label, value: m.avgPkg }))
      : analytics.chronologicalDrives
          .filter((d) => d.packageVal !== null)
          .map((d) => ({ label: d.shortName, value: Number((d.packageVal || 0).toFixed(2)) }));

    return {
      drives: { series: drivesSeries, delta: computeTrendDelta(drivesSeries.map((p) => p.value)) },
      applied: { series: appliedSeries, delta: computeTrendDelta(appliedSeries.map((p) => p.value)) },
      attended: { series: attendedSeries, delta: computeTrendDelta(attendedSeries.map((p) => p.value)) },
      selected: { series: selectedSeries, delta: computeTrendDelta(selectedSeries.map((p) => p.value)) },
      yield: {
        series: yieldSeries,
        delta: computeTrendDelta(yieldSeries.map((p) => p.value), '%'),
      },
      pkg: {
        series: pkgSeries,
        delta: computeTrendDelta(pkgSeries.map((p) => p.value), ' LPA'),
      },
    };
  }, [analytics.monthlyTrend, analytics.chronologicalDrives]);

  // Global Funnel Stages: Total Applications -> Students Attended -> Final Selected
  const funnelStages: FunnelStage[] = useMemo(() => {
    const applied = funnelMode === 'entries' ? analytics.totalApplications : analytics.uniqueApplied;
    const attended = funnelMode === 'entries' ? analytics.totalAttended : analytics.uniqueAttended;
    const selected = funnelMode === 'entries' ? analytics.totalSelected : analytics.uniquePlaced;

    return [
      {
        id: 'global-applied',
        label: 'Total Applications',
        sublabel:
          funnelMode === 'entries'
            ? `${analytics.eligibleEntries.toLocaleString()} eligible`
            : `across ${analytics.totalDrives} drives`,
        count: applied,
        color: IRON_PALETTE.forest,
      },
      {
        id: 'global-attended',
        label: 'Students Attended',
        sublabel: 'Participated in rounds',
        count: attended,
        color: IRON_PALETTE.moss,
      },
      {
        id: 'global-selected',
        label: 'Final Selected',
        sublabel: funnelMode === 'entries' ? 'Total offers made' : 'Unique students placed',
        count: selected,
        color: IRON_PALETTE.bronze,
      },
    ];
  }, [analytics, funnelMode]);

  // Scatter / Bubble data: Package LPA vs Selection Yield %
  const scatterData = useMemo(() => {
    return analytics.driveRows
      .filter((d) => d.packageVal !== null && d.applied > 0)
      .map((d) => ({
        id: d.id,
        companyName: d.companyName,
        jobRole: d.jobRole,
        status: d.status,
        x: Number((d.packageVal || 0).toFixed(2)),
        y: Number(d.conversionRate.toFixed(1)),
        z: Math.max(1, d.applied),
        applied: d.applied,
        attended: d.attended,
        selected: d.selected,
        color: DRIVE_STATUS_COLORS[d.status],
      }));
  }, [analytics.driveRows]);

  // Radial Bar outcome data (reverse so highest ring sits cleanly on outside)
  const radialOutcomeData = useMemo(() => {
    const maxVal = Math.max(...analytics.outcomeSlices.map((s) => s.value), 1);
    return [...analytics.outcomeSlices]
      .reverse()
      .map((s) => ({
        name: s.label,
        value: s.value,
        pct: analytics.outcomeTotal > 0 ? Number(((s.value / analytics.outcomeTotal) * 100).toFixed(1)) : 0,
        fill: s.color,
        ratio: (s.value / maxVal) * 100,
      }));
  }, [analytics.outcomeSlices, analytics.outcomeTotal]);

  // Treemap branch data
  const branchTreemapData = useMemo(() => {
    const raw = analytics.branchList
      .map((b, idx) => ({
        name: b.branch,
        size:
          branchMetric === 'applied'
            ? b.applied
            : branchMetric === 'attended'
            ? b.attended
            : b.selected,
        applied: b.applied,
        attended: b.attended,
        selected: b.selected,
        color: getBranchColor(b.branch, idx),
      }))
      .filter((item) => item.size > 0);
    const total = raw.reduce((sum, x) => sum + x.size, 0);
    return {
      total,
      nodes: raw.map((item) => ({
        ...item,
        share: total > 0 ? (item.size / total) * 100 : 0,
      })),
    };
  }, [analytics.branchList, branchMetric]);

  // Radar chart comparing top 4 branches across 4 normalized dimensions (0-100)
  const radarData = useMemo(() => {
    const topBranches = analytics.branchList.slice(0, 4);
    const dims = [
      { key: 'turnout', label: 'Turnout %' },
      { key: 'eligibility', label: 'Eligibility %' },
      { key: 'yield', label: 'Selection Yield' },
      { key: 'cgpa', label: 'CGPA Index' },
    ] as const;

    const rows = dims.map((dim) => {
      const point: Record<string, string | number> = { metric: dim.label };
      topBranches.forEach((b) => {
        if (dim.key === 'turnout') {
          point[b.branch] = b.applied > 0 ? Number(((b.attended / b.applied) * 100).toFixed(1)) : 0;
        } else if (dim.key === 'eligibility') {
          point[b.branch] = b.applied > 0 ? Number(((b.eligible / b.applied) * 100).toFixed(1)) : 0;
        } else if (dim.key === 'yield') {
          // Scale selection yield gently so differences are crisp while displaying real % in tooltip
          point[b.branch] = b.applied > 0 ? Number(((b.selected / b.applied) * 100).toFixed(1)) : 0;
        } else {
          const avg = b.allCgpaCnt > 0 ? b.allCgpaSum / b.allCgpaCnt : 0;
          point[b.branch] = Number((avg * 10).toFixed(1));
        }
      });
      return point;
    });

    return { branches: topBranches, rows };
  }, [analytics.branchList]);

  // Drive comparison bar chart (top 8 drives)
  const comparisonDrives = useMemo(() => {
    const list = [...analytics.driveRows];
    list.sort((a, b) => {
      if (driveChartSort === 'selected') return b.selected - a.selected || b.applied - a.applied;
      if (driveChartSort === 'conversion') return b.conversionRate - a.conversionRate || b.selected - a.selected;
      return b.applied - a.applied || b.selected - a.selected;
    });
    return list.slice(0, 8);
  }, [analytics.driveRows, driveChartSort]);

  // Gender donut data
  const genderDonutData = useMemo(() => {
    return analytics.genderList
      .map((g) => ({
        name: g.label,
        value: genderMetric === 'applied' ? g.applied : g.selected,
        applied: g.applied,
        attended: g.attended,
        selected: g.selected,
        yieldPct: g.applied > 0 ? (g.selected / g.applied) * 100 : 0,
        color: GENDER_COLORS[g.label] || IRON_PALETTE.sage,
      }))
      .filter((d) => d.value > 0);
  }, [analytics.genderList, genderMetric]);

  const genderDonutTotal = useMemo(
    () => genderDonutData.reduce((s, x) => s + x.value, 0),
    [genderDonutData]
  );

  // Top 6 branches for Heatmap matrix
  const heatmapBranches = useMemo(
    () => analytics.branchList.slice(0, 7).map((b) => b.branch),
    [analytics.branchList]
  );

  const heatmapMaxYield = useMemo(() => {
    let max = 0;
    heatmapBranches.forEach((br) => {
      CGPA_BANDS.forEach((band) => {
        const cell = analytics.heatmap.get(`${br}||${band.short}`);
        if (cell && cell.applied > 0) {
          const r = (cell.selected / cell.applied) * 100;
          if (r > max) max = r;
        }
      });
    });
    return Math.max(max, 25);
  }, [heatmapBranches, analytics.heatmap]);

  // Sorted table rows
  const sortedDriveRows = useMemo(() => {
    const rows = [...analytics.driveRows];
    rows.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'companyName') cmp = a.companyName.localeCompare(b.companyName);
      else if (sortField === 'driveDate') cmp = a.driveDate.localeCompare(b.driveDate);
      else cmp = Number(a[sortField]) - Number(b[sortField]);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return rows;
  }, [analytics.driveRows, sortField, sortDir]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'companyName' ? 'asc' : 'desc');
    }
  };

  const handleExportCsv = () => {
    const escape = (val: string | number | null | undefined) => {
      const s = val === null || val === undefined ? '' : String(val);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = [
      'Company',
      'Job Role',
      'Drive Date',
      'Status',
      'Package',
      'Applications',
      'Students Attended',
      'Attendance %',
      'Final Selected',
      'Conversion %',
      'Avg Placed CGPA',
    ];

    const body = sortedDriveRows.map((r) => [
      r.companyName,
      r.jobRole,
      r.driveDate,
      r.status,
      r.packageLabel,
      r.applied,
      r.attended,
      r.attendanceRate.toFixed(1),
      r.selected,
      r.conversionRate.toFixed(1),
      r.avgPlacedCgpa !== null ? r.avgPlacedCgpa.toFixed(2) : '',
    ]);

    const csv = [
      headers.map(escape).join(','),
      ...body.map((row) => row.map(escape).join(',')),
    ].join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `IRON_Global_Analytics_${getIstCalendarDate()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const attendancePct =
    analytics.totalApplications > 0
      ? ((analytics.totalAttended / analytics.totalApplications) * 100).toFixed(1)
      : '0.0';
  const overallConversionNum =
    analytics.totalApplications > 0
      ? (analytics.totalSelected / analytics.totalApplications) * 100
      : 0;
  const attendedConversionPct =
    analytics.totalAttended > 0
      ? ((analytics.totalSelected / analytics.totalAttended) * 100).toFixed(1)
      : '0.0';

  const statusLegendList: DriveStatus[] = ['COMPLETED', 'ONGOING', 'UPCOMING', 'CANCELLED', 'DRAFT'];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DDE3DA] pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#395144] text-[#F0EBCE]">
              <Globe className="h-4.5 w-4.5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#395144]">
              Global Analytics
            </h1>
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525E54]">
            <span>Cross-drive placement intelligence</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{analytics.totalDrives} drives</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {analytics.totalApplications.toLocaleString()} applications
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {analytics.totalSelected.toLocaleString()} selected
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="iron-btn-secondary inline-flex h-9 items-center gap-1.5 px-3 text-xs whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset ({activeFilterCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={sortedDriveRows.length === 0}
            className="iron-btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Unified Filter Toolbar (collapsible on mobile so hero charts stay above the fold) */}
      <div className="iron-card p-3 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-[#395144]">
            <Filter className="h-3.5 w-3.5 text-[#4E6C50]" />
            <span>Filter scope</span>
            {activeFilterCount > 0 && (
              <span className="font-mono text-[#765B30] font-semibold">
                · {activeFilterCount} active
              </span>
            )}
          </div>
          <div className="hidden sm:flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#525E54]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-[2px] bg-[#395144]" /> Positive / Growth
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-[2px] bg-[#AA8B56]" /> Offers / Watch
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-[2px] bg-[#A65D57]" /> Drop / Falling
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((prev) => !prev)}
            className="sm:hidden inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#CBD4C7] bg-[#F6F7F4] px-2.5 text-[11.5px] font-semibold text-[#395144]"
          >
            <Filter className="h-3 w-3" />
            <span>{filtersOpen ? 'Hide filters' : 'Filters'}</span>
            {activeFilterCount > 0 && (
              <span className="font-mono text-[#765B30]">({activeFilterCount})</span>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6B776D]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company, role, location..."
              className="iron-input h-10 sm:h-9 w-full pl-8 pr-8 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#6B776D] hover:text-[#1F2B24]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | DriveStatus)}
            aria-label="Filter by drive status"
            className={`iron-input h-10 sm:h-9 px-2.5 text-xs ${filtersOpen ? 'block' : 'hidden sm:block'}`}
          >
            {DRIVE_STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st === 'ALL' ? 'All statuses' : st.charAt(0) + st.slice(1).toLowerCase()}
              </option>
            ))}
          </select>

          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            aria-label="Filter by branch"
            className={`iron-input h-10 sm:h-9 px-2.5 text-xs ${filtersOpen ? 'block' : 'hidden sm:block'}`}
          >
            <option value="ALL">All branches</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={academicYearFilter}
            onChange={(e) => setAcademicYearFilter(e.target.value)}
            aria-label="Filter by academic year"
            className={`iron-input h-10 sm:h-9 px-2.5 text-xs ${filtersOpen ? 'block' : 'hidden sm:block'}`}
          >
            <option value="ALL">All years</option>
            {yearOptions.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            aria-label="Filter by gender"
            className={`iron-input h-10 sm:h-9 px-2.5 text-xs ${filtersOpen ? 'block' : 'hidden sm:block'}`}
          >
            <option value="ALL">All genders</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
        </div>

        <div className={`flex-wrap items-center gap-2 pt-0.5 text-xs ${filtersOpen ? 'flex' : 'hidden sm:flex'}`}>
          <div className="flex items-center gap-1.5 text-[#525E54] w-full sm:w-auto">
            <Calendar className="h-3.5 w-3.5 text-[#4E6C50]" />
            <span>Drive date:</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 w-full sm:w-auto">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Drive date from"
              className="iron-input h-10 sm:h-8 px-2.5 text-xs font-mono min-w-0"
            />
            <span className="text-[#6B776D]">to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Drive date to"
              className="iron-input h-10 sm:h-8 px-2.5 text-xs font-mono min-w-0"
            />
          </div>
        </div>

        {/* Compact mobile color key */}
        <div className="flex sm:hidden flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#525E54] pt-0.5 border-t border-[#EEF1EC]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-[#395144]" /> Growth
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-[#AA8B56]" /> Offers
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-[#A65D57]" /> Drop
          </span>
        </div>
      </div>

      {/* Empty Filtered State */}
      {analytics.totalDrives === 0 ? (
        <div className="iron-card flex flex-col items-center justify-center py-16 px-4 text-center">
          <Globe className="h-8 w-8 text-[#9FAEA0]" />
          <h2 className="mt-3 text-sm font-bold text-[#1F2B24]">
            No drives match the current filters
          </h2>
          <p className="mt-1 max-w-sm text-xs text-[#525E54]">
            Adjust or reset your status, date range, or search filters to view global placement analytics.
          </p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="iron-btn-primary mt-4 h-9 px-4 text-xs"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Hero Strip: 6 Interactive KPI Trend Cards (2×3 on mobile, 3×2 on tablet, 6-col on xl) */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3">
            <HeroMetricCard
              title="Total Drives"
              value={analytics.totalDrives.toString()}
              metaText={`${analytics.activeDrives} active · ${analytics.completedDrives} done`}
              delta={heroTrends.drives.delta}
              variant="area"
              series={heroTrends.drives.series}
              accentColor={IRON_PALETTE.forest}
            />

            <HeroMetricCard
              title="Total Applications"
              value={analytics.totalApplications.toLocaleString()}
              metaText={`${analytics.uniqueApplied.toLocaleString()} unique · ${analytics.eligibleEntries.toLocaleString()} elig.`}
              delta={heroTrends.applied.delta}
              variant="area"
              series={heroTrends.applied.series}
              accentColor={IRON_PALETTE.sage}
            />

            <HeroMetricCard
              title="Students Attended"
              value={analytics.totalAttended.toLocaleString()}
              metaText={`${attendancePct}% turnout · ${analytics.uniqueAttended.toLocaleString()} unique`}
              delta={heroTrends.attended.delta}
              variant="bar"
              series={heroTrends.attended.series}
              accentColor={IRON_PALETTE.moss}
            />

            <HeroMetricCard
              title="Final Selected"
              value={analytics.totalSelected.toLocaleString()}
              metaText={`${analytics.uniquePlaced.toLocaleString()} unique placed`}
              delta={heroTrends.selected.delta}
              variant="line"
              series={heroTrends.selected.series}
              accentColor={IRON_PALETTE.bronze}
            />

            <HeroMetricCard
              title="Selection Yield"
              value={overallConversionNum.toFixed(1)}
              unit="%"
              metaText={`${attendedConversionPct}% of attended`}
              delta={heroTrends.yield.delta}
              variant="gauge"
              gaugePct={overallConversionNum}
              gaugeLabel={`${overallConversionNum.toFixed(1)}%`}
            />

            <HeroMetricCard
              title={analytics.hasOfferPackages ? 'Avg Offer Package' : 'Avg Drive Package'}
              value={analytics.avgPackage !== null ? analytics.avgPackage.toFixed(1) : '—'}
              unit={analytics.avgPackage !== null ? 'LPA' : undefined}
              metaText={
                analytics.maxPackage !== null
                  ? `Max: ${analytics.maxPackage.toFixed(1)} LPA`
                  : 'No LPA listed'
              }
              delta={heroTrends.pkg.delta}
              variant="line"
              series={heroTrends.pkg.series}
              accentColor={IRON_PALETTE.burnishedGold}
              valueFormatter={(v) => `${v.toFixed(1)} LPA`}
            />
          </div>

          {/* Row 1: Tapered Global Funnel + Package vs Yield Bubble Scatter Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Global Conversion Funnel */}
            <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 justify-between gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <Layers className="h-4 w-4 text-[#4E6C50]" />
                    <span>Global Recruitment Funnel</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Applications across all drives, students who attended rounds, and final selections.
                  </p>
                </div>

                <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => setFunnelMode('entries')}
                    className={`rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                      funnelMode === 'entries'
                        ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                        : 'text-[#525E54] hover:text-[#1F2B24]'
                    }`}
                  >
                    All entries
                  </button>
                  <button
                    type="button"
                    onClick={() => setFunnelMode('unique')}
                    className={`rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                      funnelMode === 'unique'
                        ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                        : 'text-[#525E54] hover:text-[#1F2B24]'
                    }`}
                  >
                    Unique students
                  </button>
                </div>
              </div>

              <div className="my-auto py-1">
                <ConversionFunnel
                  stages={funnelStages}
                  emptyMessage="No applications recorded in the selected filter range."
                />
              </div>
            </div>

            {/* Bubble Scatter Chart: Package LPA vs Selection Yield % */}
            <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <Compass className="h-4 w-4 text-[#AA8B56]" />
                    <span>Package vs. Selection Yield Matrix</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Bubble size = applications · click any bubble to open drive analytics.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#525E54]">
                {statusLegendList.map((st) => (
                  <span key={st} className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: DRIVE_STATUS_COLORS[st] }}
                    />
                    {st.charAt(0) + st.slice(1).toLowerCase()}
                  </span>
                ))}
              </div>

              {scatterData.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-16 text-xs text-[#525E54]">
                  Add package values (LPA) to drives with applications to plot this matrix.
                </div>
              ) : (
                <div className="h-[215px] sm:h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 12, right: 16, bottom: 18, left: 0 }}>
                      <CartesianGrid stroke="#EEF1EC" strokeDasharray="3 3" />
                      <XAxis
                        type="number"
                        dataKey="x"
                        name="Package"
                        unit=" LPA"
                        tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                        stroke="#DDE3DA"
                        label={{
                          value: 'Package (LPA)',
                          position: 'insideBottom',
                          offset: -10,
                          fill: '#525E54',
                          fontSize: 10,
                        }}
                      />
                      <YAxis
                        type="number"
                        dataKey="y"
                        name="Yield"
                        unit="%"
                        tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                        stroke="#DDE3DA"
                        width={42}
                      />
                      <ZAxis type="number" dataKey="z" range={[70, 560]} name="Applications" />
                      <Tooltip
                        cursor={{ stroke: '#C3CEC0', strokeDasharray: '3 3' }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const d = payload[0]?.payload as (typeof scatterData)[number];
                          return (
                            <IronTooltipBox
                              title={d.companyName}
                              subtitle={`${d.jobRole} · ${d.status.charAt(0) + d.status.slice(1).toLowerCase()}`}
                              rows={[
                                { label: 'Package', value: `${d.x.toFixed(1)} LPA`, color: IRON_PALETTE.bronze },
                                { label: 'Applied', value: d.applied.toLocaleString(), color: IRON_PALETTE.softSage },
                                { label: 'Attended', value: d.attended.toLocaleString(), color: IRON_PALETTE.moss },
                                { label: 'Selected', value: d.selected.toLocaleString(), color: IRON_PALETTE.forest },
                                { label: 'Yield %', value: `${d.y.toFixed(1)}%` },
                              ]}
                            />
                          );
                        }}
                      />
                      <Scatter
                        data={scatterData}
                        onClick={(node) => {
                          const driveId = (node as unknown as { id?: string })?.id;
                          if (driveId) onNavigateToDrive(driveId);
                        }}
                        className="cursor-pointer"
                      >
                        {scatterData.map((entry) => (
                          <Cell
                            key={entry.id}
                            fill={entry.color}
                            fillOpacity={0.82}
                            stroke="#FFFFFF"
                            strokeWidth={1.5}
                          />
                        ))}
                      </Scatter>
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Monthly Recruitment Momentum (Area+Bar+Line Combo) + Outcome Radial Rings */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Monthly Momentum ComposedChart */}
            <div className="lg:col-span-7 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <TrendingUp className="h-4 w-4 text-[#4E6C50]" />
                    <span>Monthly Recruitment Momentum</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    {momentumMode === 'volume'
                      ? 'Applications (area), attendance (bars), and offers (line) over time.'
                      : momentumMode === 'cumulative'
                      ? 'Running cumulative growth across applications, attendance, and selections.'
                      : 'Monthly turnout % and selection yield % trajectory.'}
                  </p>
                </div>

                <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs shrink-0">
                  {(
                    [
                      { id: 'volume', label: 'Volume' },
                      { id: 'cumulative', label: 'Cumulative' },
                      { id: 'yield', label: 'Yield %' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMomentumMode(opt.id)}
                      className={`rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                        momentumMode === opt.id
                          ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                          : 'text-[#525E54] hover:text-[#1F2B24]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {analytics.monthlyTrend.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-16 text-xs text-[#525E54]">
                  No dated drives available yet.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E54]">
                    {momentumMode === 'yield' ? (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4E6C50]" /> Turnout %
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> Selection Yield %
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#9EB3A0]" /> Applied
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4E6C50]" /> Attended
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> Selected
                        </span>
                      </>
                    )}
                  </div>

                  <div className="h-[215px] sm:h-[250px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={analytics.monthlyTrend}
                        margin={{ top: 10, right: 16, left: -8, bottom: 4 }}
                      >
                        <defs>
                          <linearGradient id="appliedAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={IRON_PALETTE.softSage} stopOpacity={0.42} />
                            <stop offset="100%" stopColor={IRON_PALETTE.softSage} stopOpacity={0.04} />
                          </linearGradient>
                          <linearGradient id="cumAppliedGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={IRON_PALETTE.forest} stopOpacity={0.22} />
                            <stop offset="100%" stopColor={IRON_PALETTE.forest} stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#EEF1EC" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: '#525E54', fontSize: 10.5 }}
                          stroke="#DDE3DA"
                        />
                        <YAxis
                          tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                          stroke="none"
                          unit={momentumMode === 'yield' ? '%' : ''}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const m = payload[0]?.payload as (typeof analytics.monthlyTrend)[number];
                            if (momentumMode === 'volume') {
                              return (
                                <IronTooltipBox
                                  title={m.label}
                                  subtitle={`${m.drives} ${m.drives === 1 ? 'drive' : 'drives'}`}
                                  rows={[
                                    { label: 'Applied', value: m.applied.toLocaleString(), color: IRON_PALETTE.softSage },
                                    { label: 'Attended', value: m.attended.toLocaleString(), color: IRON_PALETTE.moss },
                                    { label: 'Selected', value: m.selected.toLocaleString(), color: IRON_PALETTE.bronze },
                                    { label: 'Yield %', value: `${m.yieldPct}%` },
                                  ]}
                                />
                              );
                            }
                            if (momentumMode === 'cumulative') {
                              return (
                                <IronTooltipBox
                                  title={`Through ${m.label}`}
                                  rows={[
                                    { label: 'Cum. Applied', value: m.cumApplied.toLocaleString(), color: IRON_PALETTE.softSage },
                                    { label: 'Cum. Attended', value: m.cumAttended.toLocaleString(), color: IRON_PALETTE.moss },
                                    { label: 'Cum. Selected', value: m.cumSelected.toLocaleString(), color: IRON_PALETTE.bronze },
                                  ]}
                                />
                              );
                            }
                            return (
                              <IronTooltipBox
                                title={m.label}
                                subtitle={`${m.applied} applied · ${m.selected} selected`}
                                rows={[
                                  { label: 'Turnout %', value: `${m.turnoutPct}%`, color: IRON_PALETTE.moss },
                                  { label: 'Selection Yield %', value: `${m.yieldPct}%`, color: IRON_PALETTE.bronze },
                                ]}
                              />
                            );
                          }}
                        />

                        {momentumMode === 'volume' && (
                          <>
                            <Area
                              type="monotone"
                              dataKey="applied"
                              stroke={IRON_PALETTE.softSage}
                              strokeWidth={2}
                              fill="url(#appliedAreaGrad)"
                              name="Applied"
                            />
                            <Bar
                              dataKey="attended"
                              fill={IRON_PALETTE.moss}
                              radius={[4, 4, 0, 0]}
                              barSize={20}
                              name="Attended"
                            />
                            <Line
                              type="monotone"
                              dataKey="selected"
                              stroke={IRON_PALETTE.bronze}
                              strokeWidth={2.5}
                              dot={{ r: 4, fill: IRON_PALETTE.bronze, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                              activeDot={{ r: 6 }}
                              name="Selected"
                            />
                          </>
                        )}

                        {momentumMode === 'cumulative' && (
                          <>
                            <Area
                              type="monotone"
                              dataKey="cumApplied"
                              stroke={IRON_PALETTE.forest}
                              strokeWidth={2}
                              fill="url(#cumAppliedGrad)"
                              name="Cum. Applied"
                            />
                            <Line
                              type="monotone"
                              dataKey="cumAttended"
                              stroke={IRON_PALETTE.moss}
                              strokeWidth={2.2}
                              dot={{ r: 3.5, fill: IRON_PALETTE.moss }}
                              name="Cum. Attended"
                            />
                            <Line
                              type="monotone"
                              dataKey="cumSelected"
                              stroke={IRON_PALETTE.bronze}
                              strokeWidth={2.5}
                              dot={{ r: 4, fill: IRON_PALETTE.bronze }}
                              name="Cum. Selected"
                            />
                          </>
                        )}

                        {momentumMode === 'yield' && (
                          <>
                            <Area
                              type="monotone"
                              dataKey="turnoutPct"
                              stroke={IRON_PALETTE.moss}
                              strokeWidth={2.2}
                              fill="url(#appliedAreaGrad)"
                              name="Turnout %"
                            />
                            <Line
                              type="monotone"
                              dataKey="yieldPct"
                              stroke={IRON_PALETTE.bronze}
                              strokeWidth={2.5}
                              dot={{ r: 4, fill: IRON_PALETTE.bronze, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                              name="Selection Yield %"
                            />
                          </>
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </div>

            {/* Overall Outcome Concentric Radial Bar Chart */}
            <div className="lg:col-span-5 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <Activity className="h-4 w-4 text-[#4E6C50]" />
                  <span>Outcome Rings Breakdown</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Concentric radial distribution of all {analytics.outcomeTotal.toLocaleString()} application entries.
                </p>
              </div>

              {radialOutcomeData.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-16 text-xs text-[#525E54]">
                  No application entries in scope.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-[195px_1fr] items-center gap-3 my-auto">
                  <div className="h-[225px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadialBarChart
                        cx="50%"
                        cy="50%"
                        innerRadius="24%"
                        outerRadius="96%"
                        barSize={12}
                        data={radialOutcomeData}
                        startAngle={90}
                        endAngle={-240}
                      >
                        <RadialBar
                          dataKey="value"
                          cornerRadius={6}
                          background={{ fill: '#F1F4EF' }}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0]?.payload as (typeof radialOutcomeData)[number];
                            return (
                              <IronTooltipBox
                                title={d.name}
                                rows={[
                                  { label: 'Entries', value: d.value.toLocaleString(), color: d.fill },
                                  { label: 'Share', value: `${d.pct.toFixed(1)}%` },
                                ]}
                              />
                            );
                          }}
                        />
                      </RadialBarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {analytics.outcomeSlices.map((slice) => {
                      const pct = ((slice.value / Math.max(1, analytics.outcomeTotal)) * 100).toFixed(1);
                      return (
                        <div
                          key={slice.label}
                          className="flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-[#F9FAF7] transition-colors"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 rounded-[3px] shrink-0"
                              style={{ backgroundColor: slice.color }}
                            />
                            <span className="truncate text-[#1F2B24]">{slice.label}</span>
                          </span>
                          <span className="flex items-center gap-2 font-mono tabular-nums text-[#525E54] shrink-0">
                            <span className="font-semibold text-[#1F2B24]">
                              {slice.value.toLocaleString()}
                            </span>
                            <span className="w-10 text-right text-[10.5px] text-[#6B776D]">
                              {pct}%
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Branch Share Treemap + Branch Readiness Radar */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Branch Treemap */}
            <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <LayoutGrid className="h-4 w-4 text-[#4E6C50]" />
                    <span>Branch Share Treemap</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Proportional area sized by department {branchMetric} volume.
                  </p>
                </div>

                <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs shrink-0">
                  {(['applied', 'attended', 'selected'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBranchMetric(m)}
                      className={`rounded-md px-2.5 py-1 font-medium capitalize whitespace-nowrap transition-colors ${
                        branchMetric === m
                          ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                          : 'text-[#525E54] hover:text-[#1F2B24]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {branchTreemapData.nodes.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-16 text-xs text-[#525E54]">
                  No branch records for {branchMetric}.
                </div>
              ) : (
                <div className="h-[220px] sm:h-[255px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <Treemap
                      data={branchTreemapData.nodes}
                      dataKey="size"
                      nameKey="name"
                      aspectRatio={4 / 3}
                      stroke="#FFFFFF"
                      isAnimationActive={false}
                      content={<BranchTreemapCell />}
                    >
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0]?.payload as (typeof branchTreemapData.nodes)[number];
                          if (!item || !item.name) return null;
                          return (
                            <IronTooltipBox
                              title={item.name}
                              subtitle={`${item.share.toFixed(1)}% of ${branchMetric}`}
                              rows={[
                                { label: 'Applied', value: item.applied.toLocaleString(), color: IRON_PALETTE.softSage },
                                { label: 'Attended', value: item.attended.toLocaleString(), color: IRON_PALETTE.moss },
                                { label: 'Selected', value: item.selected.toLocaleString(), color: IRON_PALETTE.bronze },
                              ]}
                            />
                          );
                        }}
                      />
                    </Treemap>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Branch Multi-Metric Radar Chart */}
            <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <RadarIcon className="h-4 w-4 text-[#AA8B56]" />
                  <span>Branch Performance Radar</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Multi-axis comparison of top {radarData.branches.length} branches across turnout, eligibility, yield, and CGPA index (CGPA × 10).
                </p>
              </div>

              {radarData.branches.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-16 text-xs text-[#525E54]">
                  Not enough branch data to plot radar axes.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E54]">
                    {radarData.branches.map((b, idx) => (
                      <span key={b.branch} className="inline-flex items-center gap-1.5 font-medium">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: getBranchColor(b.branch, idx) }}
                        />
                        {b.branch}
                      </span>
                    ))}
                  </div>
                  <div className="h-[215px] sm:h-[235px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart cx="50%" cy="52%" outerRadius="74%" data={radarData.rows}>
                        <PolarGrid stroke="#DDE3DA" />
                        <PolarAngleAxis
                          dataKey="metric"
                          tick={{ fill: '#525E54', fontSize: 10.5, fontWeight: 500 }}
                        />
                        <PolarRadiusAxis
                          angle={30}
                          domain={[0, 100]}
                          tick={{ fill: '#8C968D', fontSize: 9 }}
                          axisLine={false}
                        />
                        <Tooltip
                          content={({ active, payload, label }) => {
                            if (!active || !payload?.length) return null;
                            return (
                              <IronTooltipBox
                                title={String(label)}
                                subtitle={label === 'CGPA Index' ? 'Shown as avg CGPA × 10' : 'Rate out of 100%'}
                                rows={payload.map((entry) => ({
                                  label: String(entry.name),
                                  value:
                                    label === 'CGPA Index'
                                      ? `${(Number(entry.value) / 10).toFixed(2)} CGPA`
                                      : `${Number(entry.value).toFixed(1)}%`,
                                  color: entry.color,
                                }))}
                              />
                            );
                          }}
                        />
                        {radarData.branches.map((b, idx) => {
                          const col = getBranchColor(b.branch, idx);
                          return (
                            <Radar
                              key={b.branch}
                              name={b.branch}
                              dataKey={b.branch}
                              stroke={col}
                              strokeWidth={2}
                              fill={col}
                              fillOpacity={0.14}
                            />
                          );
                        })}
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Row 4: Drive Comparison BarChart (Grouped / Stacked) + Package LPA Combo Histogram */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Drive Comparison */}
            <div className="lg:col-span-7 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <BarChart3 className="h-4 w-4 text-[#4E6C50]" />
                    <span>Drive Comparison</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Top {comparisonDrives.length} drives · click any bar to open drive analytics.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDriveChartLayout('grouped')}
                      className={`rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                        driveChartLayout === 'grouped'
                          ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                          : 'text-[#525E54]'
                      }`}
                    >
                      Grouped
                    </button>
                    <button
                      type="button"
                      onClick={() => setDriveChartLayout('stacked')}
                      className={`rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                        driveChartLayout === 'stacked'
                          ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                          : 'text-[#525E54]'
                      }`}
                    >
                      Stacked
                    </button>
                  </div>

                  <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'applied', label: 'Applied' },
                        { id: 'selected', label: 'Selected' },
                        { id: 'conversion', label: 'Yield %' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDriveChartSort(opt.id)}
                        className={`rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                          driveChartSort === opt.id
                            ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                            : 'text-[#525E54]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E54]">
                {driveChartLayout === 'grouped' ? (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#9EB3A0]" /> Applied
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4E6C50]" /> Attended
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> Selected
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> Selected
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4E6C50]" /> Attended (Not Selected)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#CBD5C9]" /> Did Not Attend
                    </span>
                  </>
                )}
              </div>

              <div className="h-[225px] sm:h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparisonDrives}
                    margin={{ top: 8, right: 12, left: -12, bottom: 20 }}
                    barGap={3}
                  >
                    <CartesianGrid stroke="#EEF1EC" vertical={false} />
                    <XAxis
                      dataKey="shortName"
                      tick={{ fill: '#525E54', fontSize: 10 }}
                      stroke="#DDE3DA"
                      interval={0}
                      angle={-18}
                      textAnchor="end"
                      height={44}
                    />
                    <YAxis
                      tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                      stroke="none"
                    />
                    <Tooltip
                      cursor={{ fill: '#F6F7F4' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0]?.payload as (typeof comparisonDrives)[number];
                        return (
                          <IronTooltipBox
                            title={d.companyName}
                            subtitle={`${d.jobRole} · ${d.packageLabel}`}
                            rows={[
                              { label: 'Applied', value: d.applied.toLocaleString(), color: IRON_PALETTE.softSage },
                              { label: 'Attended', value: d.attended.toLocaleString(), color: IRON_PALETTE.moss },
                              { label: 'Selected', value: d.selected.toLocaleString(), color: IRON_PALETTE.bronze },
                              { label: 'Yield %', value: `${d.conversionRate.toFixed(1)}%` },
                            ]}
                          />
                        );
                      }}
                    />
                    {driveChartLayout === 'grouped' ? (
                      <>
                        <Bar
                          dataKey="applied"
                          fill={IRON_PALETTE.softSage}
                          radius={[3, 3, 0, 0]}
                          className="cursor-pointer"
                          onClick={(bar) => {
                            const id = (bar as unknown as { id?: string })?.id;
                            if (id) onNavigateToDrive(id);
                          }}
                        />
                        <Bar
                          dataKey="attended"
                          fill={IRON_PALETTE.moss}
                          radius={[3, 3, 0, 0]}
                          className="cursor-pointer"
                          onClick={(bar) => {
                            const id = (bar as unknown as { id?: string })?.id;
                            if (id) onNavigateToDrive(id);
                          }}
                        />
                        <Bar
                          dataKey="selected"
                          fill={IRON_PALETTE.bronze}
                          radius={[3, 3, 0, 0]}
                          className="cursor-pointer"
                          onClick={(bar) => {
                            const id = (bar as unknown as { id?: string })?.id;
                            if (id) onNavigateToDrive(id);
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <Bar
                          dataKey="selected"
                          stackId="a"
                          fill={IRON_PALETTE.bronze}
                          className="cursor-pointer"
                          onClick={(bar) => {
                            const id = (bar as unknown as { id?: string })?.id;
                            if (id) onNavigateToDrive(id);
                          }}
                        />
                        <Bar
                          dataKey="attendedNotSelected"
                          stackId="a"
                          fill={IRON_PALETTE.moss}
                          className="cursor-pointer"
                          onClick={(bar) => {
                            const id = (bar as unknown as { id?: string })?.id;
                            if (id) onNavigateToDrive(id);
                          }}
                        />
                        <Bar
                          dataKey="notAttended"
                          stackId="a"
                          fill={IRON_PALETTE.mist}
                          radius={[3, 3, 0, 0]}
                          className="cursor-pointer"
                          onClick={(bar) => {
                            const id = (bar as unknown as { id?: string })?.id;
                            if (id) onNavigateToDrive(id);
                          }}
                        />
                      </>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Package (LPA) Pareto Histogram */}
            <div className="lg:col-span-5 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <Briefcase className="h-4 w-4 text-[#AA8B56]" />
                  <span>Package (LPA) Distribution &amp; Pareto</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Drives and offers per bracket with cumulative offer share curve.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E54]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4E6C50]" /> Drives
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> Offers
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3.5 bg-[#395144]" /> Cum. Offer %
                </span>
              </div>

              <div className="h-[215px] sm:h-[250px] w-full my-auto">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={analytics.pkgBuckets}
                    margin={{ top: 10, right: 6, left: -16, bottom: 10 }}
                  >
                    <CartesianGrid stroke="#EEF1EC" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#525E54', fontSize: 9.5 }}
                      stroke="#DDE3DA"
                      interval={0}
                      angle={-14}
                      textAnchor="end"
                      height={36}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                      stroke="none"
                      allowDecimals={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 100]}
                      unit="%"
                      tick={{ fill: '#395144', fontSize: 9.5, fontFamily: 'IBM Plex Mono, monospace' }}
                      stroke="none"
                      width={38}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const b = payload[0]?.payload as (typeof analytics.pkgBuckets)[number];
                        return (
                          <IronTooltipBox
                            title={b.label}
                            rows={[
                              { label: 'Drives', value: b.drives.toString(), color: IRON_PALETTE.moss },
                              { label: 'Offers', value: b.offers.toString(), color: IRON_PALETTE.bronze },
                              { label: 'Cum. Offers', value: `${b.cumOfferPct}%`, color: IRON_PALETTE.forest },
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="drives"
                      fill={IRON_PALETTE.moss}
                      radius={[3, 3, 0, 0]}
                      barSize={16}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="offers"
                      fill={IRON_PALETTE.bronze}
                      radius={[3, 3, 0, 0]}
                      barSize={16}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumOfferPct"
                      stroke={IRON_PALETTE.forest}
                      strokeWidth={2}
                      strokeDasharray="4 3"
                      dot={{ r: 3, fill: IRON_PALETTE.forest }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Row 5: Round-Type 100% Stacked Outcome Bar + Academic CGPA Dual-Axis Curve */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Round-Type 100% Stacked Bar */}
            <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <Users className="h-4 w-4 text-[#4E6C50]" />
                  <span>Round-Type Outcomes (100% Stacked)</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Exact cleared, on-hold, and rejected share across finalized round evaluations.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E54]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#395144]" /> Cleared
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> On HOLD
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#A65D57]" /> Rejected
                </span>
              </div>

              {analytics.roundTypeStats.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-14 text-xs text-[#525E54]">
                  No finalized round evaluations recorded yet for the selected drives.
                </div>
              ) : (
                <div
                  className="w-full my-auto"
                  style={{ height: `${Math.max(190, analytics.roundTypeStats.length * 44)}px` }}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      layout="vertical"
                      data={analytics.roundTypeStats}
                      margin={{ top: 4, right: 16, left: 6, bottom: 4 }}
                      barSize={20}
                    >
                      <CartesianGrid stroke="#EEF1EC" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        unit="%"
                        tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                        stroke="#DDE3DA"
                      />
                      <YAxis
                        type="category"
                        dataKey="type"
                        width={108}
                        tick={{ fill: '#1F2B24', fontSize: 10.5, fontWeight: 600 }}
                        stroke="none"
                      />
                      <Tooltip
                        cursor={{ fill: '#F6F7F4' }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const rt = payload[0]?.payload as (typeof analytics.roundTypeStats)[number];
                          return (
                            <IronTooltipBox
                              title={rt.type}
                              subtitle={`${rt.evaluated.toLocaleString()} evaluated`}
                              rows={[
                                { label: 'Cleared', value: `${rt.selected} (${rt.passPct}%)`, color: IRON_PALETTE.forest },
                                { label: 'On HOLD', value: `${rt.hold} (${rt.holdPct}%)`, color: IRON_PALETTE.bronze },
                                { label: 'Rejected', value: `${rt.rejected} (${rt.rejectPct}%)`, color: IRON_PALETTE.terracotta },
                              ]}
                            />
                          );
                        }}
                      />
                      <Bar dataKey="passPct" stackId="rt" fill={IRON_PALETTE.forest} radius={[3, 0, 0, 3]} />
                      <Bar dataKey="holdPct" stackId="rt" fill={IRON_PALETTE.bronze} />
                      <Bar dataKey="rejectPct" stackId="rt" fill={IRON_PALETTE.terracotta} radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Academic CGPA Dual-Axis Combo */}
            <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <GraduationCap className="h-4 w-4 text-[#4E6C50]" />
                  <span>Academic Performance (CGPA) Curve</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Volume of applicants &amp; attendees overlaid with selection yield % curve.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E54]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#9EB3A0]" /> Applied
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4E6C50]" /> Attended
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> Selected
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3.5 bg-[#8B4742]" /> Yield %
                </span>
              </div>

              <div className="h-[215px] sm:h-[235px] w-full my-auto">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={analytics.cgpaBuckets}
                    margin={{ top: 10, right: 6, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid stroke="#EEF1EC" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#1F2B24', fontSize: 10.5, fontFamily: 'IBM Plex Mono, monospace' }}
                      stroke="#DDE3DA"
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                      stroke="none"
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      unit="%"
                      tick={{ fill: '#8B4742', fontSize: 9.5, fontFamily: 'IBM Plex Mono, monospace' }}
                      stroke="none"
                      width={38}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const b = payload[0]?.payload as (typeof analytics.cgpaBuckets)[number];
                        return (
                          <IronTooltipBox
                            title={`CGPA ${b.label}`}
                            rows={[
                              { label: 'Applied', value: b.applied.toLocaleString(), color: IRON_PALETTE.softSage },
                              { label: 'Attended', value: b.attended.toLocaleString(), color: IRON_PALETTE.moss },
                              { label: 'Selected', value: b.selected.toLocaleString(), color: IRON_PALETTE.bronze },
                              { label: 'Selection Yield', value: `${b.yieldPct}%`, color: IRON_PALETTE.deepClay },
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar yAxisId="left" dataKey="applied" fill={IRON_PALETTE.softSage} radius={[3, 3, 0, 0]} barSize={16} />
                    <Bar yAxisId="left" dataKey="attended" fill={IRON_PALETTE.moss} radius={[3, 3, 0, 0]} barSize={16} />
                    <Bar yAxisId="left" dataKey="selected" fill={IRON_PALETTE.bronze} radius={[3, 3, 0, 0]} barSize={16} />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="yieldPct"
                      stroke={IRON_PALETTE.deepClay}
                      strokeWidth={2.2}
                      dot={{ r: 3.5, fill: IRON_PALETTE.deepClay, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Row 6: Branch × CGPA Selection Yield Heatmap + Gender Participation Donut */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Heatmap Matrix */}
            <div className="lg:col-span-7 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <Grid3x3 className="h-4 w-4 text-[#4E6C50]" />
                    <span>Branch × CGPA Selection Yield Heatmap</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Hover any cell to inspect exact selection conversion by department and CGPA band.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[#525E54]">
                  <span>0%</span>
                  <span className="h-3 w-4 rounded-[2px] bg-[#F5EAE8] border border-[#E8D5D2]" />
                  <span className="h-3 w-4 rounded-[2px] bg-[#EEF1EC]" />
                  <span className="h-3 w-4 rounded-[2px] bg-[#D2DFD1]" />
                  <span className="h-3 w-4 rounded-[2px] bg-[#8AA48C]" />
                  <span className="h-3 w-4 rounded-[2px] bg-[#4E6C50]" />
                  <span className="h-3 w-4 rounded-[2px] bg-[#395144]" />
                  <span>Peak</span>
                </div>
              </div>

              {heatmapBranches.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-14 text-xs text-[#525E54]">
                  No CGPA and branch intersections available.
                </div>
              ) : (
                <div className="space-y-3 my-auto">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[420px] border-separate border-spacing-1 text-[11px]">
                      <thead>
                        <tr>
                          <th className="text-left font-semibold text-[#525E54] pr-2 pb-1 w-24">
                            Branch
                          </th>
                          {CGPA_BANDS.map((band) => (
                            <th
                              key={band.short}
                              className="text-center font-mono font-semibold text-[#525E54] pb-1"
                            >
                              {band.short}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {heatmapBranches.map((br) => (
                          <tr key={br}>
                            <td className="font-semibold text-[#1F2B24] pr-2 truncate max-w-[100px]">
                              {br}
                            </td>
                            {CGPA_BANDS.map((band) => {
                              const cell = analytics.heatmap.get(`${br}||${band.short}`) || {
                                applied: 0,
                                attended: 0,
                                selected: 0,
                              };
                              const hasData = cell.applied > 0;
                              const rate = hasData ? (cell.selected / cell.applied) * 100 : 0;
                              const ratio = hasData ? rate / heatmapMaxYield : 0;
                              const style = getHeatmapStyle(ratio, hasData);
                              const isActive =
                                hoveredHeatCell?.branch === br &&
                                hoveredHeatCell?.band === band.short;

                              return (
                                <td key={band.short} className="p-0">
                                  <div
                                    onMouseEnter={() =>
                                      setHoveredHeatCell({
                                        branch: br,
                                        band: band.label,
                                        applied: cell.applied,
                                        attended: cell.attended,
                                        selected: cell.selected,
                                        rate,
                                      })
                                    }
                                    onMouseLeave={() => setHoveredHeatCell(null)}
                                    className={`flex h-9 flex-col items-center justify-center rounded-md border font-mono tabular-nums transition-transform duration-150 cursor-default ${
                                      isActive ? 'ring-2 ring-[#395144] scale-[1.03]' : ''
                                    }`}
                                    style={{
                                      backgroundColor: style.bg,
                                      color: style.text,
                                      borderColor: style.border,
                                    }}
                                  >
                                    {hasData ? (
                                      <>
                                        <span className="text-[11px] font-bold leading-none">
                                          {rate.toFixed(0)}%
                                        </span>
                                        <span className="text-[9px] opacity-80 leading-tight">
                                          {cell.selected}/{cell.applied}
                                        </span>
                                      </>
                                    ) : (
                                      <span className="text-[10px]">—</span>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="border-t border-[#DDE3DA] pt-2 text-[11px] text-[#525E54] flex flex-wrap items-center justify-between gap-2 min-h-[24px]">
                    {hoveredHeatCell ? (
                      <>
                        <span className="font-semibold text-[#1F2B24]">
                          {hoveredHeatCell.branch} · CGPA {hoveredHeatCell.band}
                        </span>
                        <span className="font-mono tabular-nums">
                          {hoveredHeatCell.applied} applied · {hoveredHeatCell.attended} attended ·{' '}
                          <strong className="text-[#395144]">{hoveredHeatCell.selected} selected</strong>{' '}
                          ({hoveredHeatCell.rate.toFixed(1)}%)
                        </span>
                      </>
                    ) : (
                      <span className="text-[#6B776D]">
                        Darker forest cells mark highest conversion; pale clay marks 0% selection.
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Gender Participation Donut & Conversion Bars */}
            <div className="lg:col-span-5 iron-card p-3.5 sm:p-5 flex flex-col min-w-0 gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <PieChartIcon className="h-4 w-4 text-[#AA8B56]" />
                    <span>Gender Participation &amp; Offers</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Share of {genderMetric === 'selected' ? 'final offers' : 'applications'} and conversion yield.
                  </p>
                </div>

                <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => setGenderMetric('selected')}
                    className={`rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                      genderMetric === 'selected'
                        ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                        : 'text-[#525E54]'
                    }`}
                  >
                    Offers
                  </button>
                  <button
                    type="button"
                    onClick={() => setGenderMetric('applied')}
                    className={`rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                      genderMetric === 'applied'
                        ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                        : 'text-[#525E54]'
                    }`}
                  >
                    Applied
                  </button>
                </div>
              </div>

              {genderDonutData.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-14 text-xs text-[#525E54]">
                  No demographic records available.
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4 my-auto">
                  <div className="relative h-40 w-40 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={genderDonutData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={48}
                          outerRadius={70}
                          paddingAngle={2}
                          stroke="#FFFFFF"
                          strokeWidth={1.5}
                        >
                          {genderDonutData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0]?.payload as (typeof genderDonutData)[number];
                            return (
                              <IronTooltipBox
                                title={d.name}
                                rows={[
                                  { label: 'Applied', value: d.applied.toLocaleString() },
                                  { label: 'Attended', value: d.attended.toLocaleString() },
                                  { label: 'Selected', value: d.selected.toLocaleString(), color: d.color },
                                  { label: 'Yield %', value: `${d.yieldPct.toFixed(1)}%` },
                                ]}
                              />
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-mono tabular-nums text-xl font-bold text-[#1F2B24]">
                        {genderDonutTotal.toLocaleString()}
                      </span>
                      <span className="text-[10px] font-medium text-[#525E54] capitalize">
                        {genderMetric === 'selected' ? 'Offers' : 'Applied'}
                      </span>
                    </div>
                  </div>

                  <div className="w-full flex-1 space-y-3 text-xs">
                    {analytics.genderList.map((g) => {
                      const yieldPct = g.applied > 0 ? (g.selected / g.applied) * 100 : 0;
                      const col = GENDER_COLORS[g.label] || IRON_PALETTE.sage;
                      return (
                        <div key={g.label} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F2B24]">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: col }}
                              />
                              {g.label}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-[#765B30] font-semibold">
                              {yieldPct.toFixed(1)}% yield
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, yieldPct)}%`,
                                backgroundColor: col,
                              }}
                            />
                          </div>
                          <div className="font-mono tabular-nums text-[10.5px] text-[#525E54]">
                            {g.applied.toLocaleString()} applied · {g.attended.toLocaleString()} attended ·{' '}
                            <strong className="text-[#395144]">{g.selected.toLocaleString()}</strong> selected
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Row 7: Sortable Leaderboard Table (By Drive | By Branch) */}
          <div className="iron-card p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#395144]">
                  {matrixTab === 'drives'
                    ? 'Drive Performance Ledger'
                    : 'Branch Performance Matrix'}
                </h2>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  {matrixTab === 'drives'
                    ? 'Click any drive row to open its full round-by-round analytics view.'
                    : 'Aggregated applications, attendance, and selection yields per department.'}
                </p>
              </div>

              <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setMatrixTab('drives')}
                  className={`rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                    matrixTab === 'drives'
                      ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                      : 'text-[#525E54] hover:text-[#1F2B24]'
                  }`}
                >
                  By drive ({sortedDriveRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixTab('branches')}
                  className={`rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                    matrixTab === 'branches'
                      ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                      : 'text-[#525E54] hover:text-[#1F2B24]'
                  }`}
                >
                  By branch ({analytics.branchList.length})
                </button>
              </div>
            </div>

            {matrixTab === 'drives' ? (
              <>
                {/* Mobile Drive Ledger Cards (< md) */}
                <div className="space-y-2.5 md:hidden">
                  {sortedDriveRows.map((row) => {
                    const yieldColor =
                      row.conversionRate >= 25
                        ? IRON_PALETTE.forest
                        : row.conversionRate >= 10
                        ? IRON_PALETTE.moss
                        : row.conversionRate > 0
                        ? IRON_PALETTE.bronze
                        : IRON_PALETTE.terracotta;
                    return (
                      <button
                        key={`mob-${row.id}`}
                        type="button"
                        onClick={() => onNavigateToDrive(row.id)}
                        className="w-full text-left rounded-xl border border-[#DDE3DA] bg-[#FCFDFB] p-3.5 space-y-2 active:bg-[#F6F7F4] transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[#1F2B24] truncate">
                              {row.companyName}
                            </div>
                            <div className="text-[11px] text-[#525E54] truncate">
                              {row.jobRole}
                            </div>
                          </div>
                          <span className={`text-[11px] shrink-0 ${getStatusTextClass(row.status)}`}>
                            {row.status.charAt(0) + row.status.slice(1).toLowerCase()}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#525E54]">
                          <span>{row.driveDate || '—'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#1F2B24]">{row.packageLabel}</span>
                          {row.avgPlacedCgpa !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>CGPA {row.avgPlacedCgpa.toFixed(2)}</span>
                            </>
                          )}
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#525E54]">
                            <span>
                              {row.applied} app · <span className="text-[#4E6C50]">{row.attended} att</span> ·{' '}
                              <strong className="text-[#395144]">{row.selected} sel</strong>
                            </span>
                            <span className="font-bold" style={{ color: yieldColor }}>
                              {row.conversionRate.toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, row.conversionRate)}%`,
                                backgroundColor: yieldColor,
                              }}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Desktop Table (md+) */}
                <div className="hidden md:block overflow-x-auto rounded-lg border border-[#DDE3DA]">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="bg-[#F6F7F4] text-[11px] font-semibold text-[#525E54] border-b border-[#DDE3DA]">
                    <tr>
                      <th className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('companyName')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Drive</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('driveDate')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Date</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('packageNum')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Package</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('applied')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Applied</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('attended')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Attended</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('attendanceRate')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Turnout</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('selected')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Selected</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right w-36">
                        <button
                          type="button"
                          onClick={() => handleSort('conversionRate')}
                          className="inline-flex items-center gap-1 hover:text-[#1F2B24]"
                        >
                          <span>Yield</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">Avg CGPA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DDE3DA]">
                    {sortedDriveRows.map((row) => {
                      const yieldColor =
                        row.conversionRate >= 25
                          ? IRON_PALETTE.forest
                          : row.conversionRate >= 10
                          ? IRON_PALETTE.moss
                          : row.conversionRate > 0
                          ? IRON_PALETTE.bronze
                          : IRON_PALETTE.terracotta;
                      return (
                        <tr
                          key={row.id}
                          onClick={() => onNavigateToDrive(row.id)}
                          className="cursor-pointer hover:bg-[#F9FAF7]"
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#1F2B24]">{row.companyName}</div>
                            <div className="text-[11px] text-[#525E54]">{row.jobRole}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[#525E54]">
                            {row.driveDate || '—'}
                          </td>
                          <td className={`py-2.5 px-3 text-[11px] ${getStatusTextClass(row.status)}`}>
                            {row.status.charAt(0) + row.status.slice(1).toLowerCase()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1F2B24]">
                            {row.packageLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1F2B24]">
                            {row.applied}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#4E6C50]">
                            {row.attended}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525E54]">
                            {row.attendanceRate.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#395144]">
                            {row.selected}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <div className="h-1.5 w-14 rounded-full bg-[#EEF1EC] overflow-hidden hidden sm:block">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.min(100, row.conversionRate)}%`,
                                    backgroundColor: yieldColor,
                                  }}
                                />
                              </div>
                              <span
                                className="font-mono tabular-nums font-semibold w-11 text-right"
                                style={{ color: yieldColor }}
                              >
                                {row.conversionRate.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525E54]">
                            {row.avgPlacedCgpa !== null ? row.avgPlacedCgpa.toFixed(2) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </>
            ) : (
              <>
                {/* Mobile Branch Matrix Cards (< md) */}
                <div className="space-y-2.5 md:hidden">
                  {analytics.branchList.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#525E54]">
                      No branch records available for the active filters.
                    </p>
                  ) : (
                    analytics.branchList.map((b) => {
                      const turnout =
                        b.applied > 0 ? ((b.attended / b.applied) * 100).toFixed(1) : '0.0';
                      const yieldNum = b.applied > 0 ? (b.selected / b.applied) * 100 : 0;
                      const yieldColor =
                        yieldNum >= 25
                          ? IRON_PALETTE.forest
                          : yieldNum >= 10
                          ? IRON_PALETTE.moss
                          : yieldNum > 0
                          ? IRON_PALETTE.bronze
                          : IRON_PALETTE.terracotta;
                      const avgCgpa = b.cgpaCnt > 0 ? (b.cgpaSum / b.cgpaCnt).toFixed(2) : '—';
                      return (
                        <div
                          key={`mob-br-${b.branch}`}
                          className="rounded-xl border border-[#DDE3DA] bg-[#FCFDFB] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm text-[#1F2B24]">{b.branch}</span>
                            <span className="font-mono tabular-nums text-[11px] font-bold" style={{ color: yieldColor }}>
                              {yieldNum.toFixed(1)}% yield
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, yieldNum)}%`,
                                backgroundColor: yieldColor,
                              }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#525E54]">
                            <span>{b.drivesSet.size} drives</span>
                            <span>·</span>
                            <span>{b.applied} app</span>
                            <span>·</span>
                            <span className="text-[#4E6C50]">{b.attended} att ({turnout}%)</span>
                            <span>·</span>
                            <strong className="text-[#395144]">{b.selected} sel</strong>
                            <span>·</span>
                            <span>CGPA {avgCgpa}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Table (md+) */}
                <div className="hidden md:block overflow-x-auto rounded-lg border border-[#DDE3DA]">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-[#F6F7F4] text-[11px] font-semibold text-[#525E54] border-b border-[#DDE3DA]">
                    <tr>
                      <th className="py-2.5 px-3">Branch</th>
                      <th className="py-2.5 px-3 text-right">Drives</th>
                      <th className="py-2.5 px-3 text-right">Applied</th>
                      <th className="py-2.5 px-3 text-right">Eligible</th>
                      <th className="py-2.5 px-3 text-right">Attended</th>
                      <th className="py-2.5 px-3 text-right">Selected</th>
                      <th className="py-2.5 px-3 text-right">Turnout</th>
                      <th className="py-2.5 px-3 text-right w-36">Yield</th>
                      <th className="py-2.5 px-3 text-right">Placed CGPA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DDE3DA]">
                    {analytics.branchList.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-[#525E54]">
                          No branch records available for the active filters.
                        </td>
                      </tr>
                    ) : (
                      analytics.branchList.map((b) => {
                        const turnout =
                          b.applied > 0 ? ((b.attended / b.applied) * 100).toFixed(1) : '0.0';
                        const yieldNum = b.applied > 0 ? (b.selected / b.applied) * 100 : 0;
                        const yieldColor =
                          yieldNum >= 25
                            ? IRON_PALETTE.forest
                            : yieldNum >= 10
                            ? IRON_PALETTE.moss
                            : yieldNum > 0
                            ? IRON_PALETTE.bronze
                            : IRON_PALETTE.terracotta;
                        const avgCgpa = b.cgpaCnt > 0 ? (b.cgpaSum / b.cgpaCnt).toFixed(2) : '—';
                        return (
                          <tr key={b.branch} className="hover:bg-[#F9FAF7]">
                            <td className="py-2.5 px-3 font-semibold text-[#1F2B24]">
                              {b.branch}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525E54]">
                              {b.drivesSet.size}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1F2B24]">
                              {b.applied}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525E54]">
                              {b.eligible}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#4E6C50]">
                              {b.attended}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#395144]">
                              {b.selected}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525E54]">
                              {turnout}%
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <div className="h-1.5 w-14 rounded-full bg-[#EEF1EC] overflow-hidden hidden sm:block">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.min(100, yieldNum)}%`,
                                      backgroundColor: yieldColor,
                                    }}
                                  />
                                </div>
                                <span
                                  className="font-mono tabular-nums font-semibold w-11 text-right"
                                  style={{ color: yieldColor }}
                                >
                                  {yieldNum.toFixed(1)}%
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525E54]">
                              {avgCgpa}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
