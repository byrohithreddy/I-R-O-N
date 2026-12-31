import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Briefcase,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Globe,
  Key,
  Layers,
  PieChart as PieChartIcon,
  Plus,
  Search,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Drive, DriveStatus, Placement } from '../../types';
import { ironStorage } from '../../services/storage';
import { getCalendarDayDifference, getIstCalendarDate } from '../../utils/date';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { ConversionFunnel, FunnelStage } from '../analytics/ConversionFunnel';
import { HeroMetricCard, SparkPoint } from '../analytics/HeroMetricCard';
import {
  computeTrendDelta,
  DRIVE_STATUS_COLORS,
  IRON_PALETTE,
  IronTooltipBox,
} from '../analytics/analyticsTheme';

interface TpoDashboardProps {
  onNavigate: (view: string, driveId?: string) => void;
  onCreateDrive: () => void;
}

type DriveTabFilter = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'DRAFT' | 'CANCELLED';

function formatMonthLabel(m: string): string {
  if (m === 'Undated') return 'Undated';
  const [yr, mo] = m.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = parseInt(mo, 10) - 1;
  return names[idx] ? `${names[idx]} '${yr.slice(2)}` : m;
}

function formatShortCompany(name: string, maxLen = 13): string {
  return name.length <= maxLen ? name : `${name.slice(0, maxLen - 1)}…`;
}

function parsePackageLpa(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').trim();
  const rangeMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)/i);
  if (rangeMatch) {
    const lo = parseFloat(rangeMatch[1]);
    const hi = parseFloat(rangeMatch[2]);
    if (Number.isFinite(lo) && Number.isFinite(hi)) return (lo + hi) / 2;
  }
  const m = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const val = parseFloat(m[1]);
  return Number.isFinite(val) && val > 0 && val <= 500 ? val : null;
}

