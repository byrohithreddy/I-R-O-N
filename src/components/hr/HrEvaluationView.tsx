import React, { useState, useMemo, useEffect } from 'react';
import { User, Drive, DriveRound, Batch, BatchStudent, Student, Evaluation } from '../../types';
import { ironStorage } from '../../services/storage';
import { formatIstTimestamp } from '../../utils/date';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { ConfirmDialog } from '../common/ConfirmDialog';
import {
  CheckCircle2,
  Lock,
  Clock,
  Download,
  AlertTriangle,
  Send,
  Building,
  Check,
  PauseCircle,
  Edit3,
  Loader2,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';

interface HrEvaluationViewProps {
  currentUser: User;
  onRefresh: () => void;
  refreshTick?: number;
}

export const HrEvaluationView: React.FC<HrEvaluationViewProps> = ({
  currentUser,
  onRefresh,
  refreshTick,
}) => {
  const [, setStorageTick] = useState(0);
  const [students, setStudents] = useState<Student[]>(() => ironStorage.getStudents());

  useEffect(() => {
    const unsubscribe = ironStorage.subscribe(() => {
      setStudents([...ironStorage.getStudents()]);
      setStorageTick((t) => t + 1);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    setStudents([...ironStorage.getStudents()]);
    setStorageTick((t) => t + 1);
  }, [refreshTick]);

  const drives = ironStorage.getDrives();
  const assignedDrive = currentUser.driveId
    ? drives.find((d) => d.id === currentUser.driveId)
    : drives[0];

  const rounds = ironStorage.getRounds(assignedDrive?.id);
  const [selectedRoundId, setSelectedRoundId] = useState<string>(
    rounds.length > 0 ? rounds[0].id : ''
  );

  useEffect(() => {
    if (!selectedRoundId && rounds.length > 0) {
      setSelectedRoundId(rounds[0].id);
    } else if (selectedRoundId && !rounds.some((r) => r.id === selectedRoundId)) {
      setSelectedRoundId(rounds.length > 0 ? rounds[0].id : '');
    }
  }, [rounds, selectedRoundId]);

  const selectedRound = rounds.find((r) => r.id === selectedRoundId);

  const batches = ironStorage.getBatches(selectedRoundId);
  const [selectedBatchId, setSelectedBatchId] = useState<string>(
    batches.length > 0 ? batches[0].id : ''
  );

  useEffect(() => {
    if (batches.length > 0 && (!selectedBatchId || !batches.some((b) => b.id === selectedBatchId))) {
      setSelectedBatchId(batches[0].id);
    } else if (batches.length === 0 && selectedBatchId) {
      setSelectedBatchId('');
    }
  }, [batches, selectedBatchId]);

  const selectedBatch = batches.find((b) => b.id === selectedBatchId);

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  // HR Edit mode for already submitted batches
  const [isEditingSubmitted, setIsEditingSubmitted] = useState(false);

  // Submit Batch Confirmation Dialog
  const [isSubmitConfirmOpen, setIsSubmitConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{
    selectedCount: number;
    holdCount: number;
    rejectedCount: number;
    placedCount: number;
  } | null>(null);

  const batchStudents = selectedBatch ? ironStorage.getBatchStudents(selectedBatch.id) : [];
  const evaluations = selectedBatch ? ironStorage.getEvaluations(selectedBatch.id) : [];
  const evalMap = useMemo(() => new Map(evaluations.map((e) => [e.studentId, e.action])), [evaluations]);
  const roundResults = selectedRound ? ironStorage.getRoundResults(selectedRound.id) : [];
  const resultMap = useMemo(() => new Map(roundResults.map((r) => [r.studentId, r.result])), [roundResults]);

  const isBatchSubmitted = selectedBatch?.status === 'SUBMITTED';
  const isFinalRound = selectedRound?.isFinalRound || false;

  // Helper to determine the effective current evaluation action for a student
  const getStudentAction = (studentId: string): 'SELECT' | 'HOLD' | 'NONE' => {
    if (evalMap.has(studentId)) {
      return evalMap.get(studentId) as 'SELECT' | 'HOLD' | 'NONE';
    }
    const res = resultMap.get(studentId);
    if (res === 'SELECTED') return 'SELECT';
    if (res === 'HOLD' && !isFinalRound) return 'HOLD';
    return 'NONE';
  };

  // Search & Pagination State
  const [searchTerm, setSearchTerm] = useState('');
  const [actionFilter, setActionFilter] = useState<'ALL' | 'SELECT' | 'HOLD' | 'NONE'>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState('');

  // Reset to page 1 whenever selected batch, search term, action filter, or page size changes
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedBatchId, searchTerm, actionFilter, pageSize]);

  // Filtered batch students
  const filteredBatchStudents = useMemo(() => {
    const clean = searchTerm.trim().toLowerCase();
    return batchStudents.filter((bs) => {
      const s = studentMap.get(bs.studentId);
      const name = s?.fullName || bs.studentId;
      const roll = s?.rollNumber || '';
      const branch = s?.branch || '';
      const dept = s?.department || '';
      const matchesSearch =
        !clean ||
        name.toLowerCase().includes(clean) ||
        roll.toLowerCase().includes(clean) ||
        branch.toLowerCase().includes(clean) ||
        dept.toLowerCase().includes(clean);

      const act = getStudentAction(bs.studentId);
      const matchesAction = actionFilter === 'ALL' || act === actionFilter;

      return matchesSearch && matchesAction;
    });
  }, [batchStudents, studentMap, searchTerm, actionFilter, evalMap, resultMap]);

  const totalBatchStudents = filteredBatchStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalBatchStudents / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalBatchStudents);

  const paginatedBatchStudents = useMemo(() => {
    return filteredBatchStudents.slice(startIndex, endIndex);
  }, [filteredBatchStudents, startIndex, endIndex]);

  const handlePageChange = (newPage: number) => {
    const target = Math.min(Math.max(1, newPage), totalPages);
    setCurrentPage(target);
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(jumpPageInput, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= totalPages) {
      setCurrentPage(parsed);
      setJumpPageInput('');
    }
  };

  const handleAction = async (batchStudentId: string, studentId: string, action: 'SELECT' | 'HOLD') => {
    if (!selectedBatch || (isBatchSubmitted && !isEditingSubmitted)) return;

    const currentAction = getStudentAction(studentId);
    // Toggling: clicking the same action deselects it back to 'NONE'
    const newAction: 'SELECT' | 'HOLD' | 'NONE' = currentAction === action ? 'NONE' : action;

    try {
      await ironStorage.saveEvaluationAsync(selectedBatch.id, batchStudentId, studentId, newAction, true);
    } catch (err: any) {
      alert(`Evaluation failed: ${err.message || err}`);
    }
  };

  const handleConfirmSubmitBatch = async () => {
    if (!selectedBatch) return;
    setIsSubmitting(true);
    try {
      const res = await ironStorage.submitBatchAsync(selectedBatch.id, currentUser.username, true);
      setSubmitResult(res);
      setIsSubmitConfirmOpen(false);
      setIsEditingSubmitted(false);
      onRefresh();
    } catch (err: any) {
      alert(`Submission failed: ${err.message || err}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Export batch results
  const handleExportBatchCSV = () => {
    if (!selectedBatch || !assignedDrive) return;
    const headers = ['Roll Number,Student Name,Branch,Department,CGPA,HR Action,Final Outcome'];
    const lines = batchStudents.map((bs) => {
      const s = studentMap.get(bs.studentId);
      const action = getStudentAction(bs.studentId);
      const outcome = resultMap.get(bs.studentId) || (action === 'SELECT' ? 'SELECTED' : action === 'HOLD' ? 'HOLD' : 'REJECTED');
      return `"${s?.rollNumber || ''}","${s?.fullName || ''}","${s?.branch || ''}","${s?.department || ''}",${s?.cgpa || ''},"${action}","${outcome}"`;
    });
    const content = [headers, ...lines].join('\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${assignedDrive.companyName}_${selectedBatch.batchName}_Results.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Summary counts for current batch
  let currentSelects = 0;
  let currentHolds = 0;
  let currentNone = 0;

  batchStudents.forEach((bs) => {
    const act = getStudentAction(bs.studentId);
    if (act === 'SELECT') currentSelects++;
    else if (act === 'HOLD' && !isFinalRound) currentHolds++;
    else currentNone++;
  });

  if (!assignedDrive) {
    return (
      <div className="p-8 text-center text-xs text-[#525E54]">
        No assigned company drive found for this HR account.
      </div>
    );
  }

  const currentRoundIndex = rounds.findIndex((r) => r.id === selectedRoundId);
  const currentBatchIndex = batches.findIndex((b) => b.id === selectedBatchId);

  const handleSelectRound = (roundId: string) => {
    setSelectedRoundId(roundId);
    const bList = ironStorage.getBatches(roundId);
    setSelectedBatchId(bList.length > 0 ? bList[0].id : '');
    setIsEditingSubmitted(false);
  };

  const handleSelectBatch = (batchId: string) => {
    setSelectedBatchId(batchId);
    setIsEditingSubmitted(false);
  };

  return (
    <div className="space-y-4 sm:space-y-6 min-w-0">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-[#DDE3DA] pb-3 sm:pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#395144]">
              Recruiter Evaluation Console
            </h1>
            <span className="font-semibold text-[11px] sm:text-xs px-2 py-0.5 rounded bg-[#EEF1EC] border border-[#CBD4C7] text-[#395144]">
              {assignedDrive.companyName}
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-[#525E54] mt-1 leading-relaxed">
            Official candidate scoring and batch freezing. Submissions immediately update the recruitment pool.
          </p>
        </div>

        {selectedBatch && (
          <button
            type="button"
            onClick={handleExportBatchCSV}
            className="min-h-10 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-lg sm:rounded transition-colors w-full sm:w-auto shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[#525E54]" />
            <span>Export Batch CSV</span>
          </button>
        )}
      </div>

      {/* Mobile Combined Round & Batch Navigator */}
      <div className="md:hidden rounded-xl border border-[#DDE3DA] bg-white p-3 space-y-3">
        {/* Round Stepper + Dropdown */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#525E54]">
              Stage / Round
            </span>
            <div className="flex items-center gap-1.5">
              {isFinalRound && (
                <span className="px-1.5 py-0.5 bg-[#F0EBCE] text-[#395144] font-bold rounded text-[10px]">
                  FINAL · NO HOLD
                </span>
              )}
              <span className="text-[11px] font-mono tabular-nums font-semibold text-[#395144]">
                {rounds.length > 0 ? `${Math.max(1, currentRoundIndex + 1)} / ${rounds.length}` : '0 / 0'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentRoundIndex <= 0}
              onClick={() => handleSelectRound(rounds[currentRoundIndex - 1].id)}
              aria-label="Previous round"
              className="min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-[#CBD4C7] bg-[#F6F7F4] text-[#395144] active:bg-[#E7ECE5] disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              aria-label="Select interview round"
              value={selectedRoundId}
              onChange={(e) => handleSelectRound(e.target.value)}
              className="min-h-11 flex-1 min-w-0 px-3 text-xs font-semibold text-[#395144] bg-white border border-[#CBD4C7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4E6C50]/30"
            >
              {rounds.map((rnd) => (
                <option key={rnd.id} value={rnd.id}>
                  {rnd.roundName}{rnd.isFinalRound ? ' (Final · No Hold)' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={currentRoundIndex < 0 || currentRoundIndex >= rounds.length - 1}
              onClick={() => handleSelectRound(rounds[currentRoundIndex + 1].id)}
              aria-label="Next round"
              className="min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-[#CBD4C7] bg-[#F6F7F4] text-[#395144] active:bg-[#E7ECE5] disabled:opacity-35"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Batch Stepper + Dropdown */}
        <div className="space-y-1.5 pt-2 border-t border-[#EEF1EC]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#525E54]">
              Batch
            </span>
            <span className="text-[11px] font-mono tabular-nums font-semibold text-[#395144]">
              {batches.length > 0 ? `${Math.max(1, currentBatchIndex + 1)} / ${batches.length}` : '0 / 0'}
            </span>
          </div>
          {batches.length === 0 ? (
            <div className="text-xs text-[#6B776D] py-1">
              No batches created yet by student coordinators for this round.
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentBatchIndex <= 0}
                  onClick={() => handleSelectBatch(batches[currentBatchIndex - 1].id)}
                  aria-label="Previous batch"
                  className="min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-[#CBD4C7] bg-[#F6F7F4] text-[#395144] active:bg-[#E7ECE5] disabled:opacity-35"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  aria-label="Select batch to evaluate"
                  value={selectedBatchId}
                  onChange={(e) => handleSelectBatch(e.target.value)}
                  className="min-h-11 flex-1 min-w-0 px-3 text-xs font-semibold text-[#395144] bg-white border border-[#CBD4C7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4E6C50]/30"
                >
                  {batches.map((b) => {
                    const bsCount = ironStorage.getBatchStudents(b.id).length;
                    return (
                      <option key={b.id} value={b.id}>
                        {b.status === 'SUBMITTED' ? '[Frozen] ' : ''}{b.batchName} ({bsCount})
                      </option>
                    );
                  })}
                </select>
                <button
                  type="button"
                  disabled={currentBatchIndex < 0 || currentBatchIndex >= batches.length - 1}
                  onClick={() => handleSelectBatch(batches[currentBatchIndex + 1].id)}
                  aria-label="Next batch"
                  className="min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-[#CBD4C7] bg-[#F6F7F4] text-[#395144] active:bg-[#E7ECE5] disabled:opacity-35"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {batches.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 snap-x">
                  {batches.map((b) => {
                    const isSelected = b.id === selectedBatchId;
                    const isSubmitted = b.status === 'SUBMITTED';
                    const bsCount = ironStorage.getBatchStudents(b.id).length;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => handleSelectBatch(b.id)}
                        className={`snap-start min-h-9 px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 ${
                          isSelected
                            ? 'bg-[#395144] text-white border-[#395144] font-semibold'
                            : 'bg-[#F6F7F4] text-[#3E4A40] border-[#DDE3DA]'
                        }`}
                      >
                        {isSubmitted ? (
                          <Lock className={`w-3 h-3 ${isSelected ? 'text-[#F0EBCE]' : 'text-[#525E54]'}`} />
                        ) : (
                          <Clock className={`w-3 h-3 ${isSelected ? 'text-[#F0EBCE]' : 'text-emerald-600'}`} />
                        )}
                        <span>{b.batchName}</span>
                        <span className={`font-mono text-[10px] tabular-nums ${isSelected ? 'text-[#F0EBCE]' : 'text-[#6B776D]'}`}>
                          {bsCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Rounds Selector (Desktop) */}
      <div className="hidden md:block space-y-2">
        <label className="text-xs font-semibold text-[#3E4A40]">Interview Stage / Round:</label>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 snap-x">
          {rounds.map((rnd) => {
            const isSelected = rnd.id === selectedRoundId;
            return (
              <button
                key={rnd.id}
                onClick={() => handleSelectRound(rnd.id)}
                className={`snap-start px-3.5 py-2 text-xs rounded border transition-colors flex items-center gap-2 whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#395144] text-white border-[#395144] font-semibold'
                    : 'bg-white text-[#3E4A40] border-[#CBD4C7] hover:bg-[#F6F7F4]'
                }`}
              >
                <span>{rnd.roundName}</span>
                {rnd.isFinalRound && (
                  <span className="px-1.5 py-0.5 bg-[#F0EBCE] text-[#395144] font-bold rounded text-[10px]">
                    FINAL ROUND (NO HOLD)
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Batches Selector Bar (Desktop) */}
      <div className="hidden md:block space-y-2">
        <label className="text-xs font-semibold text-[#3E4A40]">Select Batch to Evaluate:</label>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 snap-x">
          {batches.length === 0 ? (
            <div className="text-xs text-[#6B776D] py-1">
              No batches created yet by student coordinators for this round.
            </div>
          ) : (
            batches.map((b) => {
              const isSelected = b.id === selectedBatchId;
              const isSubmitted = b.status === 'SUBMITTED';
              const bsCount = ironStorage.getBatchStudents(b.id).length;

              return (
                <button
                  key={b.id}
                  onClick={() => handleSelectBatch(b.id)}
                  className={`snap-start px-3 py-1.5 text-xs rounded border transition-colors flex items-center gap-2 whitespace-nowrap ${
                    isSelected
                      ? 'border-[#395144] bg-[#EEF1EC] font-semibold text-[#395144]'
                      : 'border-[#DDE3DA] bg-white text-[#525E54] hover:bg-[#F6F7F4]'
                  }`}
                >
                  {isSubmitted ? (
                    <Lock className="w-3 h-3 text-[#525E54]" />
                  ) : (
                    <Clock className="w-3 h-3 text-emerald-600" />
                  )}
                  <span>{b.batchName} ({bsCount})</span>
                  <StatusBadge status={b.status} className="text-[10px] py-0 px-1" />
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Evaluation Main Card */}
      {selectedBatch ? (
        <div className="border border-[#DDE3DA] bg-white rounded-xl md:rounded-lg p-3.5 sm:p-5 space-y-4 sm:space-y-5">
          {/* Header of Batch */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DDE3DA] pb-3 sm:pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#395144] break-words">{selectedBatch.batchName}</h3>
                <StatusBadge status={selectedBatch.status} />
                {isFinalRound && (
                  <span className="text-[10px] sm:text-[11px] font-semibold text-[#395144] bg-[#F0EBCE] border border-[#CBB682] px-2 py-0.5 rounded">
                    Final Placement Round
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-[#525E54] mt-1 leading-relaxed">
                {isFinalRound ? (
                  <span>
                    <strong>Rule 22:</strong> Only <strong>SELECT</strong> allowed. Selected candidates are placed; untouched are rejected on submit.
                  </span>
                ) : (
                  <span>
                    <strong>Rule 16:</strong> <strong>SELECT</strong> advances. <strong>HOLD</strong> carries forward. Untouched are auto-rejected on submit.
                  </span>
                )}
              </p>
            </div>

            {/* Submit / Edit Batch CTA (HR-only edit permission even after submission) */}
            {!isBatchSubmitted ? (
              <button
                type="button"
                disabled={batchStudents.length === 0}
                onClick={() => setIsSubmitConfirmOpen(true)}
                className="min-h-11 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] disabled:bg-[#C6CFC3] rounded-lg sm:rounded transition-colors w-full sm:w-auto shrink-0 shadow-xs"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit & Freeze Batch</span>
              </button>
            ) : isEditingSubmitted ? (
              <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setIsEditingSubmitted(false)}
                  className="min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg sm:rounded hover:bg-[#F6F7F4] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setIsSubmitConfirmOpen(true)}
                  className="min-h-11 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 sm:py-1.5 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg sm:rounded transition-colors shadow-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save & Re-Freeze</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
                <div className="py-1.5 px-2.5 bg-[#EEF1EC] border border-[#CBD4C7] rounded-lg sm:rounded text-[11px] sm:text-xs font-mono text-[#3E4A40] inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#525E54]" />
                  <span>FROZEN</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingSubmitted(true)}
                  className="flex-1 sm:flex-none min-h-11 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-semibold text-[#395144] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-lg sm:rounded transition-colors shadow-xs"
                  title="Modify submitted evaluations (HR Only)"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#3E4A40]" />
                  <span>Edit Evaluation</span>
                </button>
              </div>
            )}
          </div>

          {/* Frozen Banner or Edit Mode Banner */}
          {isBatchSubmitted && (
            isEditingSubmitted ? (
              <div className="p-3 bg-[#FBF6E6] border border-[#CBB682] rounded-lg sm:rounded text-xs text-[#5C441B] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#765B30] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    <strong>HR Edit Mode Active:</strong> Modify decisions below, then tap <strong>Save & Re-Freeze</strong> to update next-round and placement records.
                  </span>
                </div>
                <div className="hidden sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsEditingSubmitted(false)}
                    className="px-2.5 py-1 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded hover:bg-[#F6F7F4]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSubmitConfirmOpen(true)}
                    className="px-3 py-1 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] rounded flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save & Re-Freeze</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-[#F6F7F4] border border-[#CBD4C7] rounded-lg sm:rounded text-xs text-[#3E4A40] flex items-start gap-2">
                <Lock className="w-4 h-4 text-[#525E54] shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  <strong>Locked & Submitted:</strong> Submitted on {selectedBatch.submittedAt ? formatIstTimestamp(selectedBatch.submittedAt) : 'N/A'}. Tap <strong>Edit Evaluation</strong> if changes are required.
                </span>
              </div>
            )
          )}

          {/* Live Decision Counter (Visible when drafting or editing) */}
          {(!isBatchSubmitted || isEditingSubmitted) && batchStudents.length > 0 && (
            <div className={`grid ${isFinalRound ? 'grid-cols-2' : 'grid-cols-3'} gap-2 sm:gap-3 text-center text-xs`}>
              <div className="p-2 sm:p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-lg sm:rounded">
                <span className="text-emerald-800 block text-[10px] sm:text-[11px] font-semibold">
                  <span className="sm:hidden">Select</span>
                  <span className="hidden sm:inline">To be SELECTED</span>
                </span>
                <span className="font-mono tabular-nums text-lg font-bold text-[#395144]">{currentSelects}</span>
              </div>
              {!isFinalRound && (
                <div className="p-2 sm:p-2.5 bg-[#FBF6E6] border border-[#DFD0A8] rounded-lg sm:rounded">
                  <span className="text-[#6A4F22] block text-[10px] sm:text-[11px] font-semibold">
                    <span className="sm:hidden">Hold</span>
                    <span className="hidden sm:inline">To be HELD (Pending)</span>
                  </span>
                  <span className="font-mono tabular-nums text-lg font-bold text-[#5C441B]">{currentHolds}</span>
                </div>
              )}
              <div className="p-2 sm:p-2.5 bg-rose-50/60 border border-rose-200 rounded-lg sm:rounded">
                <span className="text-rose-800 block text-[10px] sm:text-[11px] font-semibold">
                  <span className="sm:hidden">Auto-Reject</span>
                  <span className="hidden sm:inline">No Action (Auto-Reject)</span>
                </span>
                <span className="font-mono tabular-nums text-lg font-bold text-rose-900">{currentNone}</span>
              </div>
            </div>
          )}

          {/* Search, Filter and Results Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3 bg-[#F6F7F4] p-2.5 sm:p-3 rounded-lg border border-[#DDE3DA]">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 w-full md:w-auto">
              <div className="relative w-full sm:w-64">
                <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-[#6B776D]">
                  <Search className="w-3.5 h-3.5" />
                </span>
                <input
                  type="text"
                  placeholder="Search by name, roll no, branch..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full min-h-10 sm:min-h-0 pl-8 pr-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50] bg-white"
                />
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#525E54] font-medium shrink-0">Decision:</span>
                <select
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value as any)}
                  className="flex-1 sm:flex-none min-h-10 sm:min-h-0 px-2.5 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50] bg-white"
                >
                  <option value="ALL">All Decisions</option>
                  <option value="SELECT">To be SELECTED</option>
                  {!isFinalRound && <option value="HOLD">To be HELD</option>}
                  <option value="NONE">No Action (Auto-Reject)</option>
                </select>
              </div>
            </div>

            {/* Range Counter and Rows Selector */}
            <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-[#525E54]">
              <div className="font-mono tabular-nums text-[11px] sm:text-xs">
                Showing <strong className="text-[#1F2B24]">{totalBatchStudents === 0 ? 0 : startIndex + 1}–{endIndex}</strong> of{' '}
                <strong className="text-[#1F2B24]">{totalBatchStudents.toLocaleString()}</strong>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[#6B776D] text-[11px]">Rows:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="min-h-9 sm:min-h-0 px-2 py-1 text-xs border border-[#CBD4C7] rounded-lg sm:rounded bg-white font-mono focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>
          </div>

          {/* Students Evaluation Table */}
          {filteredBatchStudents.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#6B776D] border border-dashed border-[#DDE3DA] rounded">
              {batchStudents.length === 0
                ? 'No students have been assigned to this batch by the student coordinator yet.'
                : 'No students matched your search and decision filters.'}
            </div>
          ) : (
            <>
              {/* Mobile Evaluation Cards */}
              <div className="space-y-2.5 md:hidden">
                {paginatedBatchStudents.map((bs) => {
                  const s = studentMap.get(bs.studentId);
                  const currentAction = getStudentAction(bs.studentId);
                  const finalResult = resultMap.get(bs.studentId);
                  return (
                    <div key={bs.id} className="rounded-xl border border-[#DDE3DA] bg-white p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-bold text-[#395144]">{s?.rollNumber}</div>
                          <div className="text-sm font-semibold text-[#1F2B24] truncate">{s?.fullName}</div>
                          <div className="text-[11px] text-[#525E54] mt-0.5">
                            {s?.branch} · CGPA <span className="font-mono font-semibold text-[#1F2B24]">{s?.cgpa.toFixed(2)}</span>
                          </div>
                        </div>
                        {isBatchSubmitted && !isEditingSubmitted ? (
                          <StatusBadge status={finalResult || (currentAction === 'SELECT' ? 'SELECTED' : currentAction === 'HOLD' ? 'HOLD' : 'REJECTED')} />
                        ) : currentAction === 'NONE' ? (
                          <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold text-rose-700 bg-rose-50 border border-rose-200">
                            Auto-Reject
                          </span>
                        ) : null}
                      </div>
                      {(!isBatchSubmitted || isEditingSubmitted) && (
                        <div className={`grid gap-2 pt-2 border-t border-[#EEF1EC] ${!isFinalRound ? 'grid-cols-2' : 'grid-cols-1'}`}>
                          <button
                            type="button"
                            onClick={() => handleAction(bs.id, bs.studentId, 'SELECT')}
                            className={`min-h-11 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 ${
                              currentAction === 'SELECT'
                                ? 'bg-[#395144] text-white border-[#395144]'
                                : 'bg-white text-[#3E4A40] border-[#CBD4C7] active:bg-[#F6F7F4]'
                            }`}
                          >
                            <Check className="w-4 h-4" />
                            <span>SELECT</span>
                          </button>
                          {!isFinalRound && (
                            <button
                              type="button"
                              onClick={() => handleAction(bs.id, bs.studentId, 'HOLD')}
                              className={`min-h-11 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 ${
                                currentAction === 'HOLD'
                                  ? 'bg-[#8F6F37] text-white border-[#765B30]'
                                  : 'bg-white text-[#3E4A40] border-[#CBD4C7] active:bg-[#FBF6E6]'
                              }`}
                            >
                              <PauseCircle className="w-4 h-4" />
                              <span>HOLD</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Evaluation Table */}
              <div className="hidden md:block border border-[#DDE3DA] rounded overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[800px]">
                  <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="py-2.5 px-3">Roll Number</th>
                      <th className="py-2.5 px-3">Student Name</th>
                      <th className="py-2.5 px-3">Department</th>
                      <th className="py-2.5 px-3">CGPA</th>
                      <th className="py-2.5 px-3 text-right">
                        {isBatchSubmitted && !isEditingSubmitted ? 'Final Decision' : 'Evaluation Decision'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DDE3DA]">
                    {paginatedBatchStudents.map((bs) => {
                      const s = studentMap.get(bs.studentId);
                      const currentAction = getStudentAction(bs.studentId);
                      const finalResult = resultMap.get(bs.studentId);

                      return (
                        <tr key={bs.id} className="hover:bg-[#F6F7F4]">
                          <td className="py-3 px-3 font-mono font-medium text-[#395144]">{s?.rollNumber}</td>
                          <td className="py-3 px-3 font-medium text-[#1F2B24]">{s?.fullName}</td>
                          <td className="py-3 px-3 text-[#525E54]">{s?.branch} · {s?.department}</td>
                          <td className="py-3 px-3 font-mono font-semibold text-[#1F2B24]">{s?.cgpa.toFixed(2)}</td>
                          <td className="py-3 px-3 text-right">
                            {isBatchSubmitted && !isEditingSubmitted ? (
                              <span className="inline-block">
                                <StatusBadge status={finalResult || (currentAction === 'SELECT' ? 'SELECTED' : currentAction === 'HOLD' ? 'HOLD' : 'REJECTED')} />
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleAction(bs.id, bs.studentId, 'SELECT')}
                                  className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors flex items-center gap-1 ${
                                    currentAction === 'SELECT'
                                      ? 'bg-[#395144] text-white border-[#395144] shadow-xs'
                                      : 'bg-white text-[#3E4A40] border-[#CBD4C7] hover:border-[#4E6C50] hover:text-[#395144]'
                                  }`}
                                >
                                  <Check className="w-3 h-3" />
                                  <span>SELECT</span>
                                </button>

                                {!isFinalRound && (
                                  <button
                                    type="button"
                                    onClick={() => handleAction(bs.id, bs.studentId, 'HOLD')}
                                    className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors flex items-center gap-1 ${
                                      currentAction === 'HOLD'
                                        ? 'bg-[#8F6F37] text-white border-[#765B30] shadow-xs'
                                        : 'bg-white text-[#3E4A40] border-[#CBD4C7] hover:border-[#AA8B56] hover:text-[#765B30]'
                                    }`}
                                  >
                                    <PauseCircle className="w-3 h-3" />
                                    <span>HOLD</span>
                                  </button>
                                )}

                                {currentAction === 'NONE' && (
                                  <span className="text-[11px] text-[#6B776D] font-mono pl-1">
                                    No Action
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Pagination Footer Controls */}
          {totalPages > 1 && (
            <>
              {/* Simplified touch-friendly mobile pagination */}
              <div className="flex sm:hidden items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => handlePageChange(safePage - 1)}
                  className="min-h-10 px-3.5 inline-flex items-center gap-1 rounded-lg border border-[#CBD4C7] bg-white font-semibold text-[#3E4A40] active:bg-[#F6F7F4] disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Prev</span>
                </button>
                <span className="font-mono tabular-nums text-[#525E54]">
                  <strong className="text-[#1F2B24]">{safePage}</strong> / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => handlePageChange(safePage + 1)}
                  className="min-h-10 px-3.5 inline-flex items-center gap-1 rounded-lg border border-[#CBD4C7] bg-white font-semibold text-[#3E4A40] active:bg-[#F6F7F4] disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Full desktop pagination */}
              <div className="hidden sm:flex items-center justify-between gap-3 pt-1 text-xs text-[#3E4A40]">
                <div className="font-mono tabular-nums text-[#525E54]">
                  Page <strong className="text-[#1F2B24]">{safePage}</strong> of{' '}
                  <strong className="text-[#1F2B24]">{totalPages}</strong>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap justify-center">
                  {/* First Page */}
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => handlePageChange(1)}
                    className="p-1.5 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                    title="First Page"
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  </button>

                  {/* Prev Page */}
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => handlePageChange(safePage - 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>

                  {/* Numeric Page Buttons */}
                  {(() => {
                    const pages: (number | string)[] = [];
                    if (totalPages <= 7) {
                      for (let i = 1; i <= totalPages; i++) pages.push(i);
                    } else {
                      pages.push(1);
                      if (safePage > 3) pages.push('...');
                      const start = Math.max(2, safePage - 1);
                      const end = Math.min(totalPages - 1, safePage + 1);
                      for (let i = start; i <= end; i++) {
                        pages.push(i);
                      }
                      if (safePage < totalPages - 2) pages.push('...');
                      pages.push(totalPages);
                    }

                    return pages.map((p, idx) => {
                      if (typeof p === 'string') {
                        return (
                          <span key={`dots-${idx}`} className="px-1 text-[#6B776D] font-mono">
                            ...
                          </span>
                        );
                      }
                      const isActive = p === safePage;
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => handlePageChange(p)}
                          className={`min-w-7 h-7 px-2 font-mono text-xs rounded border transition-colors ${
                            isActive
                              ? 'bg-[#395144] text-white border-[#395144] font-bold'
                              : 'bg-white text-[#3E4A40] border-[#CBD4C7] hover:bg-[#F6F7F4]'
                          }`}
                        >
                          {p}
                        </button>
                      );
                    });
                  })()}

                  {/* Next Page */}
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => handlePageChange(safePage + 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>

                  {/* Last Page */}
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => handlePageChange(totalPages)}
                    className="p-1.5 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                    title="Last Page"
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>

                  {/* Direct Jump Input */}
                  <form onSubmit={handleJumpSubmit} className="flex items-center gap-1 pl-2 ml-1 border-l border-[#DDE3DA]">
                    <span className="text-[11px] text-[#525E54]">Go:</span>
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      value={jumpPageInput}
                      onChange={(e) => setJumpPageInput(e.target.value)}
                      placeholder={`${safePage}`}
                      className="w-12 px-1.5 py-1 text-xs font-mono text-center border border-[#CBD4C7] rounded bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
                    />
                  </form>
                </div>
              </div>
            </>
          )}

          {/* Mobile Bottom Submit / Save Action after scrolling through candidate cards */}
          {(!isBatchSubmitted || isEditingSubmitted) && batchStudents.length > 0 && (
            <div className="md:hidden pt-3 border-t border-[#DDE3DA]">
              {!isBatchSubmitted ? (
                <button
                  type="button"
                  onClick={() => setIsSubmitConfirmOpen(true)}
                  className="w-full min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#395144] active:bg-[#4E6C50] rounded-lg shadow-xs"
                >
                  <Send className="w-4 h-4" />
                  <span>Submit & Freeze Batch</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingSubmitted(false)}
                    className="min-h-11 px-3 py-2 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg"
                  >
                    Cancel Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSubmitConfirmOpen(true)}
                    className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#395144] active:bg-[#4E6C50] rounded-lg shadow-xs"
                  >
                    <Check className="w-4 h-4" />
                    <span>Save & Re-Freeze</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="py-12 text-center text-xs text-[#6B776D] border border-dashed border-[#CBD4C7] rounded">
          Select a batch above to begin evaluation.
        </div>
      )}

      {/* SUBMIT BATCH CONFIRMATION DIALOG (Per Section 49) */}
      <Modal
        isOpen={isSubmitConfirmOpen}
        onClose={() => !isSubmitting && setIsSubmitConfirmOpen(false)}
        title={isEditingSubmitted ? "Confirm Batch Re-Freeze & Save" : "Confirm Batch Submission & Freeze"}
        subtitle={isEditingSubmitted ? "This action recomputes candidate outcomes and updates backend records" : "This action permanently freezes all evaluation decisions"}
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 bg-[#FBF6E6] border border-[#CBB682] rounded text-[#4A3615] space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-[#765B30]" />
              <span>{isEditingSubmitted ? "Re-Evaluation & Freeze Rules" : "Batch Submission Rules"}</span>
            </div>
            <p className="leading-relaxed">
              {isEditingSubmitted ? (
                <>All changes will be recalculated on the server and <strong>re-frozen</strong>.</>
              ) : (
                <>After submission, this batch will be <strong>frozen and stored in the database</strong>.</>
              )}
            </p>
            {isFinalRound ? (
              <ul className="list-disc list-inside space-y-0.5 pt-1 text-[11px]">
                <li><strong>SELECT ({currentSelects}):</strong> Automatic placement records generated / updated.</li>
                <li><strong>No Action ({currentNone}):</strong> Marked as REJECTED (any previous placement revoked).</li>
              </ul>
            ) : (
              <ul className="list-disc list-inside space-y-0.5 pt-1 text-[11px]">
                <li><strong>SELECT ({currentSelects}):</strong> Promoted to next round candidate pool (ACTIVE).</li>
                <li><strong>HOLD ({currentHolds}):</strong> Carried forward as HOLD / Pending candidate.</li>
                <li><strong>No Action ({currentNone}):</strong> Marked as REJECTED (removed from next round pool).</li>
              </ul>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex items-center justify-end gap-2 pt-3 border-t border-[#DDE3DA]">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsSubmitConfirmOpen(false)}
              className="min-h-11 sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg sm:rounded hover:bg-[#F6F7F4] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleConfirmSubmitBatch}
              className="min-h-11 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 sm:py-1.5 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg sm:rounded transition-colors disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isEditingSubmitted ? "Confirm & Re-Freeze" : "Confirm & Submit"}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
