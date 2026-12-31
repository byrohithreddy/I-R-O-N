import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  Briefcase,
  Calendar,
  Download,
  Filter,
  Globe,
  GraduationCap,
  Layers,
  PieChart as PieChartIcon,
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

interface TpoGlobalAnalyticsProps {
  onNavigateToDrive: (driveId: string) => void;
}

const BRANCH_COLORS: Record<string, string> = {
  CSE: '#395144',
  'CSE-DS': '#4E6C50',
  'CSE AIML': '#648063',
  'CSE-CS': '#55705A',
  CSIT: '#486B56',
  ECE: '#AA8B56',
  EEE: '#8F6F37',
  MECH: '#A65D57',
  CIVIL: '#607D73',
  AERO: '#7C8E7A',
  MBA: '#917B5C',
  Other: '#8C968D',
};

const OUTCOME_COLORS: Record<string, string> = {
  'Placed Offers': '#395144',
  'Active In-Progress': '#4E6C50',
  'On HOLD': '#AA8B56',
  'Eliminated / Rejected': '#A65D57',
  'Did Not Attend': '#8C968D',
  Ineligible: '#B8C0B7',
};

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
  if (status === 'CANCELLED') return 'text-[#A65D57] font-semibold';
  return 'text-[#525E54]';
}