export const TpoDashboard: React.FC<TpoDashboardProps> = ({
  onNavigate,
  onCreateDrive,
}) => {
  const [syncTick, setSyncTick] = useState(0);
  const [pulseMode, setPulseMode] = useState<'month' | 'drive'>('month');
  const [spotlightTab, setSpotlightTab] = useState<'upcoming' | 'offers'>('upcoming');
  const [driveTab, setDriveTab] = useState<DriveTabFilter>('ALL');
  const [driveSearch, setDriveSearch] = useState('');

  const [isCredentialsOpen, setIsCredentialsOpen] = useState(false);
  const [credentialsDrive, setCredentialsDrive] = useState<Drive | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = ironStorage.subscribe(() => {
      setSyncTick((t) => t + 1);
    });
    return unsubscribe;
  }, []);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Snapshot live client cache
  const snapshot = useMemo(() => {
    const studentCount = ironStorage.getStudentCount();
    const students = ironStorage.getStudents();
    const drives = ironStorage.getDrives();
    const applications = ironStorage.getApplications();
    const placements = ironStorage.getPlacements();
    const batches = ironStorage.getBatches();
    const batchStudents = ironStorage.getBatchStudents();
    const evaluations = ironStorage.getEvaluations();
    const roundResults = ironStorage.getRoundResults();
    const candidates = ironStorage.getCandidates();
    const rounds = ironStorage.getRounds();
    return {
      studentCount,
      students,
      drives,
      applications,
      placements,
      batches,
      batchStudents,
      evaluations,
      roundResults,
      candidates,
      rounds,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncTick]);

  const {
    studentCount,
    drives,
    applications,
    placements,
    batches,
    batchStudents,
    evaluations,
    roundResults,
    candidates,
    rounds,
  } = snapshot;

  const todayIst = getIstCalendarDate();

  const metrics = useMemo(() => {
    const batchDriveMap = new Map(batches.map((b) => [b.id, b.driveId]));
    const roundMap = new Map(rounds.map((r) => [r.id, r]));
    const driveMap = new Map(drives.map((d) => [d.id, d]));

    const attendedByDrive = new Map<string, Set<string>>();
    const addSet = (map: Map<string, Set<string>>, k: string, v: string) => {
      let s = map.get(k);
      if (!s) {
        s = new Set();
        map.set(k, s);
      }
      s.add(v);
    };

    batchStudents.forEach((bs) => {
      const dId = batchDriveMap.get(bs.batchId) || roundMap.get(bs.roundId)?.driveId;
      if (dId) addSet(attendedByDrive, dId, bs.studentId);
    });
    evaluations.forEach((ev) => {
      const dId = batchDriveMap.get(ev.batchId);
      if (dId) addSet(attendedByDrive, dId, ev.studentId);
    });
    roundResults.forEach((rr) => addSet(attendedByDrive, rr.driveId, rr.studentId));
    candidates.forEach((c) => {
      if (c.sourceRoundId) addSet(attendedByDrive, c.driveId, c.studentId);
    });

    const appByDrive = new Map<string, number>();
    const uniqueApplicants = new Set<string>();
    applications.forEach((a) => {
      appByDrive.set(a.driveId, (appByDrive.get(a.driveId) || 0) + 1);
      uniqueApplicants.add(a.studentId);
    });

    const placedByDrive = new Map<string, number>();
    const uniquePlaced = new Set<string>();
    const pkgVals: number[] = [];
    placements.forEach((p) => {
      placedByDrive.set(p.driveId, (placedByDrive.get(p.driveId) || 0) + 1);
      uniquePlaced.add(p.studentId);
      addSet(attendedByDrive, p.driveId, p.studentId);
      const drv = driveMap.get(p.driveId);
      const pkg = parsePackageLpa(p.package || drv?.package);
      if (pkg !== null) pkgVals.push(pkg);
    });

    let totalAttended = 0;
    attendedByDrive.forEach((set) => {
      totalAttended += set.size;
    });

    const holdCount = candidates.filter((c) => c.entryStatus === 'HOLD').length;
    const avgPkg = pkgVals.length > 0 ? pkgVals.reduce((a, b) => a + b, 0) / pkgVals.length : null;

    // Status distribution
    const statusOrder: DriveStatus[] = ['ONGOING', 'UPCOMING', 'COMPLETED', 'DRAFT', 'CANCELLED', 'EXPIRED'];
    const statusCounts = statusOrder
      .map((status) => ({
        status,
        label: status.charAt(0) + status.slice(1).toLowerCase(),
        value: drives.filter((d) => d.status === status).length,
        color: DRIVE_STATUS_COLORS[status],
      }))
      .filter((item) => item.value > 0);

    const activeDrives = drives.filter((d) => d.status === 'UPCOMING' || d.status === 'ONGOING');
    const ongoingDrives = drives.filter((d) => d.status === 'ONGOING');
    const upcomingDrives = drives
      .filter((d) => d.status === 'UPCOMING' || d.status === 'ONGOING')
      .sort((a, b) => (a.driveDate || '9999').localeCompare(b.driveDate || '9999'));
    const completedDrives = drives.filter((d) => d.status === 'COMPLETED');
    const expiringDrives = drives.filter((d) => {
      if (!d.retentionExpiresAt) return false;
      const diffDays = getCalendarDayDifference(todayIst, d.retentionExpiresAt.split('T')[0]);
      return diffDays <= 30;
    });

    // Enriched drive list for table & pulse chart
    const driveMetrics = drives.map((d) => {
      const applied = appByDrive.get(d.id) || 0;
      const attended = attendedByDrive.get(d.id)?.size || 0;
      const selected = placedByDrive.get(d.id) || 0;
      const yieldPct = applied > 0 ? (selected / applied) * 100 : 0;
      return {
        drive: d,
        shortName: formatShortCompany(d.companyName, 12),
        applied,
        attended,
        selected,
        yieldPct,
      };
    });

    // Monthly recruitment pulse
    const monthlyMap = new Map<
      string,
      { month: string; label: string; drives: number; applied: number; attended: number; selected: number }
    >();
    const ensureMonth = (driveDate?: string) => {
      const m = driveDate && /^\d{4}-\d{2}/.test(driveDate) ? driveDate.slice(0, 7) : 'Undated';
      let item = monthlyMap.get(m);
      if (!item) {
        item = { month: m, label: formatMonthLabel(m), drives: 0, applied: 0, attended: 0, selected: 0 };
        monthlyMap.set(m, item);
      }
      return item;
    };

    driveMetrics.forEach((dm) => {
      const mo = ensureMonth(dm.drive.driveDate);
      mo.drives += 1;
      mo.applied += dm.applied;
      mo.attended += dm.attended;
      mo.selected += dm.selected;
    });

    const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) => {
      if (a.month === 'Undated') return 1;
      if (b.month === 'Undated') return -1;
      return a.month.localeCompare(b.month);
    });

    const chronologicalDriveMetrics = [...driveMetrics]
      .sort((a, b) => (a.drive.driveDate || '9999').localeCompare(b.drive.driveDate || '9999'))
      .slice(-8);

    // Recent placements
    const recentPlacements: Array<Placement & { companyName: string }> = [...placements]
      .sort((a, b) => (b.selectedAt || '').localeCompare(a.selectedAt || ''))
      .slice(0, 6)
      .map((p) => ({
        ...p,
        companyName: p.companyName || driveMap.get(p.driveId)?.companyName || 'Drive',
      }));

    // Hero Sparklines
    const datedMonths = monthlySeries.filter((m) => m.month !== 'Undated');
    const useMonthly = datedMonths.length >= 2;

    const studentReachSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({ label: m.label, value: m.applied }))
      : chronologicalDriveMetrics.map((dm) => ({ label: dm.shortName, value: dm.applied }));

    const drivesStatusBars: SparkPoint[] = statusCounts.map((s) => ({
      label: s.label,
      value: s.value,
    }));

    const selectedSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({ label: m.label, value: m.selected }))
      : chronologicalDriveMetrics.map((dm) => ({ label: dm.shortName, value: dm.selected }));

    const placementRateSeries: SparkPoint[] = useMonthly
      ? datedMonths.map((m) => ({
          label: m.label,
          value: studentCount > 0 ? Number(((m.selected / studentCount) * 100).toFixed(1)) : 0,
        }))
      : chronologicalDriveMetrics.map((dm) => ({
          label: dm.shortName,
          value: Number(dm.yieldPct.toFixed(1)),
        }));

    return {
      appByDrive,
      attendedByDrive,
      placedByDrive,
      totalApplications: applications.length,
      uniqueApplicants: uniqueApplicants.size,
      totalAttended,
      totalPlaced: placements.length,
      uniquePlaced: uniquePlaced.size,
      holdCount,
      avgPkg,
      statusCounts,
      activeDrives,
      ongoingDrives,
      upcomingDrives,
      completedDrives,
      expiringDrives,
      driveMetrics,
      monthlySeries,
      chronologicalDriveMetrics,
      recentPlacements,
      studentReachDelta: computeTrendDelta(studentReachSeries.map((p) => p.value)),
      studentReachSeries,
      drivesStatusBars,
      selectedSeries,
      selectedDelta: computeTrendDelta(selectedSeries.map((p) => p.value)),
      placementRateDelta: computeTrendDelta(placementRateSeries.map((p) => p.value), '%'),
    };
  }, [
    studentCount,
    drives,
    applications,
    placements,
    batches,
    batchStudents,
    evaluations,
    roundResults,
    candidates,
    rounds,
    todayIst,
  ]);

  const placementRateNum =
    studentCount > 0 ? (metrics.uniquePlaced / studentCount) * 100 : 0;

  const funnelStages: FunnelStage[] = useMemo(
    () => [
      {
        id: 'ov-applied',
        label: 'Applications',
        sublabel: `${metrics.uniqueApplicants.toLocaleString()} unique`,
        count: metrics.totalApplications,
        color: IRON_PALETTE.forest,
      },
      {
        id: 'ov-attended',
        label: 'Attended Rounds',
        sublabel: 'Active participation',
        count: metrics.totalAttended,
        color: IRON_PALETTE.moss,
      },
      {
        id: 'ov-selected',
        label: 'Final Offers',
        sublabel: `${metrics.uniquePlaced.toLocaleString()} unique placed`,
        count: metrics.totalPlaced,
        color: IRON_PALETTE.bronze,
      },
    ],
    [metrics.totalApplications, metrics.uniqueApplicants, metrics.totalAttended, metrics.totalPlaced, metrics.uniquePlaced]
  );

  // Filtered drives for the interactive directory
  const filteredDrives = useMemo(() => {
    const q = driveSearch.trim().toLowerCase();
    return metrics.driveMetrics
      .filter(({ drive: d }) => {
        if (driveTab === 'ACTIVE' && d.status !== 'UPCOMING' && d.status !== 'ONGOING') return false;
        if (driveTab === 'COMPLETED' && d.status !== 'COMPLETED') return false;
        if (driveTab === 'DRAFT' && d.status !== 'DRAFT') return false;
        if (driveTab === 'CANCELLED' && d.status !== 'CANCELLED') return false;
        if (q) {
          const hay = `${d.companyName} ${d.jobRole} ${d.location || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.drive.driveDate || '').localeCompare(a.drive.driveDate || ''));
  }, [metrics.driveMetrics, driveTab, driveSearch]);

  const pulseChartData: Array<{
    id?: string;
    label: string;
    fullName?: string;
    applied: number;
    attended: number;
    selected: number;
  }> =
    pulseMode === 'month'
      ? metrics.monthlySeries.map((m) => ({
          label: m.label,
          applied: m.applied,
          attended: m.attended,
          selected: m.selected,
        }))
      : metrics.chronologicalDriveMetrics.map((dm) => ({
          id: dm.drive.id,
          label: dm.shortName,
          fullName: dm.drive.companyName,
          applied: dm.applied,
          attended: dm.attended,
          selected: dm.selected,
        }));

  const handleStatusSliceClick = (status: DriveStatus) => {
    if (status === 'UPCOMING' || status === 'ONGOING') setDriveTab('ACTIVE');
    else if (status === 'COMPLETED') setDriveTab('COMPLETED');
    else if (status === 'DRAFT') setDriveTab('DRAFT');
    else if (status === 'CANCELLED') setDriveTab('CANCELLED');
    else setDriveTab('ALL');
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Band */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#DDE3DA] pb-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#395144]">
            Placement Overview
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525E54]">
            <span className="font-mono tabular-nums">{drives.length} drives</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {metrics.totalApplications.toLocaleString()} applications
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {metrics.totalPlaced.toLocaleString()} offers
            </span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="font-mono text-[#6B776D] hidden sm:inline">IST {todayIst}</span>
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('tpo-global-analytics')}
            className="iron-btn-secondary inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1.5 px-3.5 text-xs whitespace-nowrap shrink-0"
          >
            <Globe className="h-3.5 w-3.5 text-[#4E6C50]" />
            <span>Global Analytics</span>
          </button>
          <button
            type="button"
            onClick={onCreateDrive}
            className="iron-btn-primary inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1.5 px-4 text-xs whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Create Drive</span>
          </button>
        </div>
      </div>

      {/* 4 Interactive Hero KPI Trend Cards (2×2 on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <HeroMetricCard
          title="Student Master DB"
          value={studentCount.toLocaleString()}
          metaText={`${metrics.uniqueApplicants.toLocaleString()} applied`}
          delta={metrics.studentReachDelta}
          variant="area"
          series={metrics.studentReachSeries}
          accentColor={IRON_PALETTE.forest}
        />

        <HeroMetricCard
          title="Active Drives"
          value={metrics.activeDrives.length.toString()}
          metaText={`${metrics.ongoingDrives.length} live · ${metrics.completedDrives.length} done`}
          delta={{
            direction: metrics.activeDrives.length > 0 ? 'up' : 'flat',
            pctChange: null,
            absChange: metrics.activeDrives.length,
            label: `${metrics.ongoingDrives.length} live`,
            comparisonNote: `${drives.length} total drives`,
          }}
          variant="bar"
          series={metrics.drivesStatusBars}
          accentColor={IRON_PALETTE.moss}
        />

        <HeroMetricCard
          title="Placed Offers"
          value={metrics.totalPlaced.toLocaleString()}
          metaText={`${metrics.uniquePlaced.toLocaleString()} unique placed`}
          delta={metrics.selectedDelta}
          variant="line"
          series={metrics.selectedSeries}
          accentColor={IRON_PALETTE.bronze}
        />

        <HeroMetricCard
          title="Placement Rate"
          value={placementRateNum.toFixed(1)}
          unit="%"
          metaText={metrics.avgPkg !== null ? `Avg ${metrics.avgPkg.toFixed(1)} LPA` : 'Batch coverage'}
          delta={metrics.placementRateDelta}
          variant="gauge"
          gaugePct={placementRateNum}
          gaugeLabel={`${placementRateNum.toFixed(1)}%`}
        />
      </div>

      {/* Retention Expiry Alert Strip (if any drives <= 30 days) */}
      {metrics.expiringDrives.length > 0 && (
        <div className="iron-panel-warm p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="h-4.5 w-4.5 text-[#765B30] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-xs font-bold text-[#4A3615]">
                Retention Expiry Notice · {metrics.expiringDrives.length}{' '}
                {metrics.expiringDrives.length === 1 ? 'drive' : 'drives'} due
              </h2>
              <p className="text-[11.5px] text-[#6A4F22] mt-0.5 line-clamp-2 sm:line-clamp-none">
                {metrics.expiringDrives.map((d) => d.companyName).join(', ')} — download complete ZIP archive before cleanup.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tpo-expiry')}
            className="min-h-10 sm:min-h-9 px-3.5 text-xs font-semibold text-[#4A3615] bg-white hover:bg-[#F7F3E3] border border-[#CBB682] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Review Expiry
          </button>
        </div>
      )}

      {/* Operations Pulse Row: Live Combo Chart + Drive Health Donut & Action Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Live Recruitment Pulse */}
        <div className="lg:col-span-7 iron-card p-3.5 sm:p-5 flex flex-col gap-3 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                <TrendingUp className="h-4 w-4 text-[#4E6C50]" />
                <span>Recruitment Pulse</span>
              </div>
              <p className="mt-0.5 text-xs text-[#525E54]">
                {pulseMode === 'month'
                  ? 'Applications, attendance, and offers by month.'
                  : 'Recent drives · tap any bar to open drive analytics.'}
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setPulseMode('month')}
                className={`min-h-8 sm:min-h-7 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                  pulseMode === 'month'
                    ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                    : 'text-[#525E54] hover:text-[#1F2B24]'
                }`}
              >
                By month
              </button>
              <button
                type="button"
                onClick={() => setPulseMode('drive')}
                className={`min-h-8 sm:min-h-7 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                  pulseMode === 'drive'
                    ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                    : 'text-[#525E54] hover:text-[#1F2B24]'
                }`}
              >
                By drive
              </button>
            </div>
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
          </div>

          {pulseChartData.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-14 text-xs text-[#525E54]">
              Create a drive to start tracking recruitment momentum.
            </div>
          ) : (
            <div className="h-[220px] sm:h-[250px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={pulseChartData}
                  margin={{ top: 8, right: 10, left: -16, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="dashAppliedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={IRON_PALETTE.softSage} stopOpacity={0.38} />
                      <stop offset="100%" stopColor={IRON_PALETTE.softSage} stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#EEF1EC" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#525E54', fontSize: 10 }}
                    stroke="#DDE3DA"
                  />
                  <YAxis
                    tick={{ fill: '#525E54', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
                    stroke="none"
                    allowDecimals={false}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0]?.payload as {
                        label: string;
                        fullName?: string;
                        applied: number;
                        attended: number;
                        selected: number;
                      };
                      return (
                        <IronTooltipBox
                          title={pt.fullName || pt.label}
                          rows={[
                            { label: 'Applied', value: pt.applied.toLocaleString(), color: IRON_PALETTE.softSage },
                            { label: 'Attended', value: pt.attended.toLocaleString(), color: IRON_PALETTE.moss },
                            { label: 'Selected', value: pt.selected.toLocaleString(), color: IRON_PALETTE.bronze },
                          ]}
                        />
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="applied"
                    stroke={IRON_PALETTE.softSage}
                    strokeWidth={2}
                    fill="url(#dashAppliedGrad)"
                  />
                  <Bar
                    dataKey="attended"
                    fill={IRON_PALETTE.moss}
                    radius={[4, 4, 0, 0]}
                    barSize={18}
                    className={pulseMode === 'drive' ? 'cursor-pointer' : undefined}
                    onClick={(bar) => {
                      if (pulseMode !== 'drive') return;
                      const id = (bar as unknown as { id?: string })?.id;
                      if (id) onNavigate('tpo-analytics', id);
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="selected"
                    stroke={IRON_PALETTE.bronze}
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: IRON_PALETTE.bronze, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Drive Status Donut + Quick Operational Action Rows */}
        <div className="lg:col-span-5 iron-card p-3.5 sm:p-5 flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-3">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                <PieChartIcon className="h-4 w-4 text-[#AA8B56]" />
                <span>Drive Portfolio Status</span>
              </div>
              <p className="mt-0.5 text-xs text-[#525E54]">
                Tap any status to filter the drives list below.
              </p>
            </div>

            {metrics.statusCounts.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#525E54]">No drives created yet.</p>
            ) : (
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="relative h-32 w-32 sm:h-36 sm:w-36 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.statusCounts}
                        dataKey="value"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={38}
                        outerRadius={58}
                        paddingAngle={2}
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                        onClick={(entry) => {
                          const st = (entry as unknown as { status?: DriveStatus })?.status;
                          if (st) handleStatusSliceClick(st);
                        }}
                        className="cursor-pointer"
                      >
                        {metrics.statusCounts.map((s) => (
                          <Cell key={s.status} fill={s.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const s = payload[0]?.payload as (typeof metrics.statusCounts)[number];
                          return (
                            <IronTooltipBox
                              title={s.label}
                              rows={[{ label: 'Drives', value: s.value.toString(), color: s.color }]}
                            />
                          );
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono tabular-nums text-lg font-bold text-[#1F2B24]">
                      {drives.length}
                    </span>
                    <span className="text-[10px] text-[#525E54]">Total</span>
                  </div>
                </div>

                <div className="flex-1 min-w-0 space-y-1 text-xs">
                  {metrics.statusCounts.map((s) => (
                    <button
                      key={s.status}
                      type="button"
                      onClick={() => handleStatusSliceClick(s.status)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 hover:bg-[#F6F7F4] transition-colors text-left"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="truncate text-[#1F2B24] font-medium">{s.label}</span>
                      </span>
                      <span className="font-mono tabular-nums font-bold text-[#395144] shrink-0">
                        {s.value}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Hairline-separated quick operational jumps (no nested cards) */}
          <div className="border-t border-[#DDE3DA] pt-3 divide-y divide-[#EEF1EC] text-xs">
            <button
              type="button"
              onClick={() => onNavigate('tpo-students')}
              className="flex w-full min-h-10 items-center justify-between py-2 text-left hover:text-[#395144] transition-colors"
            >
              <span className="flex items-center gap-2 text-[#1F2B24] font-medium">
                <Users className="h-3.5 w-3.5 text-[#4E6C50]" />
                <span>Manage Student Master DB</span>
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px] text-[#525E54]">
                {studentCount.toLocaleString()}
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('tpo-placements')}
              className="flex w-full min-h-10 items-center justify-between py-2 text-left hover:text-[#395144] transition-colors"
            >
              <span className="flex items-center gap-2 text-[#1F2B24] font-medium">
                <Award className="h-3.5 w-3.5 text-[#AA8B56]" />
                <span>Placed Students Registry</span>
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px] text-[#765B30] font-semibold">
                {metrics.totalPlaced.toLocaleString()}
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('tpo-global-analytics')}
              className="flex w-full min-h-10 items-center justify-between py-2 text-left hover:text-[#395144] transition-colors"
            >
              <span className="flex items-center gap-2 text-[#1F2B24] font-medium">
                <Globe className="h-3.5 w-3.5 text-[#4E6C50]" />
                <span>
                  Cross-Drive Analytics{metrics.holdCount > 0 ? ` · ${metrics.holdCount} on hold` : ''}
                </span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-[#525E54]" />
            </button>
          </div>
        </div>
      </div>

      {/* Placement Snapshot Row: Compact Funnel + Upcoming / Recent Offers Switcher */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                <Layers className="h-4 w-4 text-[#4E6C50]" />
                <span>Overall Funnel Snapshot</span>
              </div>
              <p className="mt-0.5 text-xs text-[#525E54]">
                Applications → attended rounds → final offers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tpo-global-analytics')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#395144] hover:text-[#4E6C50] whitespace-nowrap shrink-0"
            >
              <span>Full view</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <ConversionFunnel
            stages={funnelStages}
            compact
            emptyMessage="No applications recorded yet across campus drives."
          />
        </div>

        {/* Upcoming Drives | Recent Offers interactive panel */}
        <div className="lg:col-span-6 iron-card p-3.5 sm:p-5 flex flex-col gap-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#395144]">
                <Clock className="h-4 w-4 text-[#AA8B56]" />
                <span>
                  {spotlightTab === 'upcoming' ? 'Active & Upcoming Schedule' : 'Latest Confirmed Offers'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#525E54]">
                {spotlightTab === 'upcoming'
                  ? 'Tap any drive to open analytics or manage rounds.'
                  : 'Most recently finalized student selections.'}
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setSpotlightTab('upcoming')}
                className={`min-h-8 sm:min-h-7 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                  spotlightTab === 'upcoming'
                    ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                    : 'text-[#525E54]'
                }`}
              >
                Upcoming ({metrics.upcomingDrives.length})
              </button>
              <button
                type="button"
                onClick={() => setSpotlightTab('offers')}
                className={`min-h-8 sm:min-h-7 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                  spotlightTab === 'offers'
                    ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                    : 'text-[#525E54]'
                }`}
              >
                Offers ({metrics.recentPlacements.length})
              </button>
            </div>
          </div>

          {spotlightTab === 'upcoming' ? (
            metrics.upcomingDrives.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-10 text-center text-xs text-[#525E54]">
                <p>No active or upcoming drives scheduled.</p>
                <button
                  type="button"
                  onClick={onCreateDrive}
                  className="mt-2.5 inline-flex min-h-9 items-center gap-1 rounded-lg bg-[#395144] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> Schedule drive
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#EEF1EC] text-xs my-auto">
                {metrics.upcomingDrives.slice(0, 5).map((d) => {
                  const apps = metrics.appByDrive.get(d.id) || 0;
                  const diff = d.driveDate ? getCalendarDayDifference(todayIst, d.driveDate) : null;
                  const dayHint =
                    diff === 0
                      ? 'Today'
                      : diff === 1
                      ? 'Tomorrow'
                      : diff !== null && diff > 1
                      ? `In ${diff}d`
                      : diff !== null && diff < 0
                      ? `${Math.abs(diff)}d ago`
                      : d.driveDate || 'TBD';
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onNavigate('tpo-drives', d.id)}
                      className="flex w-full min-h-[54px] items-center justify-between gap-3 py-2.5 text-left hover:bg-[#F9FAF7] px-1.5 rounded-lg transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#1F2B24] truncate">{d.companyName}</div>
                        <div className="mt-0.5 text-[11px] text-[#525E54] truncate">
                          {d.jobRole} · {d.package || 'Package TBD'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono tabular-nums text-[11px] font-bold text-[#395144]">
                          {dayHint}
                        </div>
                        <div className="font-mono tabular-nums text-[10.5px] text-[#6B776D]">
                          {apps} applied
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : metrics.recentPlacements.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#DDE3DA] bg-[#F9FAF7] py-10 text-xs text-[#525E54]">
              No finalized placement offers recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF1EC] text-xs my-auto">
              {metrics.recentPlacements.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onNavigate('tpo-placements')}
                  className="flex w-full min-h-[54px] items-center justify-between gap-3 py-2.5 text-left hover:bg-[#F9FAF7] px-1.5 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#1F2B24] truncate">
                      {p.studentName}{' '}
                      <span className="font-mono font-normal text-[11px] text-[#6B776D]">
                        · {p.branch}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#525E54] truncate">
                      {p.companyName}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums text-[11px] font-bold text-[#765B30]">
                      {p.package || '—'}
                    </div>
                    <div className="font-mono text-[10px] text-[#6B776D]">Selected</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Interactive Current Placement Drives Directory */}
      <div className="iron-card p-3.5 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#395144]">Current Placement Drives</h2>
            <p className="mt-0.5 text-xs text-[#525E54]">
              {filteredDrives.length} of {drives.length} drives shown.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tpo-drives')}
            className="inline-flex items-center gap-1 self-start sm:self-auto text-xs font-semibold text-[#395144] hover:text-[#4E6C50]"
          >
            <span>Open full Drives manager</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Search + Filter Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6B776D]" />
            <input
              type="text"
              value={driveSearch}
              onChange={(e) => setDriveSearch(e.target.value)}
              placeholder="Search company or role..."
              className="iron-input h-10 sm:h-9 w-full pl-8 pr-8 text-xs"
            />
            {driveSearch && (
              <button
                type="button"
                onClick={() => setDriveSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#6B776D] hover:text-[#1F2B24]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="overflow-x-auto max-w-full -mx-0.5 px-0.5 pb-0.5">
            <div className="inline-flex rounded-lg bg-[#EEF1EC] p-0.5 text-xs min-w-max">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'ACTIVE', label: 'Active' },
                  { id: 'COMPLETED', label: 'Completed' },
                  { id: 'DRAFT', label: 'Draft' },
                  { id: 'CANCELLED', label: 'Cancelled' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDriveTab(t.id)}
                  className={`min-h-8 sm:min-h-7 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                    driveTab === t.id
                      ? 'bg-white font-semibold text-[#395144] shadow-2xs'
                      : 'text-[#525E54] hover:text-[#1F2B24]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Mobile Stacked Cards (< md) */}
        <div className="space-y-2.5 md:hidden">
          {filteredDrives.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD4C7] bg-[#F9FAF7] px-5 py-10 text-center">
              <p className="text-xs font-semibold text-[#1F2B24]">
                {drives.length === 0 ? 'No recruitment drives yet' : 'No drives match this filter'}
              </p>
              {drives.length === 0 && (
                <button
                  type="button"
                  onClick={onCreateDrive}
                  className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#395144] px-4 py-2 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create your first drive
                </button>
              )}
            </div>
          ) : (
            filteredDrives.map(({ drive: d, applied, attended, selected, yieldPct }) => (
              <div
                key={d.id}
                className="rounded-xl border border-[#DDE3DA] bg-[#FCFDFB] p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#395144] truncate">
                      {d.companyName}
                    </div>
                    <div className="text-xs text-[#525E54] truncate">{d.jobRole}</div>
                  </div>
                  <StatusBadge status={d.status} />
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#525E54] font-mono tabular-nums">
                  <span className="text-[#1F2B24]">{d.driveDate || 'TBD'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#765B30]">{d.package || '—'}</span>
                  <span aria-hidden="true">·</span>
                  <span>CGPA {d.minimumCgpa.toFixed(1)}+</span>
                </div>

                {/* Inline Mini Progress & Counters */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#525E54]">
                    <span>
                      {applied} applied · {attended} attended ·{' '}
                      <strong className="text-[#395144]">{selected} selected</strong>
                    </span>
                    <span className="font-semibold text-[#765B30]">{yieldPct.toFixed(0)}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#EEF1EC] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${applied > 0 ? Math.min(100, Math.max(selected > 0 ? 4 : 0, yieldPct)) : 0}%`,
                        backgroundColor:
                          yieldPct >= 20 ? IRON_PALETTE.forest : yieldPct > 0 ? IRON_PALETTE.bronze : IRON_PALETTE.mist,
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#EEF1EC]">
                  <button
                    type="button"
                    onClick={() => {
                      setCredentialsDrive(d);
                      setIsCredentialsOpen(true);
                    }}
                    className="min-h-10 px-2 text-xs text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg inline-flex items-center justify-center gap-1"
                  >
                    <Key className="w-3.5 h-3.5" />
                    <span>Creds</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('tpo-analytics', d.id)}
                    className="min-h-10 px-2 text-xs font-medium text-[#395144] bg-white border border-[#CBD4C7] rounded-lg inline-flex items-center justify-center"
                  >
                    Analytics
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('tpo-drives', d.id)}
                    className="min-h-10 px-2 text-xs font-semibold text-white bg-[#395144] rounded-lg inline-flex items-center justify-center"
                  >
                    Manage
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table (md+) */}
        <div className="hidden md:block border border-[#DDE3DA] rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[780px]">
            <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Company &amp; Role</th>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Package</th>
                <th className="py-2.5 px-3">Pipeline (App · Att · Sel)</th>
                <th className="py-2.5 px-3">Yield</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE3DA]">
              {filteredDrives.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center">
                    <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF1EC] text-[#395144]">
                      <Briefcase className="h-5 w-5" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-[#1F2B24]">
                      {drives.length === 0 ? 'No placement drives yet' : 'No matching drives'}
                    </p>
                    {drives.length === 0 && (
                      <button
                        type="button"
                        onClick={onCreateDrive}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#395144] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#4E6C50]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Create your first drive
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredDrives.map(({ drive: d, applied, attended, selected, yieldPct }) => {
                  const yieldColor =
                    yieldPct >= 25
                      ? IRON_PALETTE.forest
                      : yieldPct >= 10
                      ? IRON_PALETTE.moss
                      : yieldPct > 0
                      ? IRON_PALETTE.bronze
                      : IRON_PALETTE.terracotta;
                  return (
                    <tr key={d.id} className="hover:bg-[#F9FAF7]">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-[#395144]">{d.companyName}</div>
                        <div className="text-[#525E54] text-[11px]">{d.jobRole}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#3E4A40]">
                        {d.driveDate || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums font-medium text-[#1F2B24]">
                        {d.package || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#525E54]">
                        {applied} · <span className="text-[#4E6C50]">{attended}</span> ·{' '}
                        <strong className="text-[#395144]">{selected}</strong>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-14 rounded-full bg-[#EEF1EC] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, yieldPct)}%`,
                                backgroundColor: yieldColor,
                              }}
                            />
                          </div>
                          <span
                            className="font-mono tabular-nums text-[11px] font-semibold"
                            style={{ color: yieldColor }}
                          >
                            {yieldPct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCredentialsDrive(d);
                              setIsCredentialsOpen(true);
                            }}
                            className="p-1.5 text-[#525E54] hover:text-[#395144] rounded hover:bg-[#EEF1EC]"
                            title="View Coordinator & HR Credentials"
                          >
                            <Key className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[#C5CFC1]">·</span>
                          <button
                            type="button"
                            onClick={() => onNavigate('tpo-drives', d.id)}
                            className="text-xs font-medium text-[#3E4A40] hover:text-[#395144] hover:underline"
                          >
                            Manage
                          </button>
                          <span className="text-[#C5CFC1]">·</span>
                          <button
                            type="button"
                            onClick={() => onNavigate('tpo-analytics', d.id)}
                            className="text-xs font-medium text-[#3E4A40] hover:text-[#395144] hover:underline"
                          >
                            Analytics
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREDENTIALS VIEW MODAL */}
      <Modal
        isOpen={isCredentialsOpen}
        onClose={() => setIsCredentialsOpen(false)}
        title={`Recruiter Credentials: ${credentialsDrive?.companyName}`}
        subtitle="Single coordinator account and single HR account per drive"
        maxWidth="max-w-md"
      >
        {credentialsDrive && (() => {
          const creds = ironStorage.getDriveCredentials(credentialsDrive);
          return (
            <div className="space-y-4 text-xs">
              <div className="p-3 border border-[#DDE3DA] rounded-lg space-y-2 bg-[#F6F7F4]">
                <div className="font-semibold text-[#1F2B24] flex items-center justify-between">
                  <span>Student Coordinator Account</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        `Username: ${creds.coordinatorUsername}\nPassword: ${creds.coordinatorPassword}`,
                        'coord'
                      )
                    }
                    className="min-h-8 px-2 text-[#525E54] hover:text-[#395144] flex items-center gap-1 rounded"
                  >
                    {copiedKey === 'coord' ? (
                      <Check className="w-3.5 h-3.5 text-[#395144]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === 'coord' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="font-mono text-[#3E4A40] break-all">
                  User: <strong className="text-[#1F2B24]">{creds.coordinatorUsername}</strong>
                </div>
                <div className="font-mono text-[#3E4A40] break-all">
                  Pass: <strong className="text-[#1F2B24]">{creds.coordinatorPassword}</strong>
                </div>
                <p className="text-[11px] text-[#525E54] pt-1 border-t border-[#DDE3DA]">
                  Coordinators create batches and assign applicants for {credentialsDrive.companyName}.
                </p>
              </div>

              <div className="p-3 border border-[#DDE3DA] rounded-lg space-y-2 bg-[#F6F7F4]">
                <div className="font-semibold text-[#1F2B24] flex items-center justify-between">
                  <span>Company HR Account</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        `Username: ${creds.hrUsername}\nPassword: ${creds.hrPassword}`,
                        'hr'
                      )
                    }
                    className="min-h-8 px-2 text-[#525E54] hover:text-[#395144] flex items-center gap-1 rounded"
                  >
                    {copiedKey === 'hr' ? (
                      <Check className="w-3.5 h-3.5 text-[#395144]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === 'hr' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="font-mono text-[#3E4A40] break-all">
                  User: <strong className="text-[#1F2B24]">{creds.hrUsername}</strong>
                </div>
                <div className="font-mono text-[#3E4A40] break-all">
                  Pass: <strong className="text-[#1F2B24]">{creds.hrPassword}</strong>
                </div>
                <p className="text-[11px] text-[#525E54] pt-1 border-t border-[#DDE3DA]">
                  Restricted to evaluate batches of {credentialsDrive.companyName} only.
                </p>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setIsCredentialsOpen(false)}
                  className="min-h-10 sm:min-h-9 w-full sm:w-auto px-5 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg"
                >
                  Done
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
