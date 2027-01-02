import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Key,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Drive } from '../../types';
import { ironStorage } from '../../services/storage';
import { getCalendarDayDifference, getIstCalendarDate } from '../../utils/date';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';

interface TpoDashboardProps {
  onNavigate: (view: string, driveId?: string) => void;
  onCreateDrive: () => void;
}

type DriveTabFilter = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'DRAFT' | 'CANCELLED';

export const TpoDashboard: React.FC<TpoDashboardProps> = ({
  onNavigate,
  onCreateDrive,
}) => {
  const [syncTick, setSyncTick] = useState(0);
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

  const { studentCount, drives, placements } = useMemo(() => {
    const activeDrivesList = ironStorage.getDrives();
    const activeDriveIds = new Set(activeDrivesList.map((d) => d.id));
    return {
      studentCount: ironStorage.getStudentCount(),
      drives: activeDrivesList,
      placements: ironStorage.getPlacements().filter((p) => activeDriveIds.has(p.driveId)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncTick]);

  const activeDrives = drives.filter((d) => d.status === 'UPCOMING' || d.status === 'ONGOING');
  const completedDrives = drives.filter((d) => d.status === 'COMPLETED');
  const totalPlaced = placements.length;
  const uniquePlaced = new Set(placements.map((p) => p.studentId)).size;
  const placementRate = studentCount > 0 ? ((uniquePlaced / studentCount) * 100).toFixed(1) : '0.0';

  // Drives approaching 6-month retention cutoff
  const todayIst = getIstCalendarDate();
  const expiringDrives = drives.filter((d) => {
    if (!d.retentionExpiresAt) return false;
    const diffDays = getCalendarDayDifference(todayIst, d.retentionExpiresAt.split('T')[0]);
    return diffDays <= 30;
  });

  const filteredDrives = useMemo(() => {
    const q = driveSearch.trim().toLowerCase();
    return drives
      .filter((d) => {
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
      .sort((a, b) => (b.driveDate || '').localeCompare(a.driveDate || ''));
  }, [drives, driveTab, driveSearch]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#DDE3DA] pb-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#395144]">
            Placement Overview
          </h1>
          <p className="text-xs text-[#525E54] mt-1">
            Campus recruitment numbers and active drive management.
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

      {/* Clean Number KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('tpo-students')}
          className="iron-card p-3.5 sm:p-4 text-left hover:border-[#C3CEC0] transition-colors min-w-0"
        >
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1.5">
            <span className="truncate">Student Master DB</span>
            <Users className="w-4 h-4 text-[#6B776D] shrink-0" />
          </div>
          <div className="text-2xl sm:text-[26px] font-bold font-mono text-[#395144] tabular-nums leading-tight">
            {studentCount.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1">Registered students</div>
        </button>

        <button
          type="button"
          onClick={() => setDriveTab('ACTIVE')}
          className="iron-card p-3.5 sm:p-4 text-left hover:border-[#C3CEC0] transition-colors min-w-0"
        >
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1.5">
            <span className="truncate">Active Drives</span>
            <Briefcase className="w-4 h-4 text-[#6B776D] shrink-0" />
          </div>
          <div className="text-2xl sm:text-[26px] font-bold font-mono text-[#395144] tabular-nums leading-tight">
            {activeDrives.length.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1">Upcoming &amp; ongoing</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tpo-placements')}
          className="iron-card p-3.5 sm:p-4 text-left hover:border-[#C3CEC0] transition-colors min-w-0"
        >
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1.5">
            <span className="truncate">Placed Offers</span>
            <CheckCircle2 className="w-4 h-4 text-[#4E6C50] shrink-0" />
          </div>
          <div className="text-2xl sm:text-[26px] font-bold font-mono text-[#395144] tabular-nums leading-tight">
            {totalPlaced.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1 font-mono tabular-nums">
            {placementRate}% unique placed
          </div>
        </button>

        <button
          type="button"
          onClick={() => setDriveTab('COMPLETED')}
          className="iron-card p-3.5 sm:p-4 text-left hover:border-[#C3CEC0] transition-colors min-w-0"
        >
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1.5">
            <span className="truncate">Completed Drives</span>
            <Award className="w-4 h-4 text-[#AA8B56] shrink-0" />
          </div>
          <div className="text-2xl sm:text-[26px] font-bold font-mono text-[#395144] tabular-nums leading-tight">
            {completedDrives.length.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1 font-mono tabular-nums">
            {drives.length.toLocaleString()} total drives
          </div>
        </button>
      </div>

      {/* 6-Month Data Expiry Warning Banner */}
      {expiringDrives.length > 0 && (
        <div className="iron-panel-warm p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4.5 h-4.5 text-[#765B30] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-xs font-bold text-[#4A3615]">
                Retention Expiry Notice · {expiringDrives.length}{' '}
                {expiringDrives.length === 1 ? 'drive' : 'drives'} due
              </h2>
              <p className="text-[11.5px] text-[#6A4F22] mt-0.5">
                {expiringDrives.map((d) => d.companyName).join(', ')} — download ZIP archive before safe deletion.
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

      {/* Current Placement Drives */}
      <div className="iron-card p-3.5 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="text-sm font-bold text-[#395144]">Current Placement Drives</h2>
            <p className="text-xs text-[#525E54] mt-0.5 font-mono tabular-nums">
              {filteredDrives.length} of {drives.length} drives
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tpo-drives')}
            className="inline-flex items-center gap-1 self-start sm:self-auto text-xs font-semibold text-[#395144] hover:text-[#4E6C50]"
          >
            <span>View All Drives</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Compact Search + Status Filter Tabs */}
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

          <div className="overflow-x-auto max-w-full pb-0.5">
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

        {/* Mobile Cards (< md) */}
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
            filteredDrives.map((d) => (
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
                  <span className="font-semibold text-[#1F2B24]">{d.package || '—'}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    CGPA {d.minimumCgpa.toFixed(2)} ·{' '}
                    {d.eligibleGender === 'MALE'
                      ? 'Male'
                      : d.eligibleGender === 'FEMALE'
                      ? 'Female'
                      : 'All'}
                  </span>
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
          <table className="w-full text-left text-xs min-w-[700px]">
            <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Company &amp; Role</th>
                <th className="py-2.5 px-3">Drive Date</th>
                <th className="py-2.5 px-3">Package</th>
                <th className="py-2.5 px-3">Criteria</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE3DA]">
              {filteredDrives.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center">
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
                filteredDrives.map((d) => (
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
                    <td className="py-2.5 px-3 text-[#525E54]">
                      CGPA <span className="font-mono">{d.minimumCgpa.toFixed(2)}</span> · BL{' '}
                      <span className="font-mono">
                        {d.backlogRule === 'NOT_APPLICABLE' || d.backlogRule === -1
                          ? 'N/A'
                          : d.backlogRule}
                      </span>{' '}
                      ·{' '}
                      {d.eligibleGender === 'MALE'
                        ? 'Male'
                        : d.eligibleGender === 'FEMALE'
                        ? 'Female'
                        : 'All'}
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
                ))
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
