import React from 'react';
import { Modal } from '../common/Modal';
import { Drive, DriveRound } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { ironStorage } from '../../services/storage';
import { Calendar, MapPin, Award } from 'lucide-react';

interface DriveDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  drive: Drive | null;
  onApplyClick?: (drive: Drive) => void;
}

export const DriveDetailsModal: React.FC<DriveDetailsModalProps> = ({
  isOpen,
  onClose,
  drive,
  onApplyClick,
}) => {
  if (!drive) return null;

  const rounds: DriveRound[] = ironStorage.getRounds(drive.id);
  const isDeadlinePassed = new Date() >= new Date(drive.applicationDeadline);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={drive.companyName}
      subtitle={`${drive.jobRole} · ${drive.package}`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[var(--color-page)] border border-[var(--color-border)] rounded-lg">
          <div className="flex items-center gap-2">
            <StatusBadge status={drive.status} />
            <span className="text-[var(--color-border)]">·</span>
            <span className="text-xs font-mono font-bold tabular-nums text-[var(--color-forest)]">
              {drive.package}
            </span>
          </div>
          <div className="text-xs text-[var(--color-text-secondary)] font-mono tabular-nums">
            Cutoff: {drive.driveDate} 00:00 IST
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 border border-[var(--color-border)] rounded-lg space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--color-forest)]">
              <Calendar className="w-3.5 h-3.5 text-[var(--color-moss)]" />
              <span>Drive Schedule</span>
            </div>
            <p className="text-[var(--color-text-secondary)]">
              Date: <strong className="text-[var(--color-text-primary)] font-mono">{drive.driveDate}</strong>
            </p>
            <p className="text-[var(--color-text-secondary)]">
              Reporting Time: <strong className="text-[var(--color-text-primary)] font-mono">{drive.driveTime}</strong>
            </p>
          </div>

          <div className="p-3.5 border border-[var(--color-border)] rounded-lg space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--color-forest)]">
              <MapPin className="w-3.5 h-3.5 text-[var(--color-moss)]" />
              <span>Campus Venue</span>
            </div>
            <p className="text-[var(--color-text-primary)]">{drive.location}</p>
          </div>
        </div>

        <div className="p-4 border border-[var(--color-border)] rounded-lg space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-forest)]">
            <Award className="w-4 h-4 text-[var(--color-bronze-text)]" />
            <span>Eligibility Requirements</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
            <div>
              <span className="text-[var(--color-text-secondary)] block">Minimum CGPA</span>
              <span className="font-mono font-semibold tabular-nums text-[var(--color-text-primary)] text-sm">
                {drive.minimumCgpa.toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-[var(--color-text-secondary)] block">Allowed Backlogs</span>
              <span className="font-mono font-semibold tabular-nums text-[var(--color-text-primary)] text-sm">
                {drive.backlogRule === 'NOT_APPLICABLE' || drive.backlogRule === -1
                  ? 'Not applicable'
                  : drive.backlogRule}
              </span>
            </div>
            <div>
              <span className="text-[var(--color-text-secondary)] block">Eligible Gender</span>
              <span className="font-semibold text-[var(--color-text-primary)] text-sm">
                {drive.eligibleGender === 'MALE'
                  ? 'Male only'
                  : drive.eligibleGender === 'FEMALE'
                  ? 'Female only'
                  : 'All'}
              </span>
            </div>
            <div>
              <span className="text-[var(--color-text-secondary)] block">Eligible Disciplines</span>
              <span className="font-semibold text-[var(--color-text-primary)]">
                {drive.eligibleBranches.join(', ')}
              </span>
            </div>
          </div>
          {drive.eligibilityCriteria && (
            <p className="text-xs text-[var(--color-text-secondary)] pt-2 border-t border-[var(--color-border)]">
              {drive.eligibilityCriteria}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <h4 className="text-xs font-semibold text-[var(--color-forest)]">
            Job Description &amp; Role Responsibilities
          </h4>
          <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed whitespace-pre-line">
            {drive.jobDescription || 'Standard engineering responsibilities and project deliverables.'}
          </p>
        </div>

        <div className="space-y-2.5">
          <h4 className="text-xs font-semibold text-[var(--color-forest)]">Recruitment Process</h4>
          <div className="border border-[var(--color-border)] rounded-lg divide-y divide-[var(--color-border)]">
            {rounds.map((rnd) => (
              <div key={rnd.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {rnd.roundName}
                    </span>
                    {rnd.isFinalRound && (
                      <span className="text-[11px] font-semibold text-[var(--color-bronze-text)]">
                        · Final round
                      </span>
                    )}
                  </div>
                  {rnd.description && (
                    <p className="text-[var(--color-text-secondary)] text-[11px] mt-0.5">
                      {rnd.description}
                    </p>
                  )}
                </div>
                <div className="shrink-0">
                  <StatusBadge status={rnd.status} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-[var(--color-border)]">
          <button
            type="button"
            onClick={onClose}
            className="iron-btn-secondary px-4 py-2 text-xs"
          >
            Close
          </button>
          {!isDeadlinePassed && drive.status !== 'CANCELLED' && drive.status !== 'COMPLETED' && onApplyClick && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onApplyClick(drive);
              }}
              className="iron-btn-primary px-5 py-2 text-xs"
            >
              Apply to Drive
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
