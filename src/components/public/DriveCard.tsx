import React from 'react';
import { Drive } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { SpotlightCard } from '../reactbits/SpotlightCard';
import { Calendar, MapPin, Award, ArrowUpRight } from 'lucide-react';

interface DriveCardProps {
  drive: Drive;
  delay?: number;
  onApply: (drive: Drive) => void;
  onViewDetails: (drive: Drive) => void;
}

export const DriveCard: React.FC<DriveCardProps> = ({
  drive,
  delay = 0,
  onApply,
  onViewDetails,
}) => {
  const isDeadlinePassed = new Date() >= new Date(drive.applicationDeadline);
  const isApplicationOpen =
    !isDeadlinePassed && drive.status !== 'CANCELLED' && drive.status !== 'COMPLETED';

  return (
    <SpotlightCard
      delay={delay}
      className="flex min-h-full flex-col justify-between rounded-xl border border-[var(--color-border)] bg-white p-5 transition-colors hover:border-[var(--color-moss)]"
    >
      <div>
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[var(--color-forest)] tracking-tight truncate">
              {drive.companyName}
            </h3>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5 truncate">
              {drive.jobRole}
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-sm font-semibold text-[var(--color-text-primary)] font-mono tabular-nums">
              {drive.package}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 mb-4">
          <StatusBadge status={drive.status} />
          <span
            className={`text-[11px] font-medium ${
              isApplicationOpen ? 'text-emerald-800' : 'text-rose-800'
            }`}
          >
            {isApplicationOpen ? 'Applications open' : 'Applications closed'}
          </span>
        </div>

        <div className="space-y-1.5 text-xs text-[var(--color-text-secondary)] border-t border-[var(--color-border)] pt-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-[var(--color-moss)] shrink-0" />
            <span>
              <span className="font-medium text-[var(--color-text-primary)] font-mono tabular-nums">
                {drive.driveDate}
              </span>{' '}
              · {drive.driveTime}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="w-3.5 h-3.5 text-[var(--color-moss)] shrink-0" />
            <span className="truncate">{drive.location}</span>
          </div>
          <div className="flex items-center gap-2">
            <Award className="w-3.5 h-3.5 text-[var(--color-moss)] shrink-0" />
            <span>
              CGPA{' '}
              <span className="font-mono font-medium tabular-nums text-[var(--color-text-primary)]">
                {drive.minimumCgpa.toFixed(2)}
              </span>{' '}
              · Backlogs:{' '}
              <span className="font-mono font-medium tabular-nums text-[var(--color-text-primary)]">
                {drive.backlogRule === 'NOT_APPLICABLE' || drive.backlogRule === -1
                  ? 'N/A'
                  : drive.backlogRule}
              </span>
            </span>
          </div>
          <div className="text-[11px] text-[var(--color-text-secondary)] pt-1 leading-relaxed">
            Eligible:{' '}
            <span className="text-[var(--color-text-primary)]">
              {drive.eligibleBranches.join(', ')}
            </span>
            {' · '}
            <span className="text-[var(--color-text-primary)] font-medium">
              {drive.eligibleGender === 'MALE'
                ? 'Male only'
                : drive.eligibleGender === 'FEMALE'
                ? 'Female only'
                : 'All genders'}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 pt-3 border-t border-[var(--color-border)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onViewDetails(drive)}
          className="min-h-10 sm:min-h-0 text-xs font-medium text-[var(--color-text-primary)] hover:text-[var(--color-forest)] px-2.5 py-2 hover:bg-[var(--color-page)] rounded-lg transition-colors"
        >
          View Details
        </button>

        {isApplicationOpen ? (
          <button
            type="button"
            onClick={() => onApply(drive)}
            className="iron-btn-primary min-h-10 sm:min-h-0 inline-flex items-center gap-1 px-4 sm:px-3.5 py-2 text-xs"
          >
            <span>Apply</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <span className="text-xs text-[var(--color-text-secondary)] font-medium px-2 py-1">
            Closed
          </span>
        )}
      </div>
    </SpotlightCard>
  );
};
