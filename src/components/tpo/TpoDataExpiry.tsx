import React, { useState } from 'react';
import { Drive } from '../../types';
import { ironStorage } from '../../services/storage';
import { StatusBadge } from '../common/StatusBadge';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { getCalendarDayDifference, getIstCalendarDate } from '../../utils/date';
import { Modal } from '../common/Modal';
import { TickIcon } from '../common/MotionPrimitives';
import {
  Archive,
  Download,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  FileArchive,
} from 'lucide-react';

interface TpoDataExpiryProps {
  onRefresh: () => void;
}

export const TpoDataExpiry: React.FC<TpoDataExpiryProps> = ({ onRefresh }) => {
  const drives = ironStorage.getDrives();

  const [downloadedDrives, setDownloadedDrives] = useState<Set<string>>(new Set());
  const [tickedDriveId, setTickedDriveId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<Drive | null>(null);
  const [archiveSuccessMessage, setArchiveSuccessMessage] = useState<string | null>(null);
  const [archiveErrorMessage, setArchiveErrorMessage] = useState<string | null>(null);

  const handleDownloadArchive = async (drive: Drive) => {
    setArchiveErrorMessage(null);
    setArchiveSuccessMessage(null);
    setIsGenerating(drive.id);
    try {
      const { zipBlob, fileName } = await ironStorage.generateDriveArchive(drive.id);
      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setDownloadedDrives((prev) => new Set([...prev, drive.id]));
      setTickedDriveId(drive.id);
      window.setTimeout(() => {
        setTickedDriveId((curr) => (curr === drive.id ? null : curr));
      }, 1900);
      setArchiveSuccessMessage(
        `Successfully generated and downloaded complete ZIP archive: ${fileName}. You may now safely confirm permanent deletion of this drive's temporary data.`
      );
    } catch (err: any) {
      setArchiveErrorMessage(`Archive generation failed: ${err.message}`);
    } finally {
      setIsGenerating(null);
    }
  };

  const handleConfirmDeletion = async () => {
    if (!deleteCandidate || isDeleting) return;
    const target = deleteCandidate;
    setArchiveErrorMessage(null);
    setArchiveSuccessMessage(null);
    setIsDeleting(target.id);
    setDeleteCandidate(null);
    try {
      await ironStorage.confirmArchiveAndDeleteDrive(target.id);
      setArchiveSuccessMessage(
        `Drive "${target.companyName}" and all associated rounds, batches, evaluations, applications, and placed-student records for this drive have been permanently deleted from IRON and all TPO analytics. Permanent Student Master DB records remain intact.`
      );
      onRefresh();
    } catch (err: any) {
      setArchiveErrorMessage(`Deletion failed: ${err?.message || 'Unable to delete drive.'}`);
    } finally {
      setIsDeleting(null);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top Header */}
      <div className="border-b border-[#DDE3DA] pb-4">
        <h1 className="text-xl font-bold tracking-tight text-[#395144]">
          1-Year Data Retention &amp; Archival
        </h1>
        <p className="text-xs text-[#525E54] mt-1">
          Enforces IRON compliance rules: Temporary drive operational records expire 1 year after the drive date.
          Download complete verified ZIP backups before initiating permanent drive deletion.
        </p>
      </div>

      {/* Policy Explanation Banner */}
      <div className="p-4 bg-[#F6F7F4] border border-[#DDE3DA] rounded-xl text-xs space-y-1.5">
        <div className="flex items-center gap-2 font-semibold text-[#395144]">
          <ShieldCheck className="w-4 h-4 text-[#3E4A40] shrink-0" />
          <span>Core IRON Data Separation Guarantee (Rule 4, 30, 31, 32)</span>
        </div>
        <p className="text-[#525E54] leading-relaxed">
          1. <strong>Student Master DB</strong> is permanent and is never deleted when a drive expires.<br />
          2. <strong>Drive-Specific Data</strong> (applications, rounds, batches, evaluations, and placed-student records for that drive) are permanently removed from TPO Placed Students Repository and all analytics upon deletion.<br />
          3. Complete download of verified multi-CSV ZIP archive is required prior to database purge.
        </p>
      </div>

      {archiveErrorMessage && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{archiveErrorMessage}</span>
        </div>
      )}

      {archiveSuccessMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{archiveSuccessMessage}</span>
        </div>
      )}

      {/* Mobile Stacked Retention Cards */}
      <div className="space-y-3 md:hidden">
        {drives.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD4C7] bg-white px-5 py-10 text-center text-xs text-[#6B776D]">
            No drives available for archival review.
          </div>
        ) : (
          drives.map((d) => {
            const diffDays = getCalendarDayDifference(getIstCalendarDate(), d.retentionExpiresAt.split('T')[0]);
            const isExpired = diffDays <= 0;
            const isWarning = diffDays > 0 && diffDays <= 30;
            const isDownloaded = downloadedDrives.has(d.id);

            return (
              <div key={d.id} className="rounded-xl border border-[#DDE3DA] bg-white p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#395144] truncate">{d.companyName}</div>
                    <div className="text-[11px] text-[#525E54] truncate">{d.jobRole} · {d.package}</div>
                  </div>
                  {isDownloaded ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      <TickIcon className="w-3 h-3 text-emerald-600" />
                      Downloaded
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#525E54] bg-[#EEF1EC] px-2 py-0.5 rounded border border-[#DDE3DA]">
                      <Clock className="w-3 h-3 text-[#6B776D]" />
                      Pending
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F6F7F4] p-2.5 text-[11px]">
                  <div>
                    <span className="block text-[#6B776D]">Drive Date</span>
                    <span className="font-mono font-medium text-[#1F2B24]">{d.driveDate}</span>
                  </div>
                  <div>
                    <span className="block text-[#6B776D]">Expiry</span>
                    <span className={`font-mono font-semibold ${isExpired ? 'text-rose-700' : isWarning ? 'text-[#765B30]' : 'text-[#1F2B24]'}`}>
                      {isExpired ? 'Expired' : `${diffDays} days`}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isGenerating === d.id}
                    onClick={() => handleDownloadArchive(d)}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 px-3 text-xs font-medium text-[#1F2B24] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-lg transition-colors"
                  >
                    {tickedDriveId === d.id ? (
                      <TickIcon className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <Download className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {isGenerating === d.id
                        ? 'Archiving...'
                        : tickedDriveId === d.id
                        ? 'Downloaded'
                        : 'Download ZIP'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting === d.id}
                    onClick={() => setDeleteCandidate(d)}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 px-3 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{isDeleting === d.id ? 'Deleting...' : 'Delete Drive'}</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Retention Status Table */}
      <div className="hidden md:block border border-[#DDE3DA] bg-white rounded-xl overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[780px]">
          <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="py-2.5 px-4">Drive &amp; Company</th>
              <th className="py-2.5 px-3">Drive Date</th>
              <th className="py-2.5 px-3">Retention Expiry</th>
              <th className="py-2.5 px-3">Days Remaining</th>
              <th className="py-2.5 px-3">Archive Status</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DDE3DA]">
            {drives.map((d) => {
              const diffDays = getCalendarDayDifference(getIstCalendarDate(), d.retentionExpiresAt.split('T')[0]);
              const isExpired = diffDays <= 0;
              const isWarning = diffDays > 0 && diffDays <= 30;
              const isDownloaded = downloadedDrives.has(d.id);

              return (
                <tr key={d.id} className="hover:bg-[#F6F7F4]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#395144]">{d.companyName}</div>
                    <div className="text-[#525E54] text-[11px]">{d.jobRole} · {d.package}</div>
                  </td>
                  <td className="py-3 px-3 font-mono text-[#3E4A40]">{d.driveDate}</td>
                  <td className="py-3 px-3 font-mono text-[#3E4A40]">{d.retentionExpiresAt.split('T')[0]}</td>
                  <td className="py-3 px-3 font-mono">
                    {isExpired ? (
                      <span className="text-rose-700 font-bold">0 Days (Expired)</span>
                    ) : isWarning ? (
                      <span className="text-[#765B30] font-bold">{diffDays} Days Remaining</span>
                    ) : (
                      <span className="text-[#3E4A40]">{diffDays} Days</span>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    {isDownloaded ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        <TickIcon className="w-3.5 h-3.5 text-emerald-600" />
                        Downloaded
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#525E54] bg-[#EEF1EC] px-2 py-0.5 rounded border border-[#DDE3DA]">
                        <Clock className="w-3.5 h-3.5 text-[#6B776D]" />
                        Pending Archive
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      disabled={isGenerating === d.id}
                      onClick={() => handleDownloadArchive(d)}
                      className="inline-flex min-h-9 items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1F2B24] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-lg transition-colors"
                      title="Download complete ZIP archive"
                    >
                      {tickedDriveId === d.id ? (
                        <TickIcon className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isGenerating === d.id
                          ? 'Archiving...'
                          : tickedDriveId === d.id
                          ? 'Downloaded'
                          : 'Download ZIP'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isDeleting === d.id}
                      onClick={() => setDeleteCandidate(d)}
                      className="inline-flex min-h-9 items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors disabled:opacity-60"
                      title="Delete temporary drive records"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isDeleting === d.id ? 'Deleting...' : 'Delete Drive'}</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* CRITICAL DELETION CONFIRMATION MODAL (Per Section 58 & 72) */}
      <ConfirmDialog
        isOpen={!!deleteCandidate}
        onClose={() => setDeleteCandidate(null)}
        onConfirm={handleConfirmDeletion}
        title="⚠ Permanent Drive Deletion"
        message={`This will permanently delete all drive-specific data for "${deleteCandidate?.companyName}" (including applications, round progression, batches, HR evaluations, and placed-student records for this drive) from IRON, the TPO Placed Students Repository, and all analytics.\n\nCRITICAL GUARANTEE: The Student Master Database will NOT be deleted.\n\nThis action cannot be undone. Please ensure you have downloaded the complete ZIP archive before proceeding.`}
        confirmLabel="Confirm Permanent Deletion"
        cancelLabel="Cancel"
        isDestructive={true}
      />
    </div>
  );
};

