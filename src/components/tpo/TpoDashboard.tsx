import React, { useState, useEffect } from 'react';
import { Drive, Placement } from '../../types';
import { ironStorage } from '../../services/storage';
import { getCalendarDayDifference, getIstCalendarDate } from '../../utils/date';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { Users, Briefcase, Award, CheckCircle2, AlertTriangle, ArrowRight, Plus, Key, Copy, Check } from 'lucide-react';

interface TpoDashboardProps {
  onNavigate: (view: string, driveId?: string) => void;
  onCreateDrive: () => void;
}

export const TpoDashboard: React.FC<TpoDashboardProps> = ({
  onNavigate,
  onCreateDrive,
}) => {
  const [studentCount, setStudentCount] = useState<number>(() => ironStorage.getStudentCount());
  const [drives, setDrives] = useState<Drive[]>(() => ironStorage.getDrives());
  const [placements, setPlacements] = useState<Placement[]>(() => ironStorage.getPlacements());

  useEffect(() => {
    const unsubscribe = ironStorage.subscribe(() => {
      setStudentCount(ironStorage.getStudentCount());
      setDrives(ironStorage.getDrives());
      setPlacements(ironStorage.getPlacements());
    });
    return unsubscribe;
  }, []);

  const [isCredentialsOpen, setIsCredentialsOpen] = useState(false);
  const [credentialsDrive, setCredentialsDrive] = useState<Drive | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const activeDrives = drives.filter((d) => d.status === 'UPCOMING' || d.status === 'ONGOING');
  const completedDrives = drives.filter((d) => d.status === 'COMPLETED');
  const totalPlaced = placements.length;
  const placementRate = studentCount > 0 ? ((totalPlaced / studentCount) * 100).toFixed(1) : '0';

  // Check drives approaching 6-month data expiry
  const todayIst = getIstCalendarDate();
  const expiringDrives = drives.filter((d) => {
    const diffDays = getCalendarDayDifference(todayIst, d.retentionExpiresAt.split('T')[0]);
    return diffDays <= 30; // within 30 calendar days or overdue
  });

  return (
    <div className="space-y-6">
      {/* Top Banner & Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#DDE3DA] pb-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#395144]">Placement Officer Overview</h1>
          <p className="text-xs text-[#525E54] mt-1">
            Centralized recruitment operations, Master DB administration, and active drive monitoring.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCreateDrive}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg transition-colors w-full sm:w-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Create Drive</span>
          </button>
        </div>
      </div>

      {/* Metric Cards (Anti-slop: High contrast, tabular-nums, single elevation) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 bg-white border border-[#DDE3DA] rounded-lg">
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1">
            <span>Student Master DB</span>
            <Users className="w-4 h-4 text-[#6B776D]" />
          </div>
          <div className="text-2xl font-bold font-mono text-[#395144] tabular-nums">
            {studentCount}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1">Permanent college records</div>
        </div>

        <div className="p-4 bg-white border border-[#DDE3DA] rounded-lg">
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1">
            <span>Active Drives</span>
            <Briefcase className="w-4 h-4 text-[#6B776D]" />
          </div>
          <div className="text-2xl font-bold font-mono text-[#395144] tabular-nums">
            {activeDrives.length}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1">Upcoming & ongoing</div>
        </div>

        <div className="p-4 bg-white border border-[#DDE3DA] rounded-lg">
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1">
            <span>Placed Candidates</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-[#395144] tabular-nums">
            {totalPlaced}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1 font-mono">
            {placementRate}% of registered batch
          </div>
        </div>

        <div className="p-4 bg-white border border-[#DDE3DA] rounded-lg">
          <div className="flex items-center justify-between text-[#525E54] text-xs mb-1">
            <span>Completed Drives</span>
            <Award className="w-4 h-4 text-[#6B776D]" />
          </div>
          <div className="text-2xl font-bold font-mono text-[#395144] tabular-nums">
            {completedDrives.length}
          </div>
          <div className="text-[11px] text-[#525E54] mt-1">Historical placement drives</div>
        </div>
      </div>

      {/* 6-Month Data Expiry Warning Banner (If any drives nearing retention cutoff) */}
      {expiringDrives.length > 0 && (
        <div className="p-4 bg-[#FBF6E6] border border-[#CBB682] rounded-lg flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#765B30] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-xs font-semibold text-[#4A3615]">
                Retention Expiry Notice: {expiringDrives.length} drive(s) approaching 6-month retention cutoff
              </h3>
              <p className="text-xs text-[#6A4F22] mt-0.5">
                {expiringDrives.map((d) => d.companyName).join(', ')} has reached or is nearing the 6-month
                retention threshold. Download complete ZIP archive before proceeding with safe deletion.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tpo-expiry')}
            className="px-3 py-1.5 text-xs font-semibold text-[#4A3615] bg-[#F0EBCE] hover:bg-[#E7D8B1] border border-[#CBB682] rounded transition-colors whitespace-nowrap shrink-0"
          >
            Review Expiry
          </button>
        </div>
      )}

      {/* Active Recruitment Drives Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#395144]">Current Placement Drives</h2>
          <button
            type="button"
            onClick={() => onNavigate('tpo-drives')}
            className="text-xs font-medium text-[#525E54] hover:text-[#395144] flex items-center gap-1"
          >
            <span>View All Drives</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Mobile Drives Overview Cards */}
        <div className="space-y-2.5 md:hidden">
          {drives.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD4C7] bg-white px-5 py-10 text-center">
              <p className="text-sm font-semibold text-[#1F2B24]">No recruitment drives yet</p>
              <button
                type="button"
                onClick={() => onNavigate('tpo-drives')}
                className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#395144] px-4 py-2 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Create your first drive
              </button>
            </div>
          ) : drives.map((d) => (
            <div key={d.id} className="rounded-xl border border-[#DDE3DA] bg-white p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-[#395144] truncate">{d.companyName}</div>
                  <div className="text-xs text-[#525E54] truncate">{d.jobRole}</div>
                </div>
                <StatusBadge status={d.status} />
              </div>
              <div className="text-[11px] text-[#525E54] flex flex-wrap gap-x-3 gap-y-1">
                <span className="font-mono text-[#1F2B24]">{d.driveDate}</span>
                <span className="font-mono font-semibold text-[#1F2B24]">{d.package}</span>
                <span>
                  CGPA {d.minimumCgpa.toFixed(2)} · {d.eligibleGender === 'MALE' ? 'Male' : d.eligibleGender === 'FEMALE' ? 'Female' : 'All'}
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EEF1EC]">
                <button
                  type="button"
                  onClick={() => {
                    setCredentialsDrive(d);
                    setIsCredentialsOpen(true);
                  }}
                  className="min-h-9 px-2.5 py-1 text-xs text-[#3E4A40] border border-[#CBD4C7] rounded-lg inline-flex items-center gap-1"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>Creds</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('tpo-drives', d.id)}
                  className="min-h-9 px-3 py-1 text-xs font-semibold text-[#395144] bg-[#F6F7F4] border border-[#DDE3DA] rounded-lg"
                >
                  Manage
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden md:block border border-[#DDE3DA] bg-white rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[700px]">
            <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Company & Role</th>
                <th className="py-2.5 px-3">Drive Date</th>
                <th className="py-2.5 px-3">Package</th>
                <th className="py-2.5 px-3">Criteria</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE3DA]">
              {drives.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf3e8] text-[#395144]">
                      <Briefcase className="h-5 w-5" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-[#1F2B24]">No placement drives yet</p>
                    <p className="mt-1 text-xs text-[#525E54]">
                      Create a drive to start coordinating your next campus recruitment.
                    </p>
                    <button
                      type="button"
                      onClick={onCreateDrive}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#395144] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4E6C50]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Create your first drive
                    </button>
                  </td>
                </tr>
              ) : drives.map((d) => {
                const apps = ironStorage.getApplications(d.id);
                return (
                  <tr key={d.id} className="hover:bg-[#F6F7F4]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#395144]">{d.companyName}</div>
                      <div className="text-[#525E54] text-[11px]">{d.jobRole}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[#3E4A40]">{d.driveDate}</td>
                    <td className="py-3 px-3 font-mono font-medium text-[#1F2B24]">{d.package}</td>
                    <td className="py-3 px-3 text-[#525E54]">
                      CGPA <span className="font-mono">{d.minimumCgpa.toFixed(2)}</span> · BL <span className="font-mono">{d.backlogRule === 'NOT_APPLICABLE' || d.backlogRule === -1 ? 'N/A' : d.backlogRule}</span> · {d.eligibleGender === 'MALE' ? 'Male' : d.eligibleGender === 'FEMALE' ? 'Female' : 'All'}
                    </td>
                    <td className="py-3 px-3">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCredentialsDrive(d);
                            setIsCredentialsOpen(true);
                          }}
                          className="p-1 text-[#525E54] hover:text-[#395144] rounded hover:bg-[#EEF1EC]"
                          title="View Coordinator & HR Credentials"
                        >
                          <Key className="w-3.5 h-3.5 inline" />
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
              })}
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
              <div className="p-3 border border-[#DDE3DA] rounded space-y-2 bg-[#F6F7F4]">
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
                    className="text-[#525E54] hover:text-[#395144] flex items-center gap-1"
                  >
                    {copiedKey === 'coord' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>Copy</span>
                  </button>
                </div>
                <div className="font-mono text-[#3E4A40]">
                  User: <strong className="text-[#1F2B24]">{creds.coordinatorUsername}</strong>
                </div>
                <div className="font-mono text-[#3E4A40]">
                  Pass: <strong className="text-[#1F2B24]">{creds.coordinatorPassword}</strong>
                </div>
                <p className="text-[11px] text-[#525E54] pt-1 border-t border-[#DDE3DA]">
                  Coordinators create batches and assign applicants for {credentialsDrive.companyName}.
                </p>
              </div>

              <div className="p-3 border border-[#DDE3DA] rounded space-y-2 bg-[#F6F7F4]">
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
                    className="text-[#525E54] hover:text-[#395144] flex items-center gap-1"
                  >
                    {copiedKey === 'hr' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>Copy</span>
                  </button>
                </div>
                <div className="font-mono text-[#3E4A40]">
                  User: <strong className="text-[#1F2B24]">{creds.hrUsername}</strong>
                </div>
                <div className="font-mono text-[#3E4A40]">
                  Pass: <strong className="text-[#1F2B24]">{creds.hrPassword}</strong>
                </div>
                <p className="text-[11px] text-[#525E54] pt-1 border-t border-[#DDE3DA]">
                  Restricted to evaluate batches of {credentialsDrive.companyName} only.
                </p>
              </div>

              <div className="flex justify-end pt-3">
                <button
                  type="button"
                  onClick={() => setIsCredentialsOpen(false)}
                  className="px-4 py-1.5 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] rounded"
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
