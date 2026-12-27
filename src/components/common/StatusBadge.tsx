import React from 'react';

export type StatusType =
  | 'ELIGIBLE'
  | 'NOT_ELIGIBLE'
  | 'OVERRIDDEN'
  | 'APPLIED'
  | 'IN_PROGRESS'
  | 'SELECTED'
  | 'PLACED'
  | 'HOLD'
  | 'PENDING'
  | 'REJECTED'
  | 'OPEN'
  | 'SUBMITTED'
  | 'FROZEN'
  | 'DRAFT'
  | 'UPCOMING'
  | 'ONGOING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'LIMITED'
  | 'UNLIMITED'
  | 'ACTIVE';

interface StatusBadgeProps {
  status: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className = '' }) => {
  const norm = status.trim().toUpperCase() as StatusType;

  // Distinct semantic status styling harmonized with the forest/bronze/ivory palette
  let textColor = 'text-[#3F4A41]';
  let borderColor = 'border-[#D5DDD2]';
  let bgColor = 'bg-[#F2F4F0]';
  let dotColor = 'bg-[#525E54]';

  if (['ELIGIBLE', 'SELECTED', 'PLACED', 'ACTIVE', 'ONGOING'].includes(norm)) {
    dotColor = 'bg-emerald-700';
    textColor = 'text-emerald-900';
    borderColor = 'border-emerald-200';
    bgColor = 'bg-emerald-50';
  } else if (['REJECTED', 'NOT_ELIGIBLE', 'CANCELLED', 'EXPIRED', 'CLOSED'].includes(norm)) {
    dotColor = 'bg-rose-700';
    textColor = 'text-rose-900';
    borderColor = 'border-rose-200';
    bgColor = 'bg-rose-50';
  } else if (['HOLD', 'PENDING', 'UPCOMING', 'DRAFT', 'LIMITED', 'OVERRIDDEN'].includes(norm)) {
    dotColor = 'bg-[#9A783F]';
    textColor = 'text-[#6A4F22]';
    borderColor = 'border-[#E2D5B3]';
    bgColor = 'bg-[#FBF6E6]';
  }

  const formatText = (text: string) => text.replace(/_/g, ' ');

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-semibold tracking-[0.03em] tabular-nums ${bgColor} ${borderColor} ${textColor} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
      <span>{formatText(norm)}</span>
    </span>
  );
};