function renderDonutPaths(
  slices: Array<{ label: string; value: number; color: string }>,
  total: number,
  hoveredIdx: number | null,
  onHover: (idx: number | null) => void
) {
  if (total === 0 || slices.length === 0) {
    return (
      <circle
        cx="100"
        cy="100"
        r="65"
        fill="none"
        stroke="#DDE3DA"
        strokeWidth="26"
      />
    );
  }
  const cx = 100;
  const cy = 100;
  const outerR = 78;
  const innerR = 52;
  let angle = -Math.PI / 2;

  return slices.map((slice, idx) => {
    const sliceAngle = (slice.value / total) * Math.PI * 2;
    const start = angle;
    const end = angle + sliceAngle;
    angle = end;
    const isHovered = hoveredIdx === idx;
    const isDimmed = hoveredIdx !== null && !isHovered;

    if (sliceAngle >= Math.PI * 2 - 0.001) {
      return (
        <path
          key={slice.label}
          d={`M ${cx - outerR} ${cy} A ${outerR} ${outerR} 0 1 0 ${cx + outerR} ${cy} A ${outerR} ${outerR} 0 1 0 ${cx - outerR} ${cy} M ${cx - innerR} ${cy} A ${innerR} ${innerR} 0 1 1 ${cx + innerR} ${cy} A ${innerR} ${innerR} 0 1 1 ${cx - innerR} ${cy} Z`}
          fill={slice.color}
          className="cursor-pointer transition-opacity duration-150"
          onMouseEnter={() => onHover(idx)}
          onMouseLeave={() => onHover(null)}
        />
      );
    }

    const x1 = cx + outerR * Math.cos(start);
    const y1 = cy + outerR * Math.sin(start);
    const x2 = cx + outerR * Math.cos(end);
    const y2 = cy + outerR * Math.sin(end);
    const x3 = cx + innerR * Math.cos(end);
    const y3 = cy + innerR * Math.sin(end);
    const x4 = cx + innerR * Math.cos(start);
    const y4 = cy + innerR * Math.sin(start);
    const largeArc = sliceAngle > Math.PI ? 1 : 0;

    return (
      <path
        key={slice.label}
        d={`M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4} ${y4} Z`}
        fill={slice.color}
        className="cursor-pointer transition-all duration-150"
        style={{
          opacity: isDimmed ? 0.38 : 1,
          transformOrigin: '100px 100px',
          transform: isHovered ? 'scale(1.035)' : 'scale(1)',
        }}
        onMouseEnter={() => onHover(idx)}
        onMouseLeave={() => onHover(null)}
      />
    );
  });
}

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

  // Chart interactive states
  const [funnelMode, setFunnelMode] = useState<'entries' | 'unique'>('entries');
  const [driveChartSort, setDriveChartSort] = useState<'applied' | 'selected' | 'conversion'>('applied');
  const [hoveredDriveBar, setHoveredDriveBar] = useState<string | null>(null);
  const [branchMetric, setBranchMetric] = useState<'applied' | 'attended' | 'selected'>('applied');
  const [hoveredBranchIdx, setHoveredBranchIdx] = useState<number | null>(null);
  const [hoveredOutcomeIdx, setHoveredOutcomeIdx] = useState<number | null>(null);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);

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

    // Build participation map per driveId -> Set<studentId>
    // A student "attended / participated" if they appeared in any batch, evaluation, round result, placement,
    // or advanced candidate record (sourceRoundId present). Merely registering Round 1 does NOT count as attended.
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

    // Filtered applications & placements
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

    // Unique student sets
    const uniqueAppliedSet = new Set<string>();
    const uniqueAttendedSet = new Set<string>();
    const uniquePlacedSet = new Set<string>();
    let eligibleEntries = 0;

    // Outcome tallies (mutually exclusive per drive-application entry)
    let outcomePlaced = 0;
    let outcomeActive = 0;
    let outcomeHold = 0;
    let outcomeRejected = 0;
    let outcomeNotAttended = 0;
    let outcomeIneligible = 0;

    // Branch stats
    const branchStats: Record<
      string,
      { branch: string; applied: number; eligible: number; attended: number; selected: number; drivesSet: Set<string>; cgpaSum: number; cgpaCnt: number }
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
        };
      }
      return branchStats[branch];
    };

    // CGPA brackets
    const cgpaBuckets = [
      { label: '≥ 9.0', min: 9.0, max: 10.5, applied: 0, attended: 0, selected: 0 },
      { label: '8.0 – 8.9', min: 8.0, max: 8.999, applied: 0, attended: 0, selected: 0 },
      { label: '7.0 – 7.9', min: 7.0, max: 7.999, applied: 0, attended: 0, selected: 0 },
      { label: '6.0 – 6.9', min: 6.0, max: 6.999, applied: 0, attended: 0, selected: 0 },
      { label: '< 6.0', min: 0, max: 5.999, applied: 0, attended: 0, selected: 0 },
    ];
    const findBucket = (cgpa: number) =>
      cgpaBuckets.find((b) => cgpa >= b.min && cgpa <= b.max) || cgpaBuckets[cgpaBuckets.length - 1];

    // Gender stats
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

    // Monthly timeline map (YYYY-MM)
    const monthlyMap = new Map<
      string,
      { month: string; drives: number; applied: number; attended: number; selected: number }
    >();
    const ensureMonth = (driveDate?: string) => {
      const m = driveDate && /^\d{4}-\d{2}/.test(driveDate) ? driveDate.slice(0, 7) : 'Undated';
      let item = monthlyMap.get(m);
      if (!item) {
        item = { month: m, drives: 0, applied: 0, attended: 0, selected: 0 };
        monthlyMap.set(m, item);
      }
      return item;
    };

    // Track per-drive metrics
    const driveAppCounts = new Map<string, number>();
    filteredDrives.forEach((d) => {
      ensureMonth(d.driveDate).drives += 1;
    });

    // Aggregate per application entry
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
      if (bucket) bucket.applied += 1;

      const m = ensureMonth(driveMap.get(a.driveId)?.driveDate);
      m.applied += 1;

      if (isAttended) {
        uniqueAttendedSet.add(a.studentId);
        bs.attended += 1;
        gStat.attended += 1;
        if (bucket) bucket.attended += 1;
        m.attended += 1;
      }

      if (isPlaced) {
        outcomePlaced += 1;
      } else if (isHold) {
        outcomeHold += 1;
      } else if (isRejected || a.status === 'REJECTED') {
        outcomeRejected += 1;
      } else if (isAttended && isActive) {
        outcomeActive += 1;
      } else if (!isEligible) {
        outcomeIneligible += 1;
      } else {
        outcomeNotAttended += 1;
      }
    });

    // Ensure placements count even if corresponding application wasn't synced separately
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
        findBucket(s.cgpa).selected += 1;
      }

      const drv = driveMap.get(p.driveId);
      ensureMonth(drv?.driveDate).selected += 1;

      const pkgNum = parsePackageLpa(p.package || drv?.package);
      if (pkgNum !== null) {
        offerPackages.push(pkgNum);
      }
    });

    // Total drive-level counts (for Applications >= Attended >= Selected consistency)
    const totalApplications = filteredApps.length;
    const totalAttended = Math.min(totalAttendedEntries, Math.max(totalAttendedEntries, 0));
    const totalSelected = filteredPlacements.length;

    // Package distribution buckets across filtered drives & offers
    const pkgBuckets = [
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
          ? pkgBuckets[pkgBuckets.length - 1]
          : pkgBuckets.find((pb) => pb.min >= 0 && val >= pb.min && val <= pb.max) ||
            pkgBuckets[pkgBuckets.length - 1];
      b.drives += 1;
    });
    filteredPlacements.forEach((p) => {
      const drv = driveMap.get(p.driveId);
      const val = parsePackageLpa(p.package || drv?.package);
      const b =
        val === null
          ? pkgBuckets[pkgBuckets.length - 1]
          : pkgBuckets.find((pb) => pb.min >= 0 && val >= pb.min && val <= pb.max) ||
            pkgBuckets[pkgBuckets.length - 1];
      b.offers += 1;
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

    // Round-type pass rates from finalized roundResults
    const roundTypeMap = new Map<string, { type: string; evaluated: number; selected: number; hold: number; rejected: number }>();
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
    const roundTypeStats = Array.from(roundTypeMap.values()).sort((a, b) => b.evaluated - a.evaluated);

    // Per-drive table rows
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
      return {
        id: d.id,
        companyName: d.companyName,
        jobRole: d.jobRole,
        driveDate: d.driveDate || '',
        status: d.status,
        packageLabel: d.package || '—',
        packageNum: parsePackageLpa(d.package) ?? -1,
        applied,
        attended,
        selected,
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

    const monthlyTrend = Array.from(monthlyMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month)
    );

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
      branchList: Object.values(branchStats).sort((a, b) => b.applied - a.applied),
      cgpaBuckets,
      genderList: Object.values(genderStats).filter((g) => g.applied > 0 || g.selected > 0),
      pkgBuckets,
      roundTypeStats,
      outcomeSlices,
      outcomeTotal: outcomeSlices.reduce((s, x) => s + x.value, 0),
      monthlyTrend,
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
        color: '#395144',
      },
      {
        id: 'global-attended',
        label: 'Students Attended',
        sublabel: 'Participated in rounds',
        count: attended,
        color: '#4E6C50',
      },
      {
        id: 'global-selected',
        label: 'Final Selected',
        sublabel:
          funnelMode === 'entries' ? 'Total offers made' : 'Unique students placed',
        count: selected,
        color: '#AA8B56',
      },
    ];
  }, [analytics, funnelMode]);

  // Branch donut slices
  const branchSlices = useMemo(() => {
    return analytics.branchList
      .map((b) => ({
        label: b.branch,
        value:
          branchMetric === 'applied'
            ? b.applied
            : branchMetric === 'attended'
            ? b.attended
            : b.selected,
        color: BRANCH_COLORS[b.branch] || BRANCH_COLORS.Other,
      }))
      .filter((s) => s.value > 0);
  }, [analytics.branchList, branchMetric]);

  const branchSliceTotal = useMemo(
    () => branchSlices.reduce((sum, s) => sum + s.value, 0),
    [branchSlices]
  );

  // Drive comparison bar chart (top 8 drives by selected sort metric)
  const comparisonDrives = useMemo(() => {
    const list = [...analytics.driveRows];
    list.sort((a, b) => {
      if (driveChartSort === 'selected') return b.selected - a.selected || b.applied - a.applied;
      if (driveChartSort === 'conversion') return b.conversionRate - a.conversionRate || b.selected - a.selected;
      return b.applied - a.applied || b.selected - a.selected;
    });
    return list.slice(0, 8);
  }, [analytics.driveRows, driveChartSort]);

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
  const overallConversionPct =
    analytics.totalApplications > 0
      ? ((analytics.totalSelected / analytics.totalApplications) * 100).toFixed(1)
      : '0.0';
  const attendedConversionPct =
    analytics.totalAttended > 0
      ? ((analytics.totalSelected / analytics.totalAttended) * 100).toFixed(1)
      : '0.0';

  const maxComparisonVal = Math.max(
    ...comparisonDrives.map((d) => Math.max(d.applied, d.attended, d.selected)),
    1
  );
  const maxPkgCount = Math.max(
    ...analytics.pkgBuckets.map((b) => Math.max(b.offers, b.drives)),
    1
  );
  const maxCgpaCount = Math.max(...analytics.cgpaBuckets.map((b) => b.applied), 1);

  const formatMonthLabel = (m: string) => {
    if (m === 'Undated') return 'Undated';
    const [yr, mo] = m.split('-');
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const idx = parseInt(mo, 10) - 1;
    return names[idx] ? `${names[idx]} '${yr.slice(2)}` : m;
  };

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

      {/* Unified Filter Toolbar */}
      <div className="iron-card p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-[#395144]">
            <Filter className="h-3.5 w-3.5 text-[#4E6C50]" />
            <span>Filter scope</span>
          </div>
          {activeFilterCount > 0 && (
            <span className="font-mono text-[11px] text-[#765B30]">
              {activeFilterCount} active {activeFilterCount === 1 ? 'filter' : 'filters'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6B776D]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company, role, location..."
              className="iron-input h-9 w-full pl-8 pr-7 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6B776D] hover:text-[#1F2B24]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | DriveStatus)}
            aria-label="Filter by drive status"
            className="iron-input h-9 px-2.5 text-xs"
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
            className="iron-input h-9 px-2.5 text-xs"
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
            className="iron-input h-9 px-2.5 text-xs"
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
            className="iron-input h-9 px-2.5 text-xs"
          >
            <option value="ALL">All genders</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-0.5 text-xs">
          <div className="flex items-center gap-1.5 text-[#525E54]">
            <Calendar className="h-3.5 w-3.5 text-[#4E6C50]" />
            <span>Drive date:</span>
          </div>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Drive date from"
            className="iron-input h-8 px-2.5 text-xs font-mono"
          />
          <span className="text-[#6B776D]">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Drive date to"
            className="iron-input h-8 px-2.5 text-xs font-mono"
          />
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
          {/* KPI Strip (6 Single-Elevation Cards) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="iron-card p-3.5">
              <span className="text-xs text-[#525E54] block">Total Drives</span>
              <span className="mt-1 block font-mono tabular-nums text-2xl font-bold text-[#395144]">
                {analytics.totalDrives}
              </span>
              <span className="mt-0.5 block text-[11px] text-[#525E54] font-mono tabular-nums">
                {analytics.activeDrives} active · {analytics.completedDrives} done
              </span>
            </div>

            <div className="iron-card p-3.5">
              <span className="text-xs text-[#525E54] block">Total Applications</span>
              <span className="mt-1 block font-mono tabular-nums text-2xl font-bold text-[#395144]">
                {analytics.totalApplications.toLocaleString()}
              </span>
              <span className="mt-0.5 block text-[11px] text-[#525E54] font-mono tabular-nums">
                {analytics.uniqueApplied.toLocaleString()} unique · {analytics.eligibleEntries.toLocaleString()} elig.
              </span>
            </div>

            <div className="iron-card p-3.5">
              <span className="text-xs text-[#525E54] block">Students Attended</span>
              <span className="mt-1 block font-mono tabular-nums text-2xl font-bold text-[#4E6C50]">
                {analytics.totalAttended.toLocaleString()}
              </span>
              <span className="mt-0.5 block text-[11px] text-[#525E54] font-mono tabular-nums">
                {attendancePct}% turnout · {analytics.uniqueAttended.toLocaleString()} unique
              </span>
            </div>

            <div className="iron-card p-3.5">
              <span className="text-xs text-[#525E54] block">Final Selected</span>
              <span className="mt-1 block font-mono tabular-nums text-2xl font-bold text-[#395144]">
                {analytics.totalSelected.toLocaleString()}
              </span>
              <span className="mt-0.5 block text-[11px] text-[#765B30] font-mono tabular-nums">
                {analytics.uniquePlaced.toLocaleString()} unique placed
              </span>
            </div>

            <div className="iron-card p-3.5">
              <span className="text-xs text-[#525E54] block">Selection Yield</span>
              <span className="mt-1 block font-mono tabular-nums text-2xl font-bold text-[#395144]">
                {overallConversionPct}%
              </span>
              <span className="mt-0.5 block text-[11px] text-[#525E54] font-mono tabular-nums">
                {attendedConversionPct}% of attended
              </span>
            </div>

            <div className="iron-card p-3.5">
              <span className="text-xs text-[#525E54] block">
                {analytics.hasOfferPackages ? 'Avg Offer Package' : 'Avg Drive Package'}
              </span>
              <span className="mt-1 block font-mono tabular-nums text-2xl font-bold text-[#765B30]">
                {analytics.avgPackage !== null ? `${analytics.avgPackage.toFixed(1)}` : '—'}
                {analytics.avgPackage !== null && (
                  <span className="ml-1 text-xs font-semibold text-[#525E54]">LPA</span>
                )}
              </span>
              <span className="mt-0.5 block text-[11px] text-[#525E54] font-mono tabular-nums">
                {analytics.maxPackage !== null
                  ? `Highest: ${analytics.maxPackage.toFixed(1)} LPA`
                  : 'No LPA values listed'}
              </span>
            </div>
          </div>

          {/* Row 1: Global Conversion Funnel + Drive-by-Drive Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Global Funnel Card */}
            <div className="lg:col-span-6 iron-card p-5 flex flex-col justify-between gap-4">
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

            {/* Drive Comparison Grouped Bar Chart */}
            <div className="lg:col-span-6 iron-card p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <BarChart3 className="h-4 w-4 text-[#4E6C50]" />
                    <span>Drive Comparison</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Top {comparisonDrives.length} drives · click any row to open drive analytics.
                  </p>
                </div>

                <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs shrink-0">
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
                      className={`rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                        driveChartSort === opt.id
                          ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                          : 'text-[#525E54] hover:text-[#1F2B24]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E54]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#C3CEC0]" /> Applied
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4E6C50]" /> Attended
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#AA8B56]" /> Selected
                </span>
              </div>

              <div className="flex-1 space-y-2.5">
                {comparisonDrives.map((d) => {
                  const isHovered = hoveredDriveBar === d.id;
                  const appW = d.applied > 0 ? Math.max(2, (d.applied / maxComparisonVal) * 100) : 0;
                  const attW = d.attended > 0 ? Math.max(2, (d.attended / maxComparisonVal) * 100) : 0;
                  const selW = d.selected > 0 ? Math.max(2, (d.selected / maxComparisonVal) * 100) : 0;

                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onNavigateToDrive(d.id)}
                      onMouseEnter={() => setHoveredDriveBar(d.id)}
                      onMouseLeave={() => setHoveredDriveBar(null)}
                      className={`w-full rounded-lg px-2 py-1.5 text-left transition-colors ${
                        isHovered ? 'bg-[#EEF1EC]' : 'hover:bg-[#F9FAF7]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#1F2B24] truncate">
                          {d.companyName}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-[#525E54] shrink-0">
                          {d.applied} · {d.attended} ·{' '}
                          <strong className="text-[#395144]">{d.selected}</strong>
                          <span className="ml-1.5 text-[#765B30]">
                            ({d.conversionRate.toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                      <div className="mt-1 space-y-1">
                        <div className="h-1.5 w-full rounded-full bg-[#F1F4EF] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#C3CEC0] transition-opacity duration-150"
                            style={{ width: `${appW}%` }}
                          />
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#F1F4EF] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#4E6C50] transition-opacity duration-150"
                            style={{ width: `${attW}%` }}
                          />
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#F1F4EF] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#AA8B56] transition-opacity duration-150"
                            style={{ width: `${selW}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Row 2: Branch Distribution + Overall Outcome Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Branch Donut */}
            <div className="lg:col-span-6 iron-card p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <PieChartIcon className="h-4 w-4 text-[#4E6C50]" />
                    <span>Branch Distribution</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Proportional share across all engineering &amp; management departments.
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

              <div className="flex flex-col sm:flex-row items-center gap-6 my-auto">
                <div className="relative h-44 w-44 shrink-0">
                  <svg viewBox="0 0 200 200" className="h-full w-full">
                    {renderDonutPaths(
                      branchSlices,
                      branchSliceTotal,
                      hoveredBranchIdx,
                      setHoveredBranchIdx
                    )}
                  </svg>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    {hoveredBranchIdx !== null && branchSlices[hoveredBranchIdx] ? (
                      <>
                        <span className="max-w-[92px] truncate text-[11px] font-semibold text-[#525E54]">
                          {branchSlices[hoveredBranchIdx].label}
                        </span>
                        <span className="font-mono tabular-nums text-lg font-bold text-[#1F2B24]">
                          {branchSlices[hoveredBranchIdx].value.toLocaleString()}
                        </span>
                        <span className="font-mono tabular-nums text-[10px] text-[#525E54]">
                          {((branchSlices[hoveredBranchIdx].value / Math.max(1, branchSliceTotal)) * 100).toFixed(1)}%
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-mono tabular-nums text-2xl font-bold text-[#1F2B24]">
                          {branchSliceTotal.toLocaleString()}
                        </span>
                        <span className="text-[10px] font-semibold text-[#525E54] capitalize">
                          Total {branchMetric}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="max-h-48 w-full flex-1 space-y-1 overflow-y-auto pr-1 text-xs">
                  {branchSlices.length === 0 ? (
                    <p className="py-8 text-center text-[#525E54]">
                      No branch data for this metric.
                    </p>
                  ) : (
                    branchSlices.map((slice, idx) => {
                      const pct = ((slice.value / Math.max(1, branchSliceTotal)) * 100).toFixed(1);
                      return (
                        <div
                          key={slice.label}
                          onMouseEnter={() => setHoveredBranchIdx(idx)}
                          onMouseLeave={() => setHoveredBranchIdx(null)}
                          className={`flex items-center justify-between rounded-md px-2 py-1 transition-colors cursor-default ${
                            hoveredBranchIdx === idx ? 'bg-[#EEF1EC] font-semibold' : 'hover:bg-[#F9FAF7]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: slice.color }}
                            />
                            <span className="truncate text-[#1F2B24]">{slice.label}</span>
                          </span>
                          <span className="flex items-center gap-2 font-mono tabular-nums text-[#525E54] shrink-0">
                            <span>{slice.value.toLocaleString()}</span>
                            <span className="w-11 text-right text-[11px] text-[#6B776D]">{pct}%</span>
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Overall Outcome Breakdown Donut */}
            <div className="lg:col-span-6 iron-card p-5 flex flex-col gap-4">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <Briefcase className="h-4 w-4 text-[#4E6C50]" />
                  <span>Overall Outcome Breakdown</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Status of every drive application entry across the selected scope.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-6 my-auto">
                <div className="relative h-44 w-44 shrink-0">
                  <svg viewBox="0 0 200 200" className="h-full w-full">
                    {renderDonutPaths(
                      analytics.outcomeSlices,
                      analytics.outcomeTotal,
                      hoveredOutcomeIdx,
                      setHoveredOutcomeIdx
                    )}
                  </svg>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    {hoveredOutcomeIdx !== null && analytics.outcomeSlices[hoveredOutcomeIdx] ? (
                      <>
                        <span className="max-w-[92px] truncate text-[11px] font-semibold text-[#525E54]">
                          {analytics.outcomeSlices[hoveredOutcomeIdx].label}
                        </span>
                        <span className="font-mono tabular-nums text-lg font-bold text-[#1F2B24]">
                          {analytics.outcomeSlices[hoveredOutcomeIdx].value.toLocaleString()}
                        </span>
                        <span className="font-mono tabular-nums text-[10px] text-[#525E54]">
                          {((analytics.outcomeSlices[hoveredOutcomeIdx].value / Math.max(1, analytics.outcomeTotal)) * 100).toFixed(1)}%
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-mono tabular-nums text-2xl font-bold text-[#1F2B24]">
                          {analytics.outcomeTotal.toLocaleString()}
                        </span>
                        <span className="text-[10px] font-semibold text-[#525E54]">
                          Total Entries
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="w-full flex-1 space-y-1.5 text-xs">
                  {analytics.outcomeSlices.map((slice, idx) => {
                    const pct = ((slice.value / Math.max(1, analytics.outcomeTotal)) * 100).toFixed(1);
                    return (
                      <div
                        key={slice.label}
                        onMouseEnter={() => setHoveredOutcomeIdx(idx)}
                        onMouseLeave={() => setHoveredOutcomeIdx(null)}
                        className={`flex items-center justify-between rounded-md px-2 py-1.5 transition-colors cursor-default ${
                          hoveredOutcomeIdx === idx ? 'bg-[#EEF1EC] font-semibold' : 'hover:bg-[#F9FAF7]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: slice.color }}
                          />
                          <span className="truncate text-[#1F2B24]">{slice.label}</span>
                        </span>
                        <span className="flex items-center gap-2 font-mono tabular-nums text-[#525E54] shrink-0">
                          <span className="font-semibold">{slice.value.toLocaleString()}</span>
                          <span className="w-11 text-right text-[11px] text-[#6B776D]">{pct}%</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Monthly Trend + Package LPA Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Monthly Trend SVG Combo Chart */}
            <div className="lg:col-span-7 iron-card p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <TrendingUp className="h-4 w-4 text-[#4E6C50]" />
                    <span>Monthly Recruitment Timeline</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Applications, attendance, and final offers grouped by drive month.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#525E54]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-[2px] bg-[#C3CEC0]" /> Applied
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-[2px] bg-[#4E6C50]" /> Attended
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-[2px] bg-[#AA8B56]" /> Selected
                  </span>
                </div>
              </div>

              {analytics.monthlyTrend.length === 0 ? (
                <p className="py-12 text-center text-xs text-[#525E54]">
                  No dated drives available yet.
                </p>
              ) : (
                <div className="overflow-x-auto pb-1">
                  <div className="min-w-[360px]">
                    <svg
                      viewBox={`0 0 ${Math.max(420, analytics.monthlyTrend.length * 74)} 190`}
                      className="w-full h-48"
                      role="img"
                      aria-label="Monthly recruitment bar chart"
                    >
                      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                        const y = 152 - t * 130;
                        const maxM = Math.max(
                          ...analytics.monthlyTrend.map((m) => Math.max(m.applied, m.attended, m.selected)),
                          1
                        );
                        return (
                          <g key={t}>
                            <line
                              x1="36"
                              x2={Math.max(420, analytics.monthlyTrend.length * 74) - 10}
                              y1={y}
                              y2={y}
                              stroke="#EEF1EC"
                              strokeWidth="1"
                            />
                            <text
                              x="30"
                              y={y + 3}
                              textAnchor="end"
                              fill="#6B776D"
                              fontSize="9.5"
                              fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                            >
                              {Math.round(maxM * t)}
                            </text>
                          </g>
                        );
                      })}

                      {analytics.monthlyTrend.map((m, idx) => {
                        const svgWidth = Math.max(420, analytics.monthlyTrend.length * 74);
                        const usableW = svgWidth - 52;
                        const slotW = usableW / analytics.monthlyTrend.length;
                        const groupX = 42 + idx * slotW + slotW / 2;
                        const maxM = Math.max(
                          ...analytics.monthlyTrend.map((x) => Math.max(x.applied, x.attended, x.selected)),
                          1
                        );
                        const barW = Math.min(14, Math.max(7, (slotW - 14) / 3));
                        const hApp = (m.applied / maxM) * 130;
                        const hAtt = (m.attended / maxM) * 130;
                        const hSel = (m.selected / maxM) * 130;
                        const isHovered = hoveredMonthIdx === idx;

                        return (
                          <g
                            key={m.month}
                            onMouseEnter={() => setHoveredMonthIdx(idx)}
                            onMouseLeave={() => setHoveredMonthIdx(null)}
                            className="cursor-pointer"
                          >
                            {isHovered && (
                              <rect
                                x={42 + idx * slotW + 2}
                                y={16}
                                width={slotW - 4}
                                height={140}
                                rx="6"
                                fill="#F6F7F4"
                              />
                            )}
                            <rect
                              x={groupX - barW * 1.5 - 1.5}
                              y={152 - hApp}
                              width={barW}
                              height={Math.max(m.applied > 0 ? 2 : 0, hApp)}
                              rx="2"
                              fill="#C3CEC0"
                            />
                            <rect
                              x={groupX - barW * 0.5}
                              y={152 - hAtt}
                              width={barW}
                              height={Math.max(m.attended > 0 ? 2 : 0, hAtt)}
                              rx="2"
                              fill="#4E6C50"
                            />
                            <rect
                              x={groupX + barW * 0.5 + 1.5}
                              y={152 - hSel}
                              width={barW}
                              height={Math.max(m.selected > 0 ? 2 : 0, hSel)}
                              rx="2"
                              fill="#AA8B56"
                            />
                            <text
                              x={groupX}
                              y={170}
                              textAnchor="middle"
                              fill={isHovered ? '#1F2B24' : '#525E54'}
                              fontWeight={isHovered ? '700' : '500'}
                              fontSize="10"
                              fontFamily="'IBM Plex Sans', system-ui, sans-serif"
                            >
                              {formatMonthLabel(m.month)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>

                    {hoveredMonthIdx !== null && analytics.monthlyTrend[hoveredMonthIdx] ? (
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[#DDE3DA] pt-2 text-[11px] font-mono tabular-nums text-[#525E54]">
                        <span className="font-sans font-semibold text-[#1F2B24]">
                          {formatMonthLabel(analytics.monthlyTrend[hoveredMonthIdx].month)} ·{' '}
                          {analytics.monthlyTrend[hoveredMonthIdx].drives} drives
                        </span>
                        <span>
                          {analytics.monthlyTrend[hoveredMonthIdx].applied} applied ·{' '}
                          {analytics.monthlyTrend[hoveredMonthIdx].attended} attended ·{' '}
                          <strong className="text-[#395144]">
                            {analytics.monthlyTrend[hoveredMonthIdx].selected} selected
                          </strong>
                        </span>
                      </div>
                    ) : (
                      <div className="mt-1 border-t border-[#DDE3DA] pt-2 text-[11px] text-[#6B776D]">
                        Hover any month to inspect exact drive, application, and offer counts.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Package Distribution Histogram */}
            <div className="lg:col-span-5 iron-card p-5 flex flex-col gap-4">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <Briefcase className="h-4 w-4 text-[#4E6C50]" />
                  <span>Package (LPA) Distribution</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Drives and confirmed offers across compensation brackets.
                </p>
              </div>

              <div className="space-y-3 my-auto">
                {analytics.pkgBuckets.map((b) => {
                  const driveW = b.drives > 0 ? Math.max(4, (b.drives / maxPkgCount) * 100) : 0;
                  const offerW = b.offers > 0 ? Math.max(4, (b.offers / maxPkgCount) * 100) : 0;
                  return (
                    <div key={b.label} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1F2B24]">{b.label}</span>
                        <span className="font-mono tabular-nums text-[11px] text-[#525E54]">
                          {b.drives} {b.drives === 1 ? 'drive' : 'drives'} ·{' '}
                          <strong className="text-[#395144]">{b.offers} offers</strong>
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-2 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#4E6C50]"
                            style={{ width: `${driveW}%` }}
                          />
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#AA8B56]"
                            style={{ width: `${offerW}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="flex items-center gap-4 pt-1 text-[11px] text-[#525E54]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#4E6C50]" /> Drives
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#AA8B56]" /> Confirmed offers
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Row 4: CGPA Brackets + Round-Type Pass Rates & Gender Participation */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Academic Performance */}
            <div className="lg:col-span-5 iron-card p-5 flex flex-col gap-4">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                  <GraduationCap className="h-4 w-4 text-[#4E6C50]" />
                  <span>Academic Performance (CGPA)</span>
                </div>
                <p className="mt-0.5 text-xs text-[#525E54]">
                  Applications, attendance, and selections by CGPA band.
                </p>
              </div>

              <div className="space-y-3 my-auto">
                {analytics.cgpaBuckets.map((b) => {
                  const appW = b.applied > 0 ? Math.max(3, (b.applied / maxCgpaCount) * 100) : 0;
                  const attW = b.attended > 0 ? Math.max(3, (b.attended / maxCgpaCount) * 100) : 0;
                  const selW = b.selected > 0 ? Math.max(3, (b.selected / maxCgpaCount) * 100) : 0;
                  const rate = b.applied > 0 ? ((b.selected / b.applied) * 100).toFixed(1) : '0.0';

                  return (
                    <div key={b.label} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1F2B24] font-mono">{b.label}</span>
                        <span className="font-mono tabular-nums text-[11px] text-[#525E54]">
                          {b.applied} · {b.attended} ·{' '}
                          <strong className="text-[#395144]">{b.selected}</strong> ({rate}%)
                        </span>
                      </div>
                      <div className="relative h-3 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-[#C3CEC0]"
                          style={{ width: `${appW}%` }}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-[#4E6C50]"
                          style={{ width: `${attW}%` }}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-[#AA8B56]"
                          style={{ width: `${selW}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[#525E54]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#C3CEC0]" /> Applied
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#4E6C50]" /> Attended
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#AA8B56]" /> Selected
                  </span>
                </div>
              </div>
            </div>

            {/* Round-Type Pass Rates & Gender Participation */}
            <div className="lg:col-span-7 iron-card p-5 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                    <Users className="h-4 w-4 text-[#4E6C50]" />
                    <span>Round-Type Pass Rates</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#525E54]">
                    Selection rate across finalized evaluations grouped by round type.
                  </p>
                </div>

                {analytics.roundTypeStats.length === 0 ? (
                  <p className="py-5 text-xs text-[#525E54]">
                    No finalized round evaluations recorded yet for the selected drives.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {analytics.roundTypeStats.map((rt) => {
                      const passRate =
                        rt.evaluated > 0 ? (rt.selected / rt.evaluated) * 100 : 0;
                      return (
                        <div key={rt.type} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#1F2B24]">{rt.type}</span>
                            <span className="font-mono tabular-nums text-[11px] text-[#525E54]">
                              {rt.selected}/{rt.evaluated} cleared ·{' '}
                              <strong className="text-[#395144]">{passRate.toFixed(1)}%</strong>
                              {rt.hold > 0 ? ` · ${rt.hold} hold` : ''}
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#395144]"
                              style={{ width: `${Math.min(100, passRate)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Gender Breakdown (hairline-separated, zero nested cards) */}
              <div className="border-t border-[#DDE3DA] pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#395144]">Gender Participation &amp; Offers</span>
                  <span className="text-[11px] text-[#525E54]">Applied · Attended · Selected</span>
                </div>
                {analytics.genderList.length === 0 ? (
                  <p className="text-xs text-[#525E54]">No demographic records available.</p>
                ) : (
                  <div className="divide-y divide-[#EEF1EC] text-xs">
                    {analytics.genderList.map((g) => {
                      const yieldPct =
                        g.applied > 0 ? ((g.selected / g.applied) * 100).toFixed(1) : '0.0';
                      return (
                        <div
                          key={g.label}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <span className="font-medium text-[#1F2B24]">{g.label}</span>
                          <span className="font-mono tabular-nums text-[11px] text-[#525E54]">
                            {g.applied.toLocaleString()} applied
                            <span className="mx-1.5 text-[#C3CEC0]">·</span>
                            {g.attended.toLocaleString()} attended
                            <span className="mx-1.5 text-[#C3CEC0]">·</span>
                            <strong className="text-[#395144]">
                              {g.selected.toLocaleString()} selected
                            </strong>
                            <span className="mx-1.5 text-[#C3CEC0]">·</span>
                            <span className="text-[#765B30]">{yieldPct}%</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Row 5: Sortable Leaderboard Table (By Drive | By Branch) */}
          <div className="iron-card p-5 space-y-4">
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
              <div className="overflow-x-auto rounded-lg border border-[#DDE3DA]">
                <table className="w-full min-w-[780px] text-left text-xs">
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
                      <th className="py-2.5 px-3 text-right">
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
                    {sortedDriveRows.map((row) => (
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
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#765B30]">
                          {row.conversionRate.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525E54]">
                          {row.avgPlacedCgpa !== null ? row.avgPlacedCgpa.toFixed(2) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#DDE3DA]">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="bg-[#F6F7F4] text-[11px] font-semibold text-[#525E54] border-b border-[#DDE3DA]">
                    <tr>
                      <th className="py-2.5 px-3">Branch</th>
                      <th className="py-2.5 px-3 text-right">Drives</th>
                      <th className="py-2.5 px-3 text-right">Applied</th>
                      <th className="py-2.5 px-3 text-right">Eligible</th>
                      <th className="py-2.5 px-3 text-right">Attended</th>
                      <th className="py-2.5 px-3 text-right">Selected</th>
                      <th className="py-2.5 px-3 text-right">Turnout</th>
                      <th className="py-2.5 px-3 text-right">Yield</th>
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
                        const yieldPct =
                          b.applied > 0 ? ((b.selected / b.applied) * 100).toFixed(1) : '0.0';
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
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#765B30]">
                              {yieldPct}%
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
            )}
          </div>
        </>
      )}
    </div>
  );
};
