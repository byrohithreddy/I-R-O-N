import React, { useState, useMemo, useEffect } from 'react';
import { User, Drive, DriveRound, Batch, BatchStudent, Student, RoundCandidate } from '../../types';
import { ironStorage } from '../../services/storage';
import { formatIstTimestamp } from '../../utils/date';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { ConfirmDialog } from '../common/ConfirmDialog';
import {
  Users,
  Plus,
  Trash2,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  Clock,
  Download,
  Search,
  CheckSquare,
  Square,
  Lock,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';

interface CoordinatorViewProps {
  currentUser: User;
  currentView?: string;
  onRefresh: () => void;
  refreshTick?: number;
}

export const CoordinatorView: React.FC<CoordinatorViewProps> = ({
  currentUser,
  currentView,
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
  // Coordinator is assigned to their specific drive (Rule 26)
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
  const [activeBatchId, setActiveBatchId] = useState<string>(
    batches.length > 0 ? batches[0].id : ''
  );

  useEffect(() => {
    if (batches.length > 0 && (!activeBatchId || !batches.some((b) => b.id === activeBatchId))) {
      setActiveBatchId(batches[0].id);
    } else if (batches.length === 0 && activeBatchId) {
      setActiveBatchId('');
    }
  }, [batches, activeBatchId]);

  const activeBatch = batches.find((b) => b.id === activeBatchId);

  // Mobile-only pane switcher so coordinators can move cleanly between Batch Management and Active Roster
  const [mobilePane, setMobilePane] = useState<'batches' | 'roster'>('batches');

  useEffect(() => {
    if (currentView === 'coordinator-batches') {
      setMobilePane('batches');
    }
  }, [currentView]);

  const currentRoundIndex = rounds.findIndex((r) => r.id === selectedRoundId);
  const currentBatchIndex = batches.findIndex((b) => b.id === activeBatchId);

  const handleSelectRound = (roundId: string) => {
    setSelectedRoundId(roundId);
    const bList = ironStorage.getBatches(roundId);
    setActiveBatchId(bList.length > 0 ? bList[0].id : '');
  };

  const handleOpenCreateBatch = () => {
    setBatchName(`Batch ${batches.length + 1}`);
    setCapacity(30);
    setCapacityType('LIMITED');
    setBatchError(null);
    setIsCreateBatchOpen(true);
  };

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  // Helper to calculate outcomes for a batch
  const getBatchOutcomes = (batchId: string) => {
    const bStudents = ironStorage.getBatchStudents(batchId);
    const bEvals = ironStorage.getEvaluations(batchId);
    const evalMap = new Map(bEvals.map((e) => [e.studentId, e.action]));
    const bResults = ironStorage.getRoundResults().filter((rr) => rr.batchId === batchId);
    const resultMap = new Map(bResults.map((rr) => [rr.studentId, rr.result]));

    let selected = 0;
    let hold = 0;
    let rejected = 0;

    bStudents.forEach((bs) => {
      const outcome =
        resultMap.get(bs.studentId) ||
        (evalMap.get(bs.studentId) === 'SELECT'
          ? 'SELECTED'
          : evalMap.get(bs.studentId) === 'HOLD'
          ? 'HOLD'
          : 'REJECTED');
      if (outcome === 'SELECTED') selected++;
      else if (outcome === 'HOLD') hold++;
      else rejected++;
    });

    return { selected, hold, rejected, total: bStudents.length };
  };

  // Helper to get outcome for a student in a submitted batch
  const getStudentOutcome = (batchId: string, studentId: string) => {
    const bResults = ironStorage.getRoundResults().filter((rr) => rr.batchId === batchId);
    const foundResult = bResults.find((rr) => rr.studentId === studentId);
    if (foundResult) return foundResult.result;

    const bEvals = ironStorage.getEvaluations(batchId);
    const foundEval = bEvals.find((e) => e.studentId === studentId);
    if (foundEval) {
      if (foundEval.action === 'SELECT') return 'SELECTED';
      if (foundEval.action === 'HOLD') return 'HOLD';
      return 'REJECTED';
    }
    return 'REJECTED';
  };

  // Modals
  const [isCreateBatchOpen, setIsCreateBatchOpen] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [deleteBatchCandidate, setDeleteBatchCandidate] = useState<Batch | null>(null);

  // Create Batch Form
  const [batchName, setBatchName] = useState('');
  const [capacityType, setCapacityType] = useState<'LIMITED' | 'UNLIMITED'>('LIMITED');
  const [capacity, setCapacity] = useState<number>(30);
  const [batchError, setBatchError] = useState<string | null>(null);

  // Student Assignment State (Per Section 27.1: Bulk Selection & Select All)
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [assignSearch, setAssignSearch] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSuccess, setAssignSuccess] = useState<string | null>(null);

  // Candidates for selected round
  const roundCandidates = selectedRoundId ? ironStorage.getCandidates(selectedRoundId) : [];

  // All batch assignments in this round (Rule 15: Student Batch Uniqueness)
  // Defensively ensure assignments only count if their batch currently exists in this round
  const existingBatchIdSet = useMemo(() => new Set(batches.map((b) => b.id)), [batches]);
  const allBatchStudentsInRound = ironStorage
    .getBatchStudents()
    .filter((bs) => bs.roundId === selectedRoundId && existingBatchIdSet.has(bs.batchId));
  const assignedStudentIdsInRound = new Set(allBatchStudentsInRound.map((bs) => bs.studentId));

  // Current batch students
  const currentBatchStudents = activeBatch ? ironStorage.getBatchStudents(activeBatch.id) : [];

  // Batch Students Pagination & Filter State
  const [batchSearchTerm, setBatchSearchTerm] = useState('');
  const [batchCurrentPage, setBatchCurrentPage] = useState(1);
  const [batchPageSize, setBatchPageSize] = useState(50);
  const [batchJumpPageInput, setBatchJumpPageInput] = useState('');

  // Reset page when active batch, search term, or page size changes
  useEffect(() => {
    setBatchCurrentPage(1);
  }, [activeBatchId, batchSearchTerm, batchPageSize]);

  // Filtered batch students
  const filteredBatchStudents = useMemo(() => {
    const clean = batchSearchTerm.trim().toLowerCase();
    return currentBatchStudents.filter((bs) => {
      const s = studentMap.get(bs.studentId);
      if (!s) return false;
      if (!clean) return true;
      return (
        s.fullName.toLowerCase().includes(clean) ||
        s.rollNumber.toLowerCase().includes(clean) ||
        s.branch.toLowerCase().includes(clean) ||
        (s.department && s.department.toLowerCase().includes(clean))
      );
    });
  }, [currentBatchStudents, studentMap, batchSearchTerm]);

  const totalBatchStudents = filteredBatchStudents.length;
  const totalBatchPages = Math.max(1, Math.ceil(totalBatchStudents / batchPageSize));
  const safeBatchPage = Math.min(Math.max(1, batchCurrentPage), totalBatchPages);
  const batchStartIndex = (safeBatchPage - 1) * batchPageSize;
  const batchEndIndex = Math.min(batchStartIndex + batchPageSize, totalBatchStudents);

  const paginatedBatchStudents = useMemo(() => {
    return filteredBatchStudents.slice(batchStartIndex, batchEndIndex);
  }, [filteredBatchStudents, batchStartIndex, batchEndIndex]);

  const handleBatchPageChange = (newPage: number) => {
    const target = Math.min(Math.max(1, newPage), totalBatchPages);
    setBatchCurrentPage(target);
  };

  const handleBatchJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(batchJumpPageInput, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= totalBatchPages) {
      setBatchCurrentPage(parsed);
      setBatchJumpPageInput('');
    }
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBatchError(null);

    if (!batchName.trim()) {
      setBatchError('Batch name is required.');
      return;
    }

    if (capacityType === 'LIMITED' && (!capacity || capacity <= 0)) {
      setBatchError('Capacity must be greater than 0.');
      return;
    }

    if (!assignedDrive) return;
    try {
      const newB = await ironStorage.createBatchAsync(
        selectedRoundId,
        assignedDrive.id,
        batchName,
        capacityType,
        capacityType === 'LIMITED' ? capacity : undefined,
        currentUser.username
      );
      setIsCreateBatchOpen(false);
      setBatchName('');
      setActiveBatchId(newB.id);
      setMobilePane('roster');
      onRefresh();
    } catch (err: any) {
      setBatchError(err.message || 'Error creating batch on server.');
    }
  };

  const handleDeleteBatch = async () => {
    if (!deleteBatchCandidate) return;
    try {
      await ironStorage.deleteBatchAsync(deleteBatchCandidate.id);
      setDeleteBatchCandidate(null);
      if (activeBatchId === deleteBatchCandidate.id) {
        const remaining = batches.filter((b) => b.id !== deleteBatchCandidate.id);
        setActiveBatchId(remaining.length > 0 ? remaining[0].id : '');
      }
      onRefresh();
      // Ensure backend sync is executed immediately
      await ironStorage.syncWithBackend().catch(console.warn);
    } catch (err: any) {
      alert(`Delete failed: ${err.message}`);
    }
  };

  const handleOpenAssignModal = () => {
    setSelectedStudentIds(new Set());
    setAssignSearch('');
    setAssignError(null);
    setAssignSuccess(null);
    setIsAssignOpen(true);
  };

  const handleToggleStudent = (studentId: string) => {
    const next = new Set(selectedStudentIds);
    if (next.has(studentId)) {
      next.delete(studentId);
    } else {
      next.add(studentId);
    }
    setSelectedStudentIds(next);
  };

  // Filter available candidates for assignment modal
  const eligibleCandidatesForModal = roundCandidates
    .map((c) => {
      const s = studentMap.get(c.studentId) || {
        id: c.studentId,
        rollNumber: c.studentId,
        fullName: 'Student Candidate',
        email: '',
        phone: '',
        college: '',
        branch: 'General',
        department: '',
        academicYear: '',
        cgpa: 0,
        backlogCount: 0,
        historyOfBacklogs: 0,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      };
      const isAssigned = assignedStudentIdsInRound.has(c.studentId);
      return {
        candidate: c,
        student: s,
        isAssigned,
      };
    })
    .filter((item) => {
      if (!assignSearch.trim()) return true;
      const q = assignSearch.toLowerCase();
      return (
        item.student.fullName.toLowerCase().includes(q) ||
        item.student.rollNumber.toLowerCase().includes(q) ||
        item.student.branch.toLowerCase().includes(q)
      );
    });

  // Unassigned candidates in this round
  const unassignedInView = eligibleCandidatesForModal.filter((item) => !item.isAssigned);

  // Modal Candidates Pagination
  const [modalCurrentPage, setModalCurrentPage] = useState(1);
  const [modalPageSize, setModalPageSize] = useState(50);

  useEffect(() => {
    setModalCurrentPage(1);
  }, [assignSearch, isAssignOpen, modalPageSize]);

  const totalModalCandidates = eligibleCandidatesForModal.length;
  const totalModalPages = Math.max(1, Math.ceil(totalModalCandidates / modalPageSize));
  const safeModalPage = Math.min(Math.max(1, modalCurrentPage), totalModalPages);
  const modalStartIndex = (safeModalPage - 1) * modalPageSize;
  const modalEndIndex = Math.min(modalStartIndex + modalPageSize, totalModalCandidates);

  const paginatedModalCandidates = useMemo(() => {
    return eligibleCandidatesForModal.slice(modalStartIndex, modalEndIndex);
  }, [eligibleCandidatesForModal, modalStartIndex, modalEndIndex]);

  const handleSelectAll = () => {
    if (selectedStudentIds.size === unassignedInView.length && unassignedInView.length > 0) {
      // Deselect all
      setSelectedStudentIds(new Set());
    } else {
      // Select all unassigned
      const next = new Set<string>();
      unassignedInView.forEach((item) => next.add(item.student!.id));
      setSelectedStudentIds(next);
    }
  };

  const handleConfirmAssignment = async () => {
    if (!activeBatch) return;
    setAssignError(null);

    const ids = Array.from(selectedStudentIds);
    if (ids.length === 0) {
      setAssignError('Please select at least one student.');
      return;
    }

    try {
      const res = await ironStorage.addStudentsToBatchAsync(
        activeBatch.id,
        selectedRoundId,
        ids,
        currentUser.username
      );

      if (res.errors.length > 0) {
        setAssignError(res.errors.join('; '));
      }

      if (res.addedCount > 0) {
        setAssignSuccess(`Added ${res.addedCount} student(s) to ${activeBatch.batchName}.`);
        setSelectedStudentIds(new Set());
        setTimeout(() => {
          setIsAssignOpen(false);
          setAssignSuccess(null);
        }, 1200);
      }
      onRefresh();
    } catch (err: any) {
      setAssignError(err.message || 'Failed to add students to batch.');
    }
  };

  const handleRemoveStudent = async (studentId: string) => {
    if (!activeBatch) return;
    try {
      await ironStorage.removeStudentFromBatchAsync(activeBatch.id, studentId);
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'Failed to remove student from batch.');
    }
  };

  if (!assignedDrive) {
    return (
      <div className="p-8 text-center text-xs text-[#525E54]">
        No drive assigned to this coordinator account.
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 min-w-0">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 border-b border-[#DDE3DA] pb-3 sm:pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#395144] break-words">
              Coordinator: {assignedDrive.companyName}
            </h1>
            <StatusBadge status={assignedDrive.status} />
          </div>
          <p className="text-[11px] sm:text-xs text-[#525E54] mt-1 leading-relaxed">
            Date: <span className="font-mono text-[#1F2B24]">{assignedDrive.driveDate}</span>
            <span className="mx-1.5 text-[#C5CFC1]">·</span>
            <span>{assignedDrive.location}</span>
            <span className="mx-1.5 text-[#C5CFC1]">·</span>
            <span className="font-mono text-[#1F2B24]">{assignedDrive.package}</span>
          </p>
        </div>
      </div>

      {/* Round Selection: Mobile Stepper + Dropdown */}
      <div className="md:hidden rounded-xl border border-[#DDE3DA] bg-white p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#525E54]">
            Round Navigation
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#395144] font-semibold">
            {rounds.length > 0 ? `${Math.max(1, currentRoundIndex + 1)} / ${rounds.length}` : '0 / 0'}
          </span>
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
            aria-label="Select recruitment round"
            value={selectedRoundId}
            onChange={(e) => handleSelectRound(e.target.value)}
            className="min-h-11 flex-1 min-w-0 px-3 text-xs font-semibold text-[#395144] bg-white border border-[#CBD4C7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4E6C50]/30"
          >
            {rounds.map((rnd) => {
              const count = ironStorage.getCandidates(rnd.id).length;
              return (
                <option key={rnd.id} value={rnd.id}>
                  {rnd.roundName} ({count}){rnd.isFinalRound ? ' · Final' : ''}
                </option>
              );
            })}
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
        {selectedRound && (
          <div className="flex items-center justify-between text-[11px] text-[#525E54] pt-0.5">
            <span className="font-mono tabular-nums">
              {roundCandidates.length} eligible · {batches.length} {batches.length === 1 ? 'batch' : 'batches'}
            </span>
            {selectedRound.isFinalRound && (
              <span className="px-1.5 py-0.5 rounded bg-[#F0EBCE] text-[#395144] font-semibold text-[10px]">
                ★ Final Round
              </span>
            )}
          </div>
        )}
      </div>

      {/* Round Selection Tabs (Desktop) */}
      <div className="hidden md:block space-y-2">
        <label className="text-xs font-semibold text-[#3E4A40]">Recruitment Rounds:</label>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 snap-x">
          {rounds.map((rnd) => {
            const count = ironStorage.getCandidates(rnd.id).length;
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
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                  isSelected ? 'bg-[#4E6C50] text-[#F0EBCE]' : 'bg-[#EEF1EC] text-[#525E54]'
                }`}>
                  {count} candidates
                </span>
                {rnd.isFinalRound && (
                  <span className="text-[10px] text-[#D8BE8A]">★ Final</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Batch Quick-Jump & Pane Toggle */}
      <div className="md:hidden space-y-2.5">
        <div className="rounded-xl border border-[#DDE3DA] bg-white p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#525E54]">
              Batch Controls
            </span>
            <button
              type="button"
              onClick={handleOpenCreateBatch}
              className="min-h-10 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-[#395144] active:bg-[#4E6C50] rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New Batch</span>
            </button>
          </div>

          {batches.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentBatchIndex <= 0}
                onClick={() => {
                  setActiveBatchId(batches[currentBatchIndex - 1].id);
                  setMobilePane('roster');
                }}
                aria-label="Previous batch"
                className="min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-[#CBD4C7] bg-[#F6F7F4] text-[#395144] active:bg-[#E7ECE5] disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                aria-label="Select batch"
                value={activeBatchId}
                onChange={(e) => {
                  setActiveBatchId(e.target.value);
                  setMobilePane('roster');
                }}
                className="min-h-11 flex-1 min-w-0 px-3 text-xs font-semibold text-[#395144] bg-white border border-[#CBD4C7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4E6C50]/30"
              >
                {batches.map((b) => {
                  const bCount = ironStorage.getBatchStudents(b.id).length;
                  const capLabel = b.capacityType === 'LIMITED' ? `${bCount}/${b.capacity}` : `${bCount}`;
                  return (
                    <option key={b.id} value={b.id}>
                      {b.status === 'SUBMITTED' ? '[Frozen] ' : ''}{b.batchName} ({capLabel})
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={currentBatchIndex < 0 || currentBatchIndex >= batches.length - 1}
                onClick={() => {
                  setActiveBatchId(batches[currentBatchIndex + 1].id);
                  setMobilePane('roster');
                }}
                aria-label="Next batch"
                className="min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-[#CBD4C7] bg-[#F6F7F4] text-[#395144] active:bg-[#E7ECE5] disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Segmented View Toggle: Batches List vs Active Roster */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#EEF1EC] border border-[#DDE3DA]">
            <button
              type="button"
              onClick={() => setMobilePane('batches')}
              className={`min-h-10 rounded-md text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                mobilePane === 'batches'
                  ? 'bg-white text-[#395144] shadow-xs'
                  : 'text-[#525E54]'
              }`}
            >
              <span>Batches</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#EEF1EC] text-[#395144] tabular-nums">
                {batches.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('roster')}
              className={`min-h-10 rounded-md text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                mobilePane === 'roster'
                  ? 'bg-white text-[#395144] shadow-xs'
                  : 'text-[#525E54]'
              }`}
            >
              <span className="truncate max-w-[95px]">
                {activeBatch ? activeBatch.batchName : 'Roster'}
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#EEF1EC] text-[#395144] tabular-nums">
                {currentBatchStudents.length}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Batch Workspace Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
        {/* Left Column: Batches List */}
        <div className={`${mobilePane === 'batches' ? 'block' : 'hidden'} md:block space-y-3`}>
          <div className="hidden md:flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#1F2B24] uppercase tracking-wider">
              Batches in {selectedRound?.roundName}
            </h2>
            <button
              type="button"
              onClick={handleOpenCreateBatch}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1F2B24] hover:text-[#525E54] hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Batch</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {batches.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B776D] border border-dashed border-[#CBD4C7] rounded-xl space-y-3">
                <p>No batches created for this round yet.</p>
                <button
                  type="button"
                  onClick={handleOpenCreateBatch}
                  className="md:hidden min-h-11 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#395144] rounded-lg"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create First Batch</span>
                </button>
              </div>
            ) : (
              batches.map((b) => {
                const bStudents = ironStorage.getBatchStudents(b.id);
                const isSelected = b.id === activeBatchId;
                const isFull = b.capacityType === 'LIMITED' && b.capacity !== null && bStudents.length >= b.capacity;
                const isSubmitted = b.status === 'SUBMITTED';
                const bOutcomes = isSubmitted ? getBatchOutcomes(b.id) : null;
                const fillPct =
                  b.capacityType === 'LIMITED' && b.capacity
                    ? Math.min(100, Math.round((bStudents.length / b.capacity) * 100))
                    : 0;

                return (
                  <div
                    key={b.id}
                    onClick={() => {
                      setActiveBatchId(b.id);
                      setMobilePane('roster');
                    }}
                    className={`p-3.5 rounded-xl md:rounded border cursor-pointer transition-all ${
                      isSelected
                        ? 'border-[#395144] bg-[#F6F7F4] shadow-xs'
                        : 'border-[#DDE3DA] bg-white hover:border-[#AAB7A6]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isSubmitted && <Lock className="w-3.5 h-3.5 text-[#525E54] shrink-0" />}
                        <span className="font-semibold text-sm md:text-xs text-[#395144] truncate">
                          {b.batchName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSubmitted ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold text-[#1F2B24] bg-[#E2E7DF] border border-[#CBD4C7]">
                            FROZEN
                          </span>
                        ) : (
                          <StatusBadge status={b.status} />
                        )}
                        {!isSubmitted && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteBatchCandidate(b);
                            }}
                            className="min-h-9 min-w-9 md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg text-[#6B776D] hover:text-rose-600 active:bg-rose-50 md:p-0.5"
                            title="Delete Batch"
                            aria-label={`Delete ${b.batchName}`}
                          >
                            <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#525E54] font-mono tabular-nums">
                      <span>
                        {b.capacityType === 'LIMITED'
                          ? `${bStudents.length} / ${b.capacity} seats`
                          : `${bStudents.length} / Unlimited`}
                      </span>
                      {isFull && !isSubmitted ? (
                        <span className="text-[#765B30] font-semibold uppercase">Full</span>
                      ) : (
                        <span className="md:hidden text-[#395144] font-sans font-semibold inline-flex items-center gap-0.5">
                          Open <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>

                    {b.capacityType === 'LIMITED' && b.capacity ? (
                      <div className="mt-2 h-1.5 w-full rounded-full bg-[#E5EAE2] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isSubmitted
                              ? 'bg-[#6B776D]'
                              : isFull
                              ? 'bg-[#AA8B56]'
                              : 'bg-[#4E6C50]'
                          }`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    ) : null}

                    {/* Quick Outcome Counts for Frozen Batches */}
                    {isSubmitted && bOutcomes && (
                      <div className="mt-2.5 pt-2 border-t border-[#DDE3DA] grid grid-cols-3 gap-1 text-center text-[11px] font-mono tabular-nums">
                        <span className="text-emerald-700 font-bold">{bOutcomes.selected} Sel</span>
                        <span className="text-[#765B30] font-bold">{bOutcomes.hold} Hold</span>
                        <span className="text-rose-700 font-bold">{bOutcomes.rejected} Rej</span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Active Batch Details & Assigned Students */}
        <div className={`${mobilePane === 'roster' ? 'block' : 'hidden'} md:block md:col-span-2 space-y-4 min-w-0`}>
          {activeBatch ? (
            <div className="border border-[#DDE3DA] bg-white rounded-xl md:rounded-lg p-3.5 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DDE3DA] pb-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {activeBatch.status === 'SUBMITTED' && (
                      <Lock className="w-4 h-4 text-[#3E4A40] shrink-0" />
                    )}
                    <h3 className="text-base font-bold text-[#395144] break-words">{activeBatch.batchName}</h3>
                    {activeBatch.status === 'SUBMITTED' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold text-[#1F2B24] bg-[#E2E7DF] border border-[#CBD4C7]">
                        FROZEN
                      </span>
                    ) : (
                      <StatusBadge status={activeBatch.status} />
                    )}
                  </div>
                  <p className="text-xs text-[#525E54] font-mono tabular-nums mt-0.5">
                    {activeBatch.capacityType === 'LIMITED'
                      ? `${currentBatchStudents.length} of ${activeBatch.capacity} allocated`
                      : `${currentBatchStudents.length} allocated (Unlimited)`}
                  </p>
                </div>

                {activeBatch.status !== 'SUBMITTED' ? (
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={handleOpenAssignModal}
                      className="flex-1 sm:flex-none min-h-11 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg sm:rounded transition-colors"
                    >
                      <UserPlus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      <span>Assign Students</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteBatchCandidate(activeBatch)}
                      aria-label={`Delete ${activeBatch.batchName}`}
                      title="Delete Batch"
                      className="md:hidden min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 active:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="py-1.5 px-3 bg-[#EEF1EC] border border-[#CBD4C7] rounded-lg sm:rounded text-[11px] sm:text-xs font-semibold text-[#3E4A40] inline-flex items-center gap-1.5 self-start sm:self-auto">
                    <Lock className="w-3.5 h-3.5 text-[#525E54] shrink-0" />
                    <span>Read-only · Evaluated by HR</span>
                  </div>
                )}
              </div>

              {/* Frozen Batch Overview Banner & Outcome Cards */}
              {activeBatch.status === 'SUBMITTED' && (() => {
                const outcomes = getBatchOutcomes(activeBatch.id);
                return (
                  <div className="p-3 sm:p-4 bg-[#F6F7F4] border border-[#CBD4C7] rounded-lg space-y-2.5 sm:space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-[#395144] font-bold">
                        <Lock className="w-3.5 h-3.5 text-[#1F2B24]" />
                        <span>BATCH FROZEN & LOCKED</span>
                      </div>
                      <span className="text-[11px] font-mono text-[#525E54]">
                        {activeBatch.submittedAt ? formatIstTimestamp(activeBatch.submittedAt, { hour: '2-digit', minute: '2-digit' }) : 'Official HR Record'}
                      </span>
                    </div>

                    <p className="hidden sm:block text-xs text-[#525E54] leading-relaxed">
                      Company HR has submitted this batch. Candidate results have been permanently recorded in the database.
                      The breakdown below reflects the official status of all assigned candidates:
                    </p>

                    <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-0.5">
                      <div className="p-2 sm:p-3 bg-emerald-50/70 border border-emerald-300 rounded-lg flex flex-col items-center justify-center text-center">
                        <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                          Selected
                        </span>
                        <span className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#395144] mt-0.5">
                          {outcomes.selected}
                        </span>
                      </div>

                      <div className="p-2 sm:p-3 bg-[#FBF6E6] border border-[#CBB682] rounded-lg flex flex-col items-center justify-center text-center">
                        <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#6A4F22]">
                          Hold
                        </span>
                        <span className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#5C441B] mt-0.5">
                          {outcomes.hold}
                        </span>
                      </div>

                      <div className="p-2 sm:p-3 bg-rose-50/70 border border-rose-300 rounded-lg flex flex-col items-center justify-center text-center">
                        <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-rose-800">
                          Rejected
                        </span>
                        <span className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-rose-900 mt-0.5">
                          {outcomes.rejected}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Assigned Students Table with Pagination & Search */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#F6F7F4] p-2.5 rounded-lg border border-[#DDE3DA]">
                  <div className="flex items-center gap-2 w-full sm:w-64">
                    <div className="relative w-full">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-[#6B776D]">
                        <Search className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type="text"
                        placeholder="Search allocated students..."
                        value={batchSearchTerm}
                        onChange={(e) => setBatchSearchTerm(e.target.value)}
                        className="w-full min-h-10 sm:min-h-0 pl-8 pr-3 py-2 sm:py-1 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50] bg-white"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-[#525E54]">
                    <div className="font-mono tabular-nums text-[11px]">
                      Showing <strong className="text-[#1F2B24]">{totalBatchStudents === 0 ? 0 : batchStartIndex + 1}–{batchEndIndex}</strong> of{' '}
                      <strong className="text-[#1F2B24]">{totalBatchStudents.toLocaleString()}</strong>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[#6B776D] text-[10px]">Rows:</span>
                      <select
                        value={batchPageSize}
                        onChange={(e) => setBatchPageSize(Number(e.target.value))}
                        className="min-h-9 sm:min-h-0 px-2 py-1 sm:px-1.5 sm:py-0.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded bg-white font-mono focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
                      >
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                      </select>
                    </div>
                  </div>
                </div>

                {filteredBatchStudents.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#6B776D] border border-dashed border-[#DDE3DA] rounded">
                    {currentBatchStudents.length === 0
                      ? 'No students currently assigned to this batch. Click "Assign Students" to add candidates.'
                      : 'No allocated students matched your search criteria.'}
                  </div>
                ) : (
                  <>
                    {/* Mobile Batch Candidate Cards */}
                    <div className="space-y-2 md:hidden">
                      {paginatedBatchStudents.map((bs) => {
                        const s = studentMap.get(bs.studentId);
                        const isSubmitted = activeBatch.status === 'SUBMITTED';
                        const outcome = isSubmitted ? getStudentOutcome(activeBatch.id, bs.studentId) : null;
                        return (
                          <div
                            key={bs.id}
                            className={`rounded-xl border border-[#DDE3DA] p-3 flex items-center justify-between gap-2 ${
                              isSubmitted
                                ? outcome === 'SELECTED'
                                  ? 'bg-emerald-50/70'
                                  : outcome === 'HOLD'
                                  ? 'bg-[#FBF6E6]'
                                  : 'bg-rose-50/70'
                                : 'bg-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-bold text-[#395144]">{s?.rollNumber}</div>
                              <div className="text-xs font-semibold text-[#1F2B24] truncate">{s?.fullName}</div>
                              <div className="text-[11px] text-[#525E54]">
                                {s?.branch} · <span className="font-mono">{s?.cgpa.toFixed(2)}</span>
                              </div>
                            </div>
                            <div className="shrink-0">
                              {isSubmitted ? (
                                <span
                                  className={`inline-block px-2 py-1 text-[10px] font-bold font-mono rounded border ${
                                    outcome === 'SELECTED'
                                      ? 'text-emerald-800 bg-emerald-100 border-emerald-300'
                                      : outcome === 'HOLD'
                                      ? 'text-[#6A4F22] bg-[#F0EBCE] border-[#CBB682]'
                                      : 'text-rose-800 bg-rose-100 border-rose-300'
                                  }`}
                                >
                                  {outcome || 'REJECTED'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveStudent(bs.studentId)}
                                  className="min-h-10 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-lg active:bg-rose-50"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden md:block border border-[#DDE3DA] rounded overflow-x-auto">
                      <table className="w-full text-left text-xs min-w-[800px]">
                      <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold uppercase tracking-wider text-[11px]">
                        <tr>
                          <th className="py-2.5 px-3">Roll Number</th>
                          <th className="py-2.5 px-3">Name</th>
                          <th className="py-2.5 px-3">Branch</th>
                          <th className="py-2.5 px-3">CGPA</th>
                          <th className="py-2.5 px-3 text-right">
                            {activeBatch.status === 'SUBMITTED' ? 'HR Decision & Outcome' : 'Remove'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DDE3DA]">
                        {paginatedBatchStudents.map((bs) => {
                          const s = studentMap.get(bs.studentId);
                          const isSubmitted = activeBatch.status === 'SUBMITTED';
                          const outcome = isSubmitted ? getStudentOutcome(activeBatch.id, bs.studentId) : null;

                          let rowClass = 'hover:bg-[#F6F7F4]';
                          if (isSubmitted) {
                            if (outcome === 'SELECTED') {
                              rowClass = 'bg-emerald-50/55 hover:bg-emerald-50/85 ';
                            } else if (outcome === 'HOLD') {
                              rowClass = 'bg-[#FBF6E6] hover:bg-[#F0EBCE]/80 ';
                            } else {
                              rowClass = 'bg-rose-50/55 hover:bg-rose-50/85 ';
                            }
                          }

                          return (
                            <tr key={bs.id} className={rowClass}>
                              <td className="py-2.5 px-3 font-mono font-medium text-[#395144]">
                                {s?.rollNumber}
                              </td>
                              <td className="py-2.5 px-3 font-medium text-[#1F2B24]">
                                {s?.fullName}
                              </td>
                              <td className="py-2.5 px-3 text-[#525E54]">{s?.branch}</td>
                              <td className="py-2.5 px-3 font-mono font-semibold text-[#1F2B24]">
                                {s?.cgpa.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {isSubmitted ? (
                                  outcome === 'SELECTED' ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 rounded shadow-xs font-mono">
                                      <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                                      <span>SELECTED</span>
                                    </span>
                                  ) : outcome === 'HOLD' ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-[#6A4F22] bg-[#F0EBCE] border border-[#CBB682] rounded shadow-xs font-mono">
                                      <span className="w-2 h-2 rounded-full bg-[#8F6F37] shrink-0" />
                                      <span>HOLD</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-rose-800 bg-rose-100 border border-rose-300 rounded shadow-xs font-mono">
                                      <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0" />
                                      <span>REJECTED</span>
                                    </span>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveStudent(bs.studentId)}
                                    className="text-xs text-rose-600 hover:text-rose-900 hover:underline"
                                  >
                                    Remove
                                  </button>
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

                {/* Batch Table Pagination Controls */}
                {totalBatchPages > 1 && (
                  <>
                    {/* Simplified touch-friendly mobile pagination */}
                    <div className="flex sm:hidden items-center justify-between gap-2 pt-2 text-xs">
                      <button
                        type="button"
                        disabled={safeBatchPage <= 1}
                        onClick={() => handleBatchPageChange(safeBatchPage - 1)}
                        className="min-h-10 px-3.5 inline-flex items-center gap-1 rounded-lg border border-[#CBD4C7] bg-white font-semibold text-[#3E4A40] active:bg-[#F6F7F4] disabled:opacity-40"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>Prev</span>
                      </button>
                      <span className="font-mono tabular-nums text-[#525E54]">
                        <strong className="text-[#1F2B24]">{safeBatchPage}</strong> / {totalBatchPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeBatchPage >= totalBatchPages}
                        onClick={() => handleBatchPageChange(safeBatchPage + 1)}
                        className="min-h-10 px-3.5 inline-flex items-center gap-1 rounded-lg border border-[#CBD4C7] bg-white font-semibold text-[#3E4A40] active:bg-[#F6F7F4] disabled:opacity-40"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Full desktop pagination */}
                    <div className="hidden sm:flex items-center justify-between gap-3 pt-2 text-xs text-[#3E4A40]">
                      <div className="font-mono tabular-nums text-[#525E54]">
                        Page <strong className="text-[#1F2B24]">{safeBatchPage}</strong> of{' '}
                        <strong className="text-[#1F2B24]">{totalBatchPages}</strong>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-center">
                        <button
                          type="button"
                          disabled={safeBatchPage <= 1}
                          onClick={() => handleBatchPageChange(1)}
                          className="p-1 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                          title="First Page"
                        >
                          <ChevronsLeft className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={safeBatchPage <= 1}
                          onClick={() => handleBatchPageChange(safeBatchPage - 1)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>Prev</span>
                        </button>

                        {(() => {
                          const pages: (number | string)[] = [];
                          if (totalBatchPages <= 7) {
                            for (let i = 1; i <= totalBatchPages; i++) pages.push(i);
                          } else {
                            pages.push(1);
                            if (safeBatchPage > 3) pages.push('...');
                            const start = Math.max(2, safeBatchPage - 1);
                            const end = Math.min(totalBatchPages - 1, safeBatchPage + 1);
                            for (let i = start; i <= end; i++) {
                              pages.push(i);
                            }
                            if (safeBatchPage < totalBatchPages - 2) pages.push('...');
                            pages.push(totalBatchPages);
                          }

                          return pages.map((p, idx) => {
                            if (typeof p === 'string') {
                              return (
                                <span key={`dots-${idx}`} className="px-1 text-[#6B776D] font-mono">
                                  ...
                                </span>
                              );
                            }
                            const isActive = p === safeBatchPage;
                            return (
                              <button
                                key={p}
                                type="button"
                                onClick={() => handleBatchPageChange(p)}
                                className={`min-w-6 h-6 px-1.5 font-mono text-xs rounded border transition-colors ${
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

                        <button
                          type="button"
                          disabled={safeBatchPage >= totalBatchPages}
                          onClick={() => handleBatchPageChange(safeBatchPage + 1)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                        >
                          <span>Next</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={safeBatchPage >= totalBatchPages}
                          onClick={() => handleBatchPageChange(totalBatchPages)}
                          className="p-1 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 disabled:hover:bg-white text-[#3E4A40] transition-colors"
                          title="Last Page"
                        >
                          <ChevronsRight className="w-3.5 h-3.5" />
                        </button>

                        <form onSubmit={handleBatchJumpSubmit} className="flex items-center gap-1 pl-2 ml-1 border-l border-[#DDE3DA]">
                          <span className="text-[10px] text-[#525E54]">Go:</span>
                          <input
                            type="number"
                            min={1}
                            max={totalBatchPages}
                            value={batchJumpPageInput}
                            onChange={(e) => setBatchJumpPageInput(e.target.value)}
                            placeholder={`${safeBatchPage}`}
                            className="w-10 px-1 py-0.5 text-xs font-mono text-center border border-[#CBD4C7] rounded bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
                          />
                        </form>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-[#6B776D] border border-dashed border-[#CBD4C7] rounded">
              Select or create a batch to view and assign candidates.
            </div>
          )}
        </div>
      </div>

      {/* CREATE BATCH MODAL (Per Section 44) */}
      <Modal
        isOpen={isCreateBatchOpen}
        onClose={() => setIsCreateBatchOpen(false)}
        title="Create New Batch"
        subtitle={`Round: ${selectedRound?.roundName}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateBatch} className="space-y-4 text-xs">
          {batchError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded">
              {batchError}
            </div>
          )}

          <div>
            <label className="block text-[#3E4A40] font-medium mb-1">Batch Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Batch 3 - Technical Panel"
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              className="w-full min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
            />
          </div>

          <div>
            <label className="block text-[#3E4A40] font-medium mb-1.5">Capacity Configuration</label>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`min-h-11 px-3 py-2 flex items-center gap-2 cursor-pointer rounded-lg border text-xs font-medium transition-colors ${
                  capacityType === 'LIMITED'
                    ? 'border-[#395144] bg-[#F6F7F4] text-[#395144]'
                    : 'border-[#CBD4C7] bg-white text-[#525E54]'
                }`}
              >
                <input
                  type="radio"
                  name="capacityType"
                  checked={capacityType === 'LIMITED'}
                  onChange={() => setCapacityType('LIMITED')}
                  className="accent-[#395144]"
                />
                <span>Fixed Capacity</span>
              </label>
              <label
                className={`min-h-11 px-3 py-2 flex items-center gap-2 cursor-pointer rounded-lg border text-xs font-medium transition-colors ${
                  capacityType === 'UNLIMITED'
                    ? 'border-[#395144] bg-[#F6F7F4] text-[#395144]'
                    : 'border-[#CBD4C7] bg-white text-[#525E54]'
                }`}
              >
                <input
                  type="radio"
                  name="capacityType"
                  checked={capacityType === 'UNLIMITED'}
                  onChange={() => setCapacityType('UNLIMITED')}
                  className="accent-[#395144]"
                />
                <span>Unlimited</span>
              </label>
            </div>
          </div>

          {capacityType === 'LIMITED' && (
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Maximum Student Limit</label>
              <input
                type="number"
                min="1"
                required
                value={capacity}
                onChange={(e) => setCapacity(parseInt(e.target.value) || 0)}
                className="w-full min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
              <p className="text-[11px] text-[#525E54] mt-1">
                Backend strictly prevents adding students beyond this threshold.
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 sm:flex items-center justify-end gap-2 pt-4 border-t border-[#DDE3DA]">
            <button
              type="button"
              onClick={() => setIsCreateBatchOpen(false)}
              className="min-h-11 sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg sm:rounded hover:bg-[#F6F7F4]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-11 sm:min-h-0 px-4 py-2 sm:py-1.5 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg sm:rounded"
            >
              Create Batch
            </button>
          </div>
        </form>
      </Modal>

      {/* ASSIGN STUDENTS MODAL (Per Section 27.1: Select All & Individual Deselect) */}
      <Modal
        isOpen={isAssignOpen}
        onClose={() => setIsAssignOpen(false)}
        title={`Add Students to ${activeBatch?.batchName}`}
        subtitle={`Available Round Candidates · ${activeBatch?.capacityType === 'LIMITED' ? `Max capacity: ${activeBatch?.capacity}` : 'Unlimited'}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          {assignError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{assignError}</span>
            </div>
          )}

          {assignSuccess && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{assignSuccess}</span>
            </div>
          )}

          {/* Search and Select All Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 border-b border-[#DDE3DA] pb-3">
            <div className="relative w-full sm:w-64">
              <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-[#6B776D]">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                placeholder="Search candidates..."
                value={assignSearch}
                onChange={(e) => setAssignSearch(e.target.value)}
                className="w-full min-h-10 sm:min-h-0 pl-8 pr-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleSelectAll}
                className="min-h-10 sm:min-h-0 px-2 sm:px-0 -ml-2 sm:ml-0 rounded-lg flex items-center gap-1.5 text-xs font-semibold text-[#1F2B24] hover:text-[#525E54] active:bg-[#F6F7F4]"
              >
                {selectedStudentIds.size > 0 && selectedStudentIds.size === unassignedInView.length ? (
                  <CheckSquare className="w-4 h-4 text-[#1F2B24]" />
                ) : (
                  <Square className="w-4 h-4 text-[#6B776D]" />
                )}
                <span>Select All ({unassignedInView.length})</span>
              </button>

              <span className="hidden sm:inline text-[#6B776D]">|</span>

              <span className="font-mono tabular-nums font-semibold text-[#395144] bg-[#EEF1EC] px-2 py-1 rounded">
                {selectedStudentIds.size} Selected
              </span>
            </div>
          </div>

          {/* Candidates List with Single-Round Conflict Protection */}
          <div className="max-h-[48vh] sm:max-h-72 overflow-y-auto border border-[#DDE3DA] rounded-lg divide-y divide-[#DDE3DA]">
            {eligibleCandidatesForModal.length === 0 ? (
              <div className="p-8 text-center text-[#6B776D]">
                No eligible candidates found for this round.
              </div>
            ) : (
              paginatedModalCandidates.map(({ candidate, student, isAssigned }) => {
                const isSelected = selectedStudentIds.has(student!.id);
                return (
                  <div
                    key={candidate.id}
                    onClick={() => {
                      if (!isAssigned) {
                        handleToggleStudent(student!.id);
                      }
                    }}
                    className={`min-h-[56px] p-3 flex items-center justify-between gap-2.5 transition-colors ${
                      isAssigned
                        ? 'bg-[#F6F7F4] opacity-60 cursor-not-allowed'
                        : isSelected
                        ? 'bg-[#EDF2EB] cursor-pointer'
                        : 'hover:bg-[#F6F7F4] cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="shrink-0">
                        {isAssigned ? (
                          <div className="w-5 h-5 sm:w-4 sm:h-4 rounded border border-[#CBD4C7] bg-[#E2E7DF]" />
                        ) : isSelected ? (
                          <CheckSquare className="w-5 h-5 sm:w-4 sm:h-4 text-[#1F2B24]" />
                        ) : (
                          <Square className="w-5 h-5 sm:w-4 sm:h-4 text-[#C5CFC1]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-[#395144] flex flex-wrap items-center gap-1.5">
                          <span className="truncate">{student!.fullName}</span>
                          {candidate.entryStatus === 'HOLD' && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold text-[#6A4F22] bg-[#FBF6E6] border border-[#DFD0A8] rounded">
                              HOLD
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#525E54] font-mono truncate">
                          {student!.rollNumber} · {student!.branch} · {student!.cgpa.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {isAssigned ? (
                        <span className="text-[10px] sm:text-[11px] font-mono text-[#525E54] bg-[#E2E7DF] px-1.5 sm:px-2 py-0.5 rounded">
                          <span className="sm:hidden">Assigned</span>
                          <span className="hidden sm:inline">Already Assigned in Round</span>
                        </span>
                      ) : (
                        <span className="text-[10px] sm:text-[11px] font-medium text-emerald-700 bg-emerald-50 px-1.5 sm:px-2 py-0.5 rounded border border-emerald-200">
                          Eligible
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Modal Candidate Pagination Controls */}
          {totalModalPages > 1 && (
            <div className="flex items-center justify-between pt-1 text-xs text-[#525E54] font-mono tabular-nums">
              <div className="text-[11px]">
                <span className="hidden sm:inline">Showing </span>
                {modalStartIndex + 1}–{modalEndIndex} of {totalModalCandidates}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeModalPage <= 1}
                  onClick={() => setModalCurrentPage((p) => Math.max(1, p - 1))}
                  className="min-h-10 sm:min-h-0 px-3 sm:px-2 py-1 border border-[#CBD4C7] rounded-lg sm:rounded bg-white hover:bg-[#F6F7F4] disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="px-1.5 text-[#1F2B24] font-bold">
                  {safeModalPage} / {totalModalPages}
                </span>
                <button
                  type="button"
                  disabled={safeModalPage >= totalModalPages}
                  onClick={() => setModalCurrentPage((p) => Math.min(totalModalPages, p + 1))}
                  className="min-h-10 sm:min-h-0 px-3 sm:px-2 py-1 border border-[#CBD4C7] rounded-lg sm:rounded bg-white hover:bg-[#F6F7F4] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}

          {/* Action Footer */}
          <div className="grid grid-cols-2 sm:flex items-center justify-between gap-2 pt-3 border-t border-[#DDE3DA]">
            <button
              type="button"
              onClick={() => setIsAssignOpen(false)}
              className="min-h-11 sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg sm:rounded hover:bg-[#F6F7F4]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedStudentIds.size === 0}
              onClick={handleConfirmAssignment}
              className="min-h-11 sm:min-h-0 px-4 py-2 sm:py-1.5 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] disabled:bg-[#C6CFC3] rounded-lg sm:rounded transition-colors"
            >
              Add {selectedStudentIds.size} Students
            </button>
          </div>
        </div>
      </Modal>

      {/* BATCH DELETION CONFIRMATION (Per Section 27.2) */}
      <ConfirmDialog
        isOpen={!!deleteBatchCandidate}
        onClose={() => setDeleteBatchCandidate(null)}
        onConfirm={handleDeleteBatch}
        title="Delete Batch"
        message={`Are you sure you want to delete "${deleteBatchCandidate?.batchName}"? Any student assignments in this batch will be released back to the round candidate pool.`}
        confirmLabel="Delete Batch"
        isDestructive={true}
      />
    </div>
  );
};
