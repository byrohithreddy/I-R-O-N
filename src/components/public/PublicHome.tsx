import React, { useState } from 'react';
import { Drive } from '../../types';
import { ironStorage } from '../../services/storage';
import { DriveCard } from './DriveCard';
import { StudentApplyModal } from './StudentApplyModal';
import { DriveDetailsModal } from './DriveDetailsModal';
import { BlurText } from '../reactbits/BlurText';
import { SpotlightCard } from '../reactbits/SpotlightCard';
import { NotificationRegistrationCard } from './NotificationRegistrationCard';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Search,
  ShieldCheck,
} from 'lucide-react';

interface PublicHomeProps {
  onOpenLogin: () => void;
  onRefresh: () => void;
}

export const PublicHome: React.FC<PublicHomeProps> = ({ onOpenLogin, onRefresh }) => {
  const drives = ironStorage.getDrives();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UPCOMING' | 'ONGOING' | 'COMPLETED'>('ALL');

  const [selectedDriveForDetails, setSelectedDriveForDetails] = useState<Drive | null>(null);
  const [selectedDriveForApply, setSelectedDriveForApply] = useState<Drive | null>(null);

  const publicDrives = drives.filter((drive) => drive.status !== 'DRAFT');
  const availableDrives = publicDrives.filter(
    (drive) => drive.status === 'UPCOMING' || drive.status === 'ONGOING'
  );
  const companyCount = new Set(availableDrives.map((drive) => drive.companyName)).size;
  const previewDrives = availableDrives.slice(0, 2);

  const filteredDrives = publicDrives.filter((drive) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      drive.companyName.toLowerCase().includes(q) ||
      drive.jobRole.toLowerCase().includes(q) ||
      drive.location.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'ALL' || drive.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-10 pb-12">
      {/* Institutional Hero */}
      <section className="relative isolate overflow-hidden rounded-2xl bg-[var(--color-forest)] text-white shadow-[0_14px_40px_-24px_rgba(31,43,36,0.55)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -top-40 h-[30rem] w-[30rem] rounded-full opacity-25"
          style={{
            background: 'radial-gradient(circle, #AA8B56, transparent 70%)',
          }}
        />

        <div className="relative grid gap-8 px-5 py-7 sm:gap-10 sm:px-10 sm:py-12 lg:grid-cols-[1.12fr_0.88fr] lg:items-center lg:gap-12 lg:px-12 lg:py-14">
          <div className="max-w-2xl">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#E4DFC5] sm:mb-4">
              Campus Placement Operations
            </p>

            <BlurText className="max-w-2xl text-[2rem] font-semibold leading-[1.08] tracking-[-0.04em] text-white sm:text-5xl lg:text-[3.4rem]">
              Make your next move count<span className="text-[#D8BE8A]">.</span>
            </BlurText>
            <p className="mt-5 max-w-xl text-sm leading-7 text-[#E4EAE3] sm:text-base">
              Browse active campus recruitment drives, verify eligibility criteria upfront, and submit
              applications directly with your college roll number.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a
                href="#opportunities"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--color-ivory)] px-5 text-sm font-semibold text-[#1F2B24] transition-colors hover:bg-[#E5DEC0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#395144]"
              >
                Explore opportunities
                <ArrowDown className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-white/25 px-5 text-sm font-medium text-white transition-colors hover:border-[#F0EBCE]/60 hover:bg-[#4E6C50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0EBCE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#395144]"
              >
                Placement team login
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#DCE3DA]">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#D8BE8A]" />
                Verified eligibility
              </span>
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#D8BE8A]" />
                Single roll-number application
              </span>
            </div>
          </div>

          <SpotlightCard
            delay={0.08}
            className="rounded-xl border border-white/15 bg-[#2D4036] p-5 sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#D8BE8A]">
                  Placement board
                </p>
                <p className="mt-1 text-lg font-semibold tracking-tight text-white">
                  Open opportunities
                </p>
              </div>
              <span className="text-[11px] font-medium text-[#E4DFC5]">
                Active cycle
              </span>
            </div>

            <div className="my-5 grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-white/10 bg-[#395144] p-3.5">
                <p className="font-mono text-2xl font-semibold tabular-nums text-white">
                  {availableDrives.length}
                </p>
                <p className="mt-1 text-[11px] text-[#DCE3DA]">Open drives</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#395144] p-3.5">
                <p className="font-mono text-2xl font-semibold tabular-nums text-white">
                  {companyCount}
                </p>
                <p className="mt-1 text-[11px] text-[#DCE3DA]">Hiring companies</p>
              </div>
            </div>

            <div className="space-y-2">
              {previewDrives.length > 0 ? (
                previewDrives.map((drive) => (
                  <div
                    key={drive.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#25362D] px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">
                        {drive.companyName}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[#CBD4C8]">
                        {drive.jobRole}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-[#F0EBCE]">
                      {drive.package}
                    </span>
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-white/20 px-4 py-5 text-center">
                  <p className="text-xs font-medium text-[#F0EBCE]">
                    New drives will appear here soon.
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-[#CBD4C8]">
                    Check back once the placement office publishes upcoming schedules.
                  </p>
                </div>
              )}
            </div>

            <a
              href="#opportunities"
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[#F0EBCE] transition-colors hover:text-white"
            >
              View the opportunity board
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </SpotlightCard>
        </div>
      </section>

      {/* Summary Strip */}
      <section aria-label="Placement overview" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3.5 rounded-xl border border-[var(--color-border)] bg-white p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EDF2EB] text-[var(--color-forest)]">
            <BriefcaseBusiness className="h-4 w-4" />
          </span>
          <div>
            <p className="font-mono text-xl font-semibold tabular-nums text-[var(--color-forest)]">
              {availableDrives.length}
            </p>
            <p className="text-xs text-[var(--color-text-secondary)]">Open campus drives</p>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-xl border border-[var(--color-border)] bg-white p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EDF2EB] text-[var(--color-moss)]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">Eligibility, upfront</p>
            <p className="text-xs text-[var(--color-text-secondary)]">
              Criteria verified against Master DB
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-xl border border-[var(--color-border)] bg-white p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-ivory)] text-[var(--color-bronze-text)]">
            <CalendarDays className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">One place to start</p>
            <p className="text-xs text-[var(--color-text-secondary)]">
              Dates, roles, and strict cutoff windows
            </p>
          </div>
        </div>
      </section>

      {/* Standalone PWA Install Promo / Web Push Registration */}
      <NotificationRegistrationCard />

      {/* Opportunity Board */}
      <section id="opportunities" className="scroll-mt-24 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-bronze-text)]">
              Opportunity board
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--color-forest)] sm:text-3xl">
              Find your next role
            </h2>
            <p className="mt-1 text-xs leading-5 text-[var(--color-text-secondary)]">
              Search active campus drives and review eligibility criteria before applying.
            </p>
          </div>
          <p className="text-xs text-[var(--color-text-secondary)]">
            <span className="font-mono font-semibold tabular-nums text-[var(--color-text-primary)]">
              {filteredDrives.length}
            </span>{' '}
            {filteredDrives.length === 1 ? 'drive' : 'drives'} shown
          </p>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-[var(--color-border)] bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:p-3.5">
          <label className="relative block w-full sm:max-w-sm">
            <span className="sr-only">Search by company, role, or location</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)]"
            />
            <input
              type="search"
              placeholder="Search company, role, or location"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              className="iron-input min-h-10 w-full py-2 pl-9 pr-3 text-xs"
            />
          </label>

          <div
            role="group"
            aria-label="Filter drives by status"
            className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-page)] p-1 text-xs"
          >
            {(['ALL', 'UPCOMING', 'ONGOING', 'COMPLETED'] as const).map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
                className={`shrink-0 rounded-md px-3 py-1.5 font-medium transition-colors ${
                  statusFilter === status
                    ? 'bg-[var(--color-forest)] text-white'
                    : 'text-[var(--color-text-secondary)] hover:bg-white hover:text-[var(--color-text-primary)]'
                }`}
              >
                {status === 'ALL' ? 'All drives' : status.charAt(0) + status.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        {filteredDrives.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-white px-6 py-16 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--color-page)] text-[var(--color-moss)]">
              <Search className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-[var(--color-text-primary)]">
              No matching drives
            </h3>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-[var(--color-text-secondary)]">
              Try a different search query or status filter. Check back for newly published drives.
            </p>
            {(searchTerm || statusFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('ALL');
                }}
                className="mt-4 text-xs font-semibold text-[var(--color-forest)] underline decoration-[var(--color-bronze)] underline-offset-4 hover:text-[var(--color-moss)]"
              >
                Clear search and filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredDrives.map((drive, index) => (
              <DriveCard
                key={drive.id}
                drive={drive}
                delay={index * 0.04}
                onApply={(selectedDrive) => setSelectedDriveForApply(selectedDrive)}
                onViewDetails={(selectedDrive) => setSelectedDriveForDetails(selectedDrive)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Warm Ivory Process Band */}
      <section className="iron-panel-warm overflow-hidden">
        <div className="grid gap-7 p-6 sm:p-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:p-9">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-bronze-text)]">
              How it works
            </p>
            <h2 className="mt-2 max-w-sm text-xl font-semibold leading-snug tracking-tight text-[var(--color-forest)]">
              From finding a drive to tracking your progress.
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <div className="border-t border-[#C9C09A] pt-3">
              <span className="font-mono text-[11px] font-semibold text-[var(--color-bronze-text)]">
                01 / Discover
              </span>
              <h3 className="mt-2 text-xs font-semibold text-[var(--color-forest)]">
                Find a good fit
              </h3>
              <p className="mt-1.5 text-xs leading-5 text-[#434F45]">
                Compare roles, drive dates, and academic criteria before you apply.
              </p>
            </div>
            <div className="border-t border-[#C9C09A] pt-3">
              <span className="font-mono text-[11px] font-semibold text-[var(--color-bronze-text)]">
                02 / Apply
              </span>
              <h3 className="mt-2 text-xs font-semibold text-[var(--color-forest)]">
                Use your roll number
              </h3>
              <p className="mt-1.5 text-xs leading-5 text-[#434F45]">
                Apply with your college roll number—no separate student account needed.
              </p>
            </div>
            <div className="border-t border-[#C9C09A] pt-3">
              <span className="font-mono text-[11px] font-semibold text-[var(--color-bronze-text)]">
                03 / Progress
              </span>
              <h3 className="mt-2 text-xs font-semibold text-[var(--color-forest)]">
                Follow each round
              </h3>
              <p className="mt-1.5 text-xs leading-5 text-[#434F45]">
                Progress through coordinated batches and verified recruiter evaluations.
              </p>
            </div>
          </div>
        </div>
      </section>

      <StudentApplyModal
        isOpen={!!selectedDriveForApply}
        onClose={() => setSelectedDriveForApply(null)}
        drive={selectedDriveForApply}
        onApplicationSubmitted={onRefresh}
      />

      <DriveDetailsModal
        isOpen={!!selectedDriveForDetails}
        onClose={() => setSelectedDriveForDetails(null)}
        drive={selectedDriveForDetails}
        onApplyClick={(drive) => {
          setSelectedDriveForDetails(null);
          setSelectedDriveForApply(drive);
        }}
      />
    </div>
  );
};
