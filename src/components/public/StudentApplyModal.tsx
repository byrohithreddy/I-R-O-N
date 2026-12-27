import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { Drive, Student } from '../../types';
import { ironStorage } from '../../services/storage';
import { api } from '../../services/api';
import { CheckCircle2, XCircle, Search, AlertCircle, ArrowRight, Loader2, AlertTriangle } from 'lucide-react';

interface StudentApplyModalProps {
  isOpen: boolean;
  onClose: () => void;
  drive: Drive | null;
  onApplicationSubmitted: () => void;
}

export const StudentApplyModal: React.FC<StudentApplyModalProps> = ({
  isOpen,
  onClose,
  drive,
  onApplicationSubmitted,
}) => {
  const [rollNumber, setRollNumber] = useState('');
  const [student, setStudent] = useState<Student | null>(null);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [searched, setSearched] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedAppId, setSubmittedAppId] = useState<string | null>(null);
  const [submittedEligibilityStatus, setSubmittedEligibilityStatus] = useState<'ELIGIBLE' | 'NOT_ELIGIBLE'>('ELIGIBLE');
  const [eligibilityResult, setEligibilityResult] = useState<{ isEligible: boolean; reasons: string[] } | null>(null);
  const [alreadyApplied, setAlreadyApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRollNumber('');
      setStudent(null);
      setEmail('');
      setPhone('');
      setSearched(false);
      setIsVerifying(false);
      setIsSubmitting(false);
      setSubmittedAppId(null);
      setSubmittedEligibilityStatus('ELIGIBLE');
      setEligibilityResult(null);
      setAlreadyApplied(false);
      setError(null);
      setIsSuccess(false);
    }
  }, [isOpen, drive]);

  if (!drive) return null;

  const handleLookup = async () => {
    setError(null);
    const cleanRoll = rollNumber.trim().toUpperCase();
    if (!cleanRoll) {
      setError('Please enter your college roll number.');
      return;
    }

    setIsVerifying(true);
    try {
      let found = ironStorage.getStudentByRollNumber(cleanRoll);

      if (!found) {
        try {
          found = await api.students.getByRollNumber(cleanRoll);
        } catch {
          // not found on server
        }
      }

      setSearched(true);
      if (!found) {
        setStudent(null);
        setEligibilityResult(null);
        setError(`Roll number "${cleanRoll}" not found in Student Master DB. Please contact the TPO.`);
        return;
      }

      setStudent(found);
      setEmail(found.email);
      setPhone(found.phone);

      const apps = ironStorage.getApplications(drive.id);
      const existing = apps.some((a) => a.studentId === found!.id);
      setAlreadyApplied(existing);

      const el = ironStorage.checkEligibility(found, drive);
      setEligibilityResult(el);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!student || !eligibilityResult) {
      setError('Please verify your roll number first.');
      return;
    }

    if (alreadyApplied) {
      setError(`You have already applied to ${drive.companyName}. Duplicate applications are prohibited.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const app = await ironStorage.applyToDriveAsync(drive.id, student.rollNumber, email, phone);
      setSubmittedAppId(app.id);
      setSubmittedEligibilityStatus(
        (app.eligibilityStatus as 'ELIGIBLE' | 'NOT_ELIGIBLE') ||
          (eligibilityResult.isEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE')
      );
      setIsSuccess(true);
      onApplicationSubmitted();
    } catch (err: any) {
      setError(err.message || 'Failed to submit application. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Apply: ${drive.companyName}`}
      subtitle={`${drive.jobRole} · ${drive.package}`}
      maxWidth="max-w-xl"
    >
      {isSuccess ? (
        <div className="py-6 text-center space-y-4">
          <div
            className={`w-12 h-12 rounded-xl border mx-auto flex items-center justify-center ${
              submittedEligibilityStatus === 'ELIGIBLE'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-[#FBF6E6] border-[#E2D5B3] text-[#9A783F]'
            }`}
          >
            {submittedEligibilityStatus === 'ELIGIBLE' ? (
              <CheckCircle2 className="w-6 h-6" />
            ) : (
              <AlertTriangle className="w-6 h-6" />
            )}
          </div>
          <div>
            <h3 className="text-base font-semibold text-[var(--color-forest)]">
              {submittedEligibilityStatus === 'ELIGIBLE'
                ? 'Application Submitted Successfully'
                : 'Application Recorded for TPO Review'}
            </h3>
            <p className="text-xs text-[var(--color-text-secondary)] mt-1.5 max-w-md mx-auto leading-relaxed">
              {submittedEligibilityStatus === 'ELIGIBLE' ? (
                <>
                  Your application for{' '}
                  <span className="font-semibold text-[var(--color-text-primary)]">
                    {drive.companyName}
                  </span>{' '}
                  has been authoritatively recorded in IRON and added to the Round 1 candidate pool.
                </>
              ) : (
                <>
                  Your application for{' '}
                  <span className="font-semibold text-[var(--color-text-primary)]">
                    {drive.companyName}
                  </span>{' '}
                  has been recorded with status{' '}
                  <span className="font-bold text-[#6A4F22]">NOT ELIGIBLE</span> based on criteria. It
                  has been routed to the TPO office for administrative override review.
                </>
              )}
            </p>
            {submittedAppId && (
              <div className="mt-3 inline-block px-3 py-1 bg-[var(--color-page)] border border-[var(--color-border)] rounded-md text-[11px] font-mono text-[var(--color-text-primary)]">
                Application Ref: <span className="font-bold">{submittedAppId}</span>
              </div>
            )}
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onClose}
              className="iron-btn-primary px-5 py-2 text-xs"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="p-3.5 bg-[var(--color-page)] border border-[var(--color-border)] rounded-lg text-xs text-[var(--color-text-secondary)] space-y-1">
            <div className="font-semibold text-[var(--color-forest)]">Drive Criteria</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span>
                Min CGPA:{' '}
                <strong className="text-[var(--color-text-primary)] font-mono tabular-nums">
                  {drive.minimumCgpa.toFixed(2)}
                </strong>
              </span>
              <span>
                Max Backlogs:{' '}
                <strong className="text-[var(--color-text-primary)] font-mono tabular-nums">
                  {drive.backlogRule === 'NOT_APPLICABLE' || drive.backlogRule === -1
                    ? 'Not applicable'
                    : drive.backlogRule}
                </strong>
              </span>
              <span>
                Branches:{' '}
                <strong className="text-[var(--color-text-primary)]">
                  {drive.eligibleBranches.join(', ')}
                </strong>
              </span>
              <span>
                Gender:{' '}
                <strong className="text-[var(--color-text-primary)]">
                  {drive.eligibleGender === 'MALE'
                    ? 'Male only'
                    : drive.eligibleGender === 'FEMALE'
                    ? 'Female only'
                    : 'All'}
                </strong>
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 text-xs rounded-lg flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--color-text-primary)] mb-1">
              Enter College Roll Number
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="e.g. 23N31A2101"
                value={rollNumber}
                onChange={(e) => {
                  setRollNumber(e.target.value.toUpperCase());
                  setSearched(false);
                  setStudent(null);
                  setEligibilityResult(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleLookup();
                  }
                }}
                className="iron-input min-h-11 sm:min-h-0 flex-1 px-3 py-2 text-xs font-mono uppercase"
              />
              <button
                type="button"
                onClick={handleLookup}
                disabled={isVerifying}
                className="iron-btn-primary min-h-11 sm:min-h-0 px-4 py-2 text-xs flex items-center justify-center gap-1.5 shrink-0"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5" />
                    <span>Verify Roll No</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {searched && !student && !error && (
            <p className="text-xs text-[var(--color-text-secondary)]">
              No student profile matched that roll number.
            </p>
          )}

          {student && (
            <div className="space-y-4 border-t border-[var(--color-border)] pt-4">
              <div className="p-3.5 bg-[var(--color-page)] border border-[var(--color-border)] rounded-lg">
                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-forest)] mb-2">
                  Permanent Master DB Profile (Authoritative)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <span className="text-[var(--color-text-secondary)] block">Full Name</span>
                    <span className="font-medium text-[var(--color-text-primary)]">{student.fullName}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-secondary)] block">Branch &amp; Dept</span>
                    <span className="font-medium text-[var(--color-text-primary)]">
                      {student.branch} · {student.department}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-secondary)] block">Academic Year</span>
                    <span className="font-mono text-[var(--color-text-primary)]">{student.academicYear}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-secondary)] block">Cumulative CGPA</span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--color-forest)]">
                      {student.cgpa.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-secondary)] block">Active Backlogs</span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--color-text-primary)]">
                      {student.backlogCount}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-secondary)] block">Gender</span>
                    <span className="font-medium text-[var(--color-text-primary)] uppercase">
                      {student.gender || 'OTHER'}
                    </span>
                  </div>
                </div>
              </div>

              {eligibilityResult && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                    eligibilityResult.isEligible
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {eligibilityResult.isEligible ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold">
                      {eligibilityResult.isEligible
                        ? 'Criteria Met: Eligible to Apply'
                        : 'Criteria Not Met (TPO Review Available)'}
                    </div>
                    {eligibilityResult.reasons.length > 0 && (
                      <ul className="list-disc list-inside mt-1 text-[11px] space-y-0.5">
                        {eligibilityResult.reasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    )}
                    {!eligibilityResult.isEligible && (
                      <p className="mt-2 text-[11px] text-rose-900 font-medium">
                        You may still submit. Your application will be queued for TPO review and
                        potential administrative override.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {alreadyApplied && (
                <div className="p-3 bg-[#FBF6E6] border border-[#E2D5B3] text-[#5C441B] text-xs rounded-lg">
                  <strong>Notice:</strong> An application with this roll number has already been
                  registered for this drive.
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3 pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-secondary)]">
                  Application Contact Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--color-text-primary)] mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="iron-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--color-text-primary)] mb-1">
                      Contact Phone
                    </label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="iron-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="iron-btn-secondary px-4 py-2 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={alreadyApplied || isSubmitting}
                    className={`px-5 py-2 text-xs font-semibold text-white disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center gap-1.5 ${
                      !eligibilityResult?.isEligible
                        ? 'bg-[#8F6F37] hover:bg-[#765B30]'
                        : 'bg-[var(--color-forest)] hover:bg-[var(--color-moss)]'
                    }`}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Securing Registration...</span>
                      </>
                    ) : (
                      <>
                        <span>
                          {eligibilityResult?.isEligible
                            ? 'Submit Application'
                            : 'Submit for TPO Review'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
