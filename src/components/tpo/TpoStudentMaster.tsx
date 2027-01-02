import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { Student, BRANCH_DEPARTMENT_MAP, STANDARD_BRANCHES } from '../../types';
import { ironStorage } from '../../services/storage';
import { api } from '../../services/api';
import { parseCsvRows, escapeCsvField } from '../../utils/csv';
import { getIstCalendarDate } from '../../utils/date';
import { normalizeGender } from '../../utils/serverHelpers';
import { Modal } from '../common/Modal';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { TickIcon, useActionTick } from '../common/MotionPrimitives';
import {
  Plus,
  Upload,
  Download,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  SlidersHorizontal,
  X,
} from 'lucide-react';

interface TpoStudentMasterProps {
  onRefresh: () => void;
}

const DEFAULT_SAMPLE_DATA = `S.NO,ROLLNO,STUDENT NAME,BRANCH,EMAILID,PHONENO,GENDER,BACKLOGS,B.TECH CGPA
1,23XX1A0101,AARAV SHARMA,AERO,aarav.sharma@example.edu,9000000001,MALE,2,6.6
2,23XX1A0102,PRIYA NAIR,AERO,priya.nair@example.edu,9000000002,FEMALE,0,7.97
3,23XX1A0103,ROHAN VERMA,AERO,rohan.verma@example.edu,9000000003,MALE,0,6.81
4,23XX1A0104,ANANYA REDDY,AERO,ananya.reddy@example.edu,9000000004,FEMALE,1,7.45
5,23XX1A0105,KABIR MENON,AERO,kabir.menon@example.edu,9000000005,MALE,0,8.2`;

// Strip spaces, punctuation, and line breaks so headers like "S.N\nO", "BACKLOG\nS", "B.TECH CGPA" normalize reliably
function normalizeHeaderKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

interface ColumnMap {
  roll?: number;
  name?: number;
  branch?: number;
  email?: number;
  phone?: number;
  gender?: number;
  backlogs?: number;
  cgpa?: number;
  college?: number;
  department?: number;
  academicYear?: number;
  hasHeader: boolean;
}

function detectColumns(firstRow: string[]): ColumnMap {
  const keys = firstRow.map(normalizeHeaderKey);
  const map: ColumnMap = { hasHeader: false };

  keys.forEach((k, idx) => {
    if (!k) return;
    if (map.roll === undefined && (k === 'rollno' || k === 'rollnumber' || k === 'roll' || k === 'htno' || k === 'hallticket' || k === 'hallticketno' || k === 'regno' || k === 'regnumber')) {
      map.roll = idx;
      map.hasHeader = true;
    } else if (map.name === undefined && (k === 'studentname' || k === 'fullname' || k === 'name' || k === 'candidate' || k === 'candidatename')) {
      map.name = idx;
      map.hasHeader = true;
    } else if (map.branch === undefined && (k === 'branch' || k === 'stream' || k === 'course' || k === 'discipline')) {
      map.branch = idx;
      map.hasHeader = true;
    } else if (map.email === undefined && (k === 'emailid' || k === 'email' || k === 'emailaddress' || k === 'mail' || k === 'mailid')) {
      map.email = idx;
      map.hasHeader = true;
    } else if (map.phone === undefined && (k === 'phoneno' || k === 'phonenumber' || k === 'phone' || k === 'mobile' || k === 'mobileno' || k === 'mobilenumber' || k === 'contact' || k === 'contactno')) {
      map.phone = idx;
      map.hasHeader = true;
    } else if (map.gender === undefined && (k === 'gender' || k === 'sex')) {
      map.gender = idx;
      map.hasHeader = true;
    } else if (map.backlogs === undefined && (k.includes('backlog') || k === 'arrears' || k === 'activebacklogs')) {
      map.backlogs = idx;
      map.hasHeader = true;
    } else if (map.cgpa === undefined && (k.includes('cgpa') || k === 'gpa' || k === 'btechpercentage')) {
      map.cgpa = idx;
      map.hasHeader = true;
    } else if (map.college === undefined && (k === 'college' || k === 'collegename' || k === 'institution')) {
      map.college = idx;
      map.hasHeader = true;
    } else if (map.department === undefined && (k === 'department' || k === 'dept')) {
      map.department = idx;
      map.hasHeader = true;
    } else if (map.academicYear === undefined && (k === 'academicyear' || k === 'batchyear' || k === 'batch' || k === 'year')) {
      map.academicYear = idx;
      map.hasHeader = true;
    }
  });

  if (map.hasHeader && (map.roll !== undefined || map.name !== undefined)) {
    return map;
  }

  // Fallback for headerless rows:
  // 9 columns -> S.NO, ROLLNO, STUDENT NAME, BRANCH, EMAILID, PHONENO, GENDER, BACKLOGS, B.TECH CGPA
  if (firstRow.length === 9) {
    return {
      hasHeader: false,
      roll: 1,
      name: 2,
      branch: 3,
      email: 4,
      phone: 5,
      gender: 6,
      backlogs: 7,
      cgpa: 8,
    };
  }
  // 8 columns -> ROLLNO, STUDENT NAME, BRANCH, EMAILID, PHONENO, GENDER, BACKLOGS, B.TECH CGPA
  if (firstRow.length === 8) {
    return {
      hasHeader: false,
      roll: 0,
      name: 1,
      branch: 2,
      email: 3,
      phone: 4,
      gender: 5,
      backlogs: 6,
      cgpa: 7,
    };
  }
  // Legacy 10 columns -> Roll, Name, Email, Phone, College, Branch, Department, AcademicYear, CGPA, Backlogs
  return {
    hasHeader: false,
    roll: 0,
    name: 1,
    email: 2,
    phone: 3,
    college: 4,
    branch: 5,
    department: 6,
    academicYear: 7,
    cgpa: 8,
    backlogs: 9,
  };
}

function parseBacklogValue(raw: string): number {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (!clean || clean === '-' || clean === 'nil' || clean === 'none' || clean === 'na' || clean === 'n/a' || clean === 'no') {
    return 0;
  }
  return parseInt(clean, 10);
}

function parsePhoneValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(Math.trunc(raw));
  }
  return String(raw).trim().replace(/\.0+$/, '');
}

export const TpoStudentMaster: React.FC<TpoStudentMasterProps> = ({ onRefresh }) => {
  const [students, setStudents] = useState<Student[]>(() => ironStorage.getStudents());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsubscribe = ironStorage.subscribe(() => {
      setStudents(ironStorage.getStudents());
    });
    return unsubscribe;
  }, []);

  const [searchTerm, setSearchTerm] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'MALE' | 'FEMALE' | 'OTHER'>('ALL');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState('');

  // Modals
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<Student | null>(null);

  // Multi-select & Bulk Actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [isBulkWorking, setIsBulkWorking] = useState(false);
  const [bulkApplyBranch, setBulkApplyBranch] = useState(false);
  const [bulkBranch, setBulkBranch] = useState('CSE');
  const [bulkApplyYear, setBulkApplyYear] = useState(false);
  const [bulkYear, setBulkYear] = useState('2023-2027');
  const [bulkApplyBacklogs, setBulkApplyBacklogs] = useState(false);
  const [bulkBacklogs, setBulkBacklogs] = useState(0);
  const [bulkApplyCgpa, setBulkApplyCgpa] = useState(false);
  const [bulkCgpa, setBulkCgpa] = useState('');
  const [bulkEditError, setBulkEditError] = useState<string | null>(null);
  const headerCheckboxRef = useRef<HTMLInputElement | null>(null);
  const { isTicked, triggerTick } = useActionTick();

  // Form State
  const [formData, setFormData] = useState<Partial<Student>>({
    rollNumber: '',
    fullName: '',
    email: '',
    phone: '',
    gender: 'MALE',
    college: 'Institute of Engineering & Technology',
    branch: 'CSE',
    department: 'Computer Science & Engineering',
    academicYear: '2023-2027',
    cgpa: 8.0,
    backlogCount: 0,
    isActive: true,
  });
  const [formError, setFormError] = useState<string | null>(null);

  // Import State
  const [importText, setImportText] = useState('');
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isCommittingImport, setIsCommittingImport] = useState(false);
  const [importReport, setImportReport] = useState<{
    total: number;
    valid: Student[];
    invalid: { row: number; reason: string }[];
    duplicates: string[];
  } | null>(null);

  // Memoized branch counts
  const branchCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: students.length };
    for (const s of students) {
      counts[s.branch] = (counts[s.branch] || 0) + 1;
    }
    return counts;
  }, [students]);

  const genderCounts = useMemo(() => {
    const counts = { ALL: students.length, MALE: 0, FEMALE: 0, OTHER: 0 };
    for (const s of students) {
      const g = normalizeGender(s.gender);
      counts[g] = (counts[g] || 0) + 1;
    }
    return counts;
  }, [students]);

  const filteredStudents = useMemo(() => {
    const cleanSearch = searchTerm.trim().toLowerCase();
    return students.filter((s) => {
      const matchesSearch =
        !cleanSearch ||
        s.fullName.toLowerCase().includes(cleanSearch) ||
        s.rollNumber.toLowerCase().includes(cleanSearch) ||
        (s.email || '').toLowerCase().includes(cleanSearch) ||
        (s.phone || '').toLowerCase().includes(cleanSearch);
      const matchesBranch = branchFilter === 'ALL' || s.branch === branchFilter;
      const matchesGender = genderFilter === 'ALL' || normalizeGender(s.gender) === genderFilter;
      return matchesSearch && matchesBranch && matchesGender;
    });
  }, [students, searchTerm, branchFilter, genderFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, branchFilter, genderFilter, pageSize]);

  const totalStudents = filteredStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalStudents / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalStudents);

  const paginatedStudents = useMemo(() => {
    return filteredStudents.slice(startIndex, endIndex);
  }, [filteredStudents, startIndex, endIndex]);

  // Prune any selected IDs that are no longer in the student list
  useEffect(() => {
    const validIds = new Set(students.map((s) => s.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [students]);

  const selectedStudents = useMemo(
    () => students.filter((s) => selectedIds.has(s.id)),
    [students, selectedIds]
  );

  const selectedOnPageCount = useMemo(
    () => paginatedStudents.reduce((acc, s) => acc + (selectedIds.has(s.id) ? 1 : 0), 0),
    [paginatedStudents, selectedIds]
  );
  const allPageSelected = paginatedStudents.length > 0 && selectedOnPageCount === paginatedStudents.length;
  const somePageSelected = selectedOnPageCount > 0 && !allPageSelected;

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleSelectStudent = (id: string, shiftKey = false) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedId) {
        const startIdx = paginatedStudents.findIndex((s) => s.id === lastClickedId);
        const endIdx = paginatedStudents.findIndex((s) => s.id === id);
        if (startIdx !== -1 && endIdx !== -1) {
          const [low, high] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const shouldSelect = !prev.has(id);
          for (let i = low; i <= high; i++) {
            if (shouldSelect) next.add(paginatedStudents[i].id);
            else next.delete(paginatedStudents[i].id);
          }
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastClickedId(id);
  };

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const s of paginatedStudents) next.delete(s.id);
      } else {
        for (const s of paginatedStudents) next.add(s.id);
      }
      return next;
    });
  };

  const handleSelectAllMatching = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of filteredStudents) next.add(s.id);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setLastClickedId(null);
  };

  const handlePageChange = (newPage: number) => {
    setCurrentPage(Math.min(Math.max(1, newPage), totalPages));
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(jumpPageInput, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= totalPages) {
      setCurrentPage(parsed);
      setJumpPageInput('');
    }
  };

  const handleOpenAdd = () => {
    setEditingStudent(null);
    setFormData({
      rollNumber: '',
      fullName: '',
      email: '',
      phone: '',
      gender: 'MALE',
      college: 'Institute of Engineering & Technology',
      branch: 'CSE',
      department: 'Computer Science & Engineering',
      academicYear: '2023-2027',
      cgpa: 8.0,
      backlogCount: 0,
      isActive: true,
    });
    setFormError(null);
    setIsAddOpen(true);
  };

  const handleOpenEdit = (student: Student) => {
    setEditingStudent(student);
    setFormData({
      ...student,
      gender: normalizeGender(student.gender),
    });
    setFormError(null);
    setIsEditOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formData.rollNumber || !formData.fullName) {
      setFormError('Roll number and full name are required.');
      return;
    }

    const payload = {
      ...formData,
      rollNumber: formData.rollNumber.trim().toUpperCase(),
      branch: (formData.branch || 'CSE').trim().toUpperCase(),
      gender: normalizeGender(formData.gender),
      activeBacklogs: Number(formData.backlogCount ?? 0),
      backlogCount: Number(formData.backlogCount ?? 0),
    };

    try {
      if (editingStudent) {
        await ironStorage.saveStudentAsync(payload as any, editingStudent.id);
        setIsEditOpen(false);
        setNotice({ type: 'success', message: `Updated ${payload.rollNumber}.` });
      } else {
        await ironStorage.saveStudentAsync(payload as any);
        setIsAddOpen(false);
        setNotice({ type: 'success', message: `Added ${payload.rollNumber} to Student Master DB.` });
      }
      onRefresh();
    } catch (err: any) {
      setFormError(err.message || 'Error saving student record on server.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteCandidate) return;
    try {
      await ironStorage.deleteStudentAsync(deleteCandidate.id);
      setNotice({ type: 'success', message: `Removed ${deleteCandidate.rollNumber}.` });
      setDeleteCandidate(null);
      onRefresh();
    } catch (err: any) {
      setNotice({ type: 'error', message: err.message || 'Error deleting student record on server.' });
      setDeleteCandidate(null);
    }
  };

  const downloadStudentsCsv = (list: Student[], filename: string) => {
    const headers = ['S.NO,ROLLNO,STUDENT NAME,BRANCH,EMAILID,PHONENO,GENDER,BACKLOGS,B.TECH CGPA'];
    const rows = list.map((s, idx) =>
      [
        idx + 1,
        escapeCsvField(s.rollNumber),
        escapeCsvField(s.fullName),
        escapeCsvField(s.branch),
        escapeCsvField(s.email),
        escapeCsvField(s.phone),
        escapeCsvField(normalizeGender(s.gender)),
        s.backlogCount ?? 0,
        s.cgpa,
      ].join(',')
    );
    const content = [headers, ...rows].join('\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export CSV matching the real spreadsheet format
  const handleExportCSV = () => {
    downloadStudentsCsv(students, `IRON_Student_Master_DB_${getIstCalendarDate()}.csv`);
    triggerTick('export');
  };

  const handleExportSelectedCSV = () => {
    if (selectedStudents.length === 0) return;
    downloadStudentsCsv(selectedStudents, `IRON_Students_Selected_${getIstCalendarDate()}.csv`);
    triggerTick('exportSelected');
    setNotice({
      type: 'success',
      message: `Exported ${selectedStudents.length} selected student record${selectedStudents.length === 1 ? '' : 's'} to CSV.`,
    });
  };

  const handleCopyRollNumbers = async () => {
    if (selectedStudents.length === 0) return;
    const text = selectedStudents.map((s) => s.rollNumber).join(', ');
    try {
      await navigator.clipboard.writeText(text);
      triggerTick('copyRolls');
      setNotice({
        type: 'success',
        message: `Copied ${selectedStudents.length} roll number${selectedStudents.length === 1 ? '' : 's'} to clipboard.`,
      });
    } catch {
      setNotice({ type: 'error', message: 'Could not access clipboard. Please export CSV instead.' });
    }
  };

  const handleOpenBulkEdit = () => {
    setBulkApplyBranch(false);
    setBulkBranch('CSE');
    setBulkApplyYear(false);
    setBulkYear('2023-2027');
    setBulkApplyBacklogs(false);
    setBulkBacklogs(0);
    setBulkApplyCgpa(false);
    setBulkCgpa('');
    setBulkEditError(null);
    setIsBulkEditOpen(true);
  };

  const handleBulkEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0) return;
    setBulkEditError(null);

    const updates: { branch?: string; academicYear?: string; backlogCount?: number; cgpa?: number } = {};
    if (bulkApplyBranch) updates.branch = bulkBranch.trim().toUpperCase();
    if (bulkApplyYear) {
      if (!bulkYear.trim()) {
        setBulkEditError('Enter a batch/academic year to apply.');
        return;
      }
      updates.academicYear = bulkYear.trim();
    }
    if (bulkApplyBacklogs) {
      const bl = Number(bulkBacklogs);
      if (!Number.isInteger(bl) || bl < 0 || bl > 50) {
        setBulkEditError('Backlogs must be a whole number between 0 and 50.');
        return;
      }
      updates.backlogCount = bl;
    }
    if (bulkApplyCgpa) {
      const cgpa = Number(bulkCgpa);
      if (bulkCgpa.trim() === '' || !Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10) {
        setBulkEditError('CGPA must be a number between 0 and 10.');
        return;
      }
      updates.cgpa = cgpa;
    }

    if (Object.keys(updates).length === 0) {
      setBulkEditError('Select at least one field to update.');
      return;
    }

    setIsBulkWorking(true);
    try {
      const count = await ironStorage.bulkUpdateStudentsAsync(Array.from(selectedIds), updates);
      setIsBulkEditOpen(false);
      setNotice({
        type: 'success',
        message: `Updated ${count} selected student record${count === 1 ? '' : 's'}.`,
      });
      onRefresh();
    } catch (err: any) {
      setBulkEditError(err?.message || 'Bulk update failed.');
    } finally {
      setIsBulkWorking(false);
    }
  };

  const handleBulkDeleteConfirm = async () => {
    if (selectedIds.size === 0 || isBulkWorking) return;
    const ids = Array.from(selectedIds);
    setIsBulkWorking(true);
    setIsBulkDeleteOpen(false);
    try {
      const count = await ironStorage.bulkDeleteStudentsAsync(ids);
      clearSelection();
      setNotice({
        type: 'success',
        message: `Deleted ${count} student record${count === 1 ? '' : 's'} from the Student Master Database.`,
      });
      onRefresh();
    } catch (err: any) {
      setNotice({
        type: 'error',
        message: err?.message || 'Error deleting selected student records.',
      });
    } finally {
      setIsBulkWorking(false);
    }
  };

  const validateParsedRows = (parsedRows: string[][]) => {
    setImportError(null);
    const nonEmptyRows = parsedRows.filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim().length > 0));
    if (nonEmptyRows.length === 0) {
      setImportError('No student rows detected. Check your file or pasted data.');
      return;
    }

    const colMap = detectColumns(nonEmptyRows[0]);
    const dataStart = colMap.hasHeader ? 1 : 0;

    const existingRolls = new Set<string>();
    const valid: Student[] = [];
    const invalid: { row: number; reason: string }[] = [];
    const duplicates: string[] = [];

    for (let i = dataStart; i < nonEmptyRows.length; i++) {
      const cols = nonEmptyRows[i].map((c) => String(c ?? '').trim());
      if (cols.every((c) => !c)) continue;

      const roll = colMap.roll !== undefined ? cols[colMap.roll] || '' : '';
      const name = colMap.name !== undefined ? cols[colMap.name] || '' : '';
      const branchRaw = colMap.branch !== undefined ? cols[colMap.branch] || '' : 'CSE';
      const email = colMap.email !== undefined ? cols[colMap.email] || '' : '';
      const phone = colMap.phone !== undefined ? parsePhoneValue(cols[colMap.phone]) : '';
      const genderRaw = colMap.gender !== undefined ? cols[colMap.gender] || '' : '';
      const backlogsRaw = colMap.backlogs !== undefined ? cols[colMap.backlogs] || '0' : '0';
      const cgpaRaw = colMap.cgpa !== undefined ? cols[colMap.cgpa] || '' : '';
      const college = colMap.college !== undefined ? cols[colMap.college] || '' : '';
      const deptRaw = colMap.department !== undefined ? cols[colMap.department] || '' : '';
      const year = colMap.academicYear !== undefined ? cols[colMap.academicYear] || '' : '2023-2027';

      if (!roll || !name) {
        invalid.push({ row: i + 1, reason: 'Missing Roll Number or Student Name' });
        continue;
      }

      const cleanRoll = roll.toUpperCase();
      if (existingRolls.has(cleanRoll)) {
        duplicates.push(cleanRoll);
        continue;
      }

      const cgpa = parseFloat(cgpaRaw);
      if (isNaN(cgpa) || cgpa < 0 || cgpa > 10) {
        invalid.push({ row: i + 1, reason: `Invalid CGPA value "${cgpaRaw}" (expected 0–10)` });
        continue;
      }

      const backlogs = parseBacklogValue(backlogsRaw);
      if (isNaN(backlogs) || backlogs < 0) {
        invalid.push({ row: i + 1, reason: `Invalid Backlogs value "${backlogsRaw}"` });
        continue;
      }

      const cleanBranch = (branchRaw || 'CSE').toUpperCase();
      const gender = normalizeGender(genderRaw);
      existingRolls.add(cleanRoll);

      valid.push({
        id: `std_imp_${Date.now()}_${i}`,
        rollNumber: cleanRoll,
        fullName: name,
        email: email || `${cleanRoll.toLowerCase()}@college.edu`,
        phone,
        gender,
        college: college || 'Institute of Engineering & Technology',
        branch: cleanBranch,
        department: deptRaw || BRANCH_DEPARTMENT_MAP[cleanBranch] || cleanBranch,
        academicYear: year || '2023-2027',
        cgpa,
        backlogCount: backlogs,
        activeBacklogs: backlogs,
        historyOfBacklogs: 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    setImportReport({
      total: nonEmptyRows.length - dataStart,
      valid,
      invalid,
      duplicates,
    });
  };

  const handleValidateImport = () => {
    if (!importText.trim()) {
      setImportError('Upload an Excel/CSV file or paste student rows first.');
      return;
    }
    validateParsedRows(parseCsvRows(importText));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportReport(null);
    setImportFileName(file.name);

    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
          setImportError('The uploaded workbook contains no sheets.');
          return;
        }
        const sheet = workbook.Sheets[firstSheet];
        const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, raw: true, defval: '' });
        const stringRows = rows.map((r) =>
          (Array.isArray(r) ? r : []).map((cell) => {
            if (cell === null || cell === undefined) return '';
            if (typeof cell === 'number' && Number.isFinite(cell)) return String(cell);
            return String(cell).trim();
          })
        );
        validateParsedRows(stringRows);
      } else {
        const text = await file.text();
        setImportText(text);
        validateParsedRows(parseCsvRows(text));
      }
    } catch (err: any) {
      setImportError(err?.message || 'Could not read the uploaded file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCommitImport = async () => {
    if (!importReport || importReport.valid.length === 0) return;
    setIsCommittingImport(true);
    setImportError(null);
    try {
      const res = await api.students.bulkImport(importReport.valid);
      await ironStorage.syncWithBackend();

      setIsImportOpen(false);
      setImportText('');
      setImportFileName(null);
      setImportReport(null);
      onRefresh();
      setNotice({
        type: 'success',
        message: `Import complete: ${res.inserted || 0} inserted, ${res.updated || 0} updated${res.errors ? `, ${res.errors} errors` : ''}.`,
      });
    } catch (error: any) {
      setImportError(error?.message || 'Student import failed. No records were imported.');
    } finally {
      setIsCommittingImport(false);
    }
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-0.5 rounded hover:bg-black/5"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DDE3DA] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#395144]">Student Master Database</h1>
          <p className="text-xs text-[#525E54] mt-1">
            Permanent college student records. Preserved independently of 1-year drive expiry.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex min-h-10 sm:min-h-0 items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-lg sm:rounded transition-colors"
          >
            {isTicked('export') ? (
              <TickIcon className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[#525E54]" />
            )}
            <span>{isTicked('export') ? 'Exported' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportText('');
              setImportFileName(null);
              setImportError(null);
              setImportReport(null);
              setIsImportOpen(true);
            }}
            className="inline-flex min-h-10 sm:min-h-0 items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-lg sm:rounded transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-[#525E54]" />
            <span>Import Sheet</span>
          </button>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="col-span-2 sm:col-span-1 inline-flex min-h-10 sm:min-h-0 items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg sm:rounded transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Student</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#F6F7F4] p-3 rounded-lg border border-[#DDE3DA]">
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
          <div className="relative w-full sm:w-64">
            <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-[#6B776D]">
              <Search className="w-3.5 h-3.5" />
            </span>
            <input
              type="search"
              placeholder="Search roll no, name, email, phone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-10 sm:min-h-0 pl-8 pr-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50] bg-white"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 text-xs">
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="min-h-10 sm:min-h-0 px-2.5 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50] bg-white"
            >
              <option value="ALL">All Branches ({branchCounts.ALL || 0})</option>
              {STANDARD_BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b} ({branchCounts[b] || 0})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by gender"
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'ALL' | 'MALE' | 'FEMALE' | 'OTHER')}
              className="min-h-10 sm:min-h-0 px-2.5 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50] bg-white"
            >
              <option value="ALL">All Genders ({genderCounts.ALL})</option>
              <option value="MALE">Male ({genderCounts.MALE})</option>
              <option value="FEMALE">Female ({genderCounts.FEMALE})</option>
              {genderCounts.OTHER > 0 && <option value="OTHER">Other ({genderCounts.OTHER})</option>}
            </select>
          </div>
        </div>

        {/* Results Counter and Page Size */}
        <div className="flex items-center justify-between lg:justify-end gap-3 text-xs text-[#525E54]">
          <div className="font-mono tabular-nums">
            Showing <strong className="text-[#1F2B24]">{totalStudents === 0 ? 0 : startIndex + 1}–{endIndex}</strong> of{' '}
            <strong className="text-[#1F2B24]">{totalStudents.toLocaleString()}</strong>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[#6B776D] text-[11px]">Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2 py-1 text-xs border border-[#CBD4C7] rounded bg-white font-mono focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>
      </div>

      {/* Contextual Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div
          role="region"
          aria-label="Bulk actions for selected students"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg border border-[#B8C7B4] bg-[#EEF3EC] text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 text-[#1F2B24]">
            <span className="font-mono font-bold text-[#395144]">
              {selectedIds.size} selected
            </span>
            {allPageSelected && filteredStudents.length > selectedIds.size && (
              <button
                type="button"
                onClick={handleSelectAllMatching}
                className="text-[11px] font-medium text-[#395144] underline hover:text-[#4E6C50]"
              >
                Select all {filteredStudents.length} matching
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="text-[11px] text-[#525E54] hover:text-[#1F2B24] underline"
            >
              Clear
            </button>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isBulkWorking}
              onClick={handleCopyRollNumbers}
              className="inline-flex min-h-9 sm:min-h-0 items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-md transition-colors disabled:opacity-50"
            >
              {isTicked('copyRolls') ? (
                <TickIcon className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isTicked('copyRolls') ? 'Copied' : 'Copy Rolls'}</span>
            </button>
            <button
              type="button"
              disabled={isBulkWorking}
              onClick={handleExportSelectedCSV}
              className="inline-flex min-h-9 sm:min-h-0 items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded-md transition-colors disabled:opacity-50"
            >
              {isTicked('exportSelected') ? (
                <TickIcon className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isTicked('exportSelected') ? 'Exported' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              disabled={isBulkWorking}
              onClick={handleOpenBulkEdit}
              className="inline-flex min-h-9 sm:min-h-0 items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#395144] bg-white border border-[#B8C7B4] hover:bg-[#F6F7F4] rounded-md transition-colors disabled:opacity-50"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Bulk Edit</span>
            </button>
            <button
              type="button"
              disabled={isBulkWorking}
              onClick={() => setIsBulkDeleteOpen(true)}
              className="inline-flex min-h-9 sm:min-h-0 items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>{isBulkWorking ? 'Working...' : 'Delete'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile Card List (md:hidden) */}
      <div className="space-y-2.5 md:hidden">
        {paginatedStudents.length > 0 && (
          <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#DDE3DA] bg-[#F6F7F4] text-xs text-[#3E4A40] select-none cursor-pointer">
            <span className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectPage}
                className="w-4 h-4 rounded border-[#A6B3A0] accent-[#395144]"
              />
              <span>Select all on page ({paginatedStudents.length})</span>
            </span>
            {selectedIds.size > 0 && (
              <span className="font-mono text-[11px] font-semibold text-[#395144]">
                {selectedIds.size} selected
              </span>
            )}
          </label>
        )}

        {paginatedStudents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#CBD4C7] bg-white p-10 text-center text-xs text-[#6B776D]">
            No students matched your search criteria.
          </div>
        ) : (
          paginatedStudents.map((s) => {
            const isSelected = selectedIds.has(s.id);
            return (
              <div
                key={s.id}
                className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                  isSelected
                    ? 'border-[#395144] bg-[#F4F7F2]'
                    : 'border-[#DDE3DA] bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectStudent(s.id)}
                      aria-label={`Select ${s.fullName} (${s.rollNumber})`}
                      className="mt-1 w-4 h-4 shrink-0 rounded border-[#A6B3A0] accent-[#395144]"
                    />
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-[#395144]">{s.rollNumber}</div>
                      <div className="text-sm font-semibold text-[#1F2B24] truncate">{s.fullName}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(s)}
                      className="p-2 text-[#525E54] hover:text-[#395144] rounded-lg border border-[#DDE3DA] bg-[#F6F7F4]"
                      aria-label={`Edit ${s.fullName}`}
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteCandidate(s)}
                      className="p-2 text-[#6B776D] hover:text-rose-700 rounded-lg border border-[#DDE3DA] bg-[#F6F7F4]"
                      aria-label={`Delete ${s.fullName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#EEF1EC] text-[11px]">
                  <div>
                    <span className="text-[#6B776D] block">Branch</span>
                    <span className="font-semibold text-[#1F2B24]">{s.branch}</span>
                  </div>
                  <div>
                    <span className="text-[#6B776D] block">Gender</span>
                    <span className="font-semibold text-[#1F2B24]">{normalizeGender(s.gender)}</span>
                  </div>
                  <div>
                    <span className="text-[#6B776D] block">CGPA / BL</span>
                    <span className="font-mono font-semibold text-[#395144]">
                      {s.cgpa.toFixed(2)}
                    </span>{' '}
                    <span className={`font-mono ${s.backlogCount > 0 ? 'text-rose-700 font-semibold' : 'text-[#525E54]'}`}>
                      ({s.backlogCount})
                    </span>
                  </div>
                </div>

                {(s.email || s.phone) && (
                  <div className="text-[11px] text-[#525E54] space-y-0.5 pt-1 border-t border-[#EEF1EC]">
                    {s.email && <div className="truncate">{s.email}</div>}
                    {s.phone && <div className="font-mono">{s.phone}</div>}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Student Master Table */}
      <div className="hidden md:block border border-[#DDE3DA] bg-white rounded-lg overflow-x-auto shadow-xs">
        <table className="w-full text-left text-xs min-w-[920px]">
          <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="w-10 py-2.5 pl-3 pr-1">
                <input
                  ref={headerCheckboxRef}
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={toggleSelectPage}
                  aria-label="Select all students on this page"
                  className="w-4 h-4 rounded border-[#A6B3A0] accent-[#395144] align-middle cursor-pointer"
                />
              </th>
              <th className="py-2.5 px-3">Roll No</th>
              <th className="py-2.5 px-3">Student Name</th>
              <th className="py-2.5 px-3">Branch</th>
              <th className="py-2.5 px-3">Email &amp; Phone</th>
              <th className="py-2.5 px-3">Gender</th>
              <th className="py-2.5 px-3">Backlogs</th>
              <th className="py-2.5 px-3">CGPA</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DDE3DA]">
            {paginatedStudents.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-12 text-center text-[#6B776D]">
                  No students matched your search criteria.
                </td>
              </tr>
            ) : (
              paginatedStudents.map((s) => {
                const isSelected = selectedIds.has(s.id);
                return (
                  <tr
                    key={s.id}
                    className={isSelected ? 'bg-[#EEF3EC] hover:bg-[#E5ECE2]' : 'hover:bg-[#F6F7F4]'}
                  >
                    <td className="w-10 py-2 pl-3 pr-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => toggleSelectStudent(s.id, (e.nativeEvent as MouseEvent).shiftKey)}
                        aria-label={`Select ${s.fullName} (${s.rollNumber})`}
                        className="w-4 h-4 rounded border-[#A6B3A0] accent-[#395144] align-middle cursor-pointer"
                      />
                    </td>
                    <td className="py-2 px-3 font-mono font-medium text-[#395144]">{s.rollNumber}</td>
                    <td className="py-2 px-3 font-medium text-[#1F2B24]">{s.fullName}</td>
                    <td className="py-2 px-3 text-[#3E4A40] font-medium">{s.branch}</td>
                    <td className="py-2 px-3 text-[#525E54]">
                      <div className="truncate max-w-[220px]">{s.email}</div>
                      {s.phone && <div className="font-mono text-[11px] text-[#6B776D]">{s.phone}</div>}
                    </td>
                    <td className="py-2 px-3 text-[#3E4A40] font-medium">{normalizeGender(s.gender)}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">
                      {s.backlogCount > 0 ? (
                        <span className="text-rose-700 font-semibold">{s.backlogCount}</span>
                      ) : (
                        <span className="text-[#525E54]">0</span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums font-semibold text-[#395144]">{s.cgpa.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right space-x-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(s)}
                        className="p-1.5 text-[#525E54] hover:text-[#395144] rounded hover:bg-[#EEF1EC]"
                        title="Edit Student"
                      >
                        <Edit2 className="w-3.5 h-3.5 inline" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteCandidate(s)}
                        className="p-1.5 text-[#6B776D] hover:text-rose-600 rounded hover:bg-[#EEF1EC]"
                        title="Delete Student"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1 text-xs text-[#3E4A40]">
          <div className="font-mono text-[#525E54]">
            Page <strong className="text-[#1F2B24]">{safePage}</strong> of{' '}
            <strong className="text-[#1F2B24]">{totalPages}</strong>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap justify-center">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => handlePageChange(1)}
              className="p-2 sm:p-1.5 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 text-[#3E4A40]"
              title="First Page"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => handlePageChange(safePage - 1)}
              className="inline-flex items-center gap-1 px-2.5 py-2 sm:py-1 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 text-[#3E4A40]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>

            <span className="px-2 font-mono text-xs text-[#395144] font-semibold sm:hidden">
              {safePage}/{totalPages}
            </span>

            <div className="hidden sm:flex items-center gap-1.5">
              {(() => {
                const pages: (number | string)[] = [];
                if (totalPages <= 7) {
                  for (let i = 1; i <= totalPages; i++) pages.push(i);
                } else {
                  pages.push(1);
                  if (safePage > 3) pages.push('...');
                  const start = Math.max(2, safePage - 1);
                  const end = Math.min(totalPages - 1, safePage + 1);
                  for (let i = start; i <= end; i++) pages.push(i);
                  if (safePage < totalPages - 2) pages.push('...');
                  pages.push(totalPages);
                }
                return pages.map((p, idx) =>
                  typeof p === 'string' ? (
                    <span key={`dots-${idx}`} className="px-1 text-[#6B776D] font-mono">...</span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handlePageChange(p)}
                      className={`min-w-7 h-7 px-2 font-mono text-xs rounded border transition-colors ${
                        p === safePage
                          ? 'bg-[#395144] text-white border-[#395144] font-bold'
                          : 'bg-white text-[#3E4A40] border-[#CBD4C7] hover:bg-[#F6F7F4]'
                      }`}
                    >
                      {p}
                    </button>
                  )
                );
              })()}
            </div>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => handlePageChange(safePage + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-2 sm:py-1 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 text-[#3E4A40]"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => handlePageChange(totalPages)}
              className="p-2 sm:p-1.5 rounded border border-[#CBD4C7] bg-white hover:bg-[#F6F7F4] disabled:opacity-40 text-[#3E4A40]"
              title="Last Page"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>

            <form onSubmit={handleJumpSubmit} className="hidden sm:flex items-center gap-1 pl-2 ml-1 border-l border-[#DDE3DA]">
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
      )}

      {/* ADD / EDIT STUDENT MODAL */}
      <Modal
        isOpen={isAddOpen || isEditOpen}
        onClose={() => {
          setIsAddOpen(false);
          setIsEditOpen(false);
        }}
        title={isEditOpen ? `Edit: ${editingStudent?.fullName}` : 'Add New Student'}
        subtitle="Registered in College Permanent Student Master DB"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveStudent} className="space-y-4 text-xs">
          {formError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Roll Number *</label>
              <input
                type="text"
                required
                placeholder="e.g. 23XX1A0101"
                value={formData.rollNumber || ''}
                onChange={(e) => setFormData({ ...formData, rollNumber: e.target.value.toUpperCase() })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-mono uppercase border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Student Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. AARAV SHARMA"
                value={formData.fullName || ''}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Email ID</label>
              <input
                type="email"
                value={formData.email || ''}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Phone Number</label>
              <input
                type="tel"
                value={formData.phone || ''}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Branch *</label>
              <select
                value={formData.branch || 'CSE'}
                onChange={(e) => {
                  const b = e.target.value;
                  setFormData({ ...formData, branch: b, department: BRANCH_DEPARTMENT_MAP[b] || b });
                }}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              >
                {STANDARD_BRANCHES.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Gender *</label>
              <select
                value={normalizeGender(formData.gender)}
                onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              >
                <option value="MALE">MALE</option>
                <option value="FEMALE">FEMALE</option>
                <option value="OTHER">OTHER</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">B.Tech CGPA *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="10"
                required
                value={formData.cgpa ?? 8.0}
                onChange={(e) => setFormData({ ...formData, cgpa: parseFloat(e.target.value) || 0 })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>
            <div>
              <label className="block text-[#3E4A40] font-medium mb-1">Backlogs *</label>
              <input
                type="number"
                min="0"
                required
                value={formData.backlogCount ?? 0}
                onChange={(e) => setFormData({ ...formData, backlogCount: parseInt(e.target.value, 10) || 0 })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[#3E4A40] font-medium mb-1">Batch Year</label>
              <input
                type="text"
                value={formData.academicYear || '2023-2027'}
                onChange={(e) => setFormData({ ...formData, academicYear: e.target.value })}
                className="w-full min-h-10 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-lg sm:rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-[#DDE3DA]">
            <button
              type="button"
              onClick={() => {
                setIsAddOpen(false);
                setIsEditOpen(false);
              }}
              className="min-h-10 sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg sm:rounded hover:bg-[#F6F7F4]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-10 sm:min-h-0 px-4 py-2 sm:py-1.5 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg sm:rounded"
            >
              Save Student
            </button>
          </div>
        </form>
      </Modal>

      {/* EXCEL / CSV / SHEET IMPORT MODAL */}
      <Modal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        title="Import Students to Master DB"
        subtitle="Supports Excel (.xlsx/.xls), CSV, or pasted rows from Excel/Sheets."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-[#F6F7F4] border border-[#DDE3DA] text-[11px] text-[#3E4A40] space-y-1">
            <div className="font-semibold text-[#395144]">Expected Sheet Columns (auto-detected by header):</div>
            <div className="font-mono break-words text-[#525E54]">
              S.NO, ROLLNO, STUDENT NAME, BRANCH, EMAILID, PHONENO, GENDER, BACKLOGS, B.TECH CGPA
            </div>
          </div>

          {/* Direct File Upload */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-lg border border-dashed border-[#A6B3A0] bg-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSpreadsheet className="w-5 h-5 text-[#395144] shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-[#1F2B24] truncate">
                  {importFileName || 'Upload Excel or CSV file'}
                </div>
                <div className="text-[11px] text-[#6B776D]">.xlsx, .xls, .csv, or .tsv</div>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-10 sm:min-h-0 items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#395144] bg-[#F6F7F4] border border-[#CBD4C7] hover:bg-[#EBF0E8] rounded-lg sm:rounded shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose File</span>
            </button>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="font-semibold text-[#1F2B24]">Or Paste Rows (CSV or from Excel):</label>
              <button
                type="button"
                onClick={() => {
                  setImportFileName(null);
                  setImportError(null);
                  setImportReport(null);
                  setImportText(DEFAULT_SAMPLE_DATA);
                }}
                className="text-[11px] text-[#395144] hover:text-[#4E6C50] underline"
              >
                Load Sample Data
              </button>
            </div>
            <textarea
              rows={6}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportError(null);
                setImportReport(null);
              }}
              placeholder="Paste rows copied directly from Excel/Google Sheets or CSV text..."
              className="w-full px-3 py-2 font-mono text-[11px] border border-[#CBD4C7] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
            />
          </div>

          {importError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-[11px]">
              {importError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleValidateImport}
              className="min-h-10 sm:min-h-0 px-4 py-2 sm:py-1.5 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg sm:rounded transition-colors"
            >
              Validate Data
            </button>
          </div>

          {importReport && (
            <div className="p-4 bg-[#F6F7F4] border border-[#DDE3DA] rounded-lg space-y-3">
              <div className="font-semibold text-[#395144]">Validation Assessment:</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                <div className="p-2 bg-white border border-[#DDE3DA] rounded">
                  <span className="text-[#525E54] block">Total Rows</span>
                  <span className="font-mono font-bold text-[#1F2B24]">{importReport.total}</span>
                </div>
                <div className="p-2 bg-white border border-[#DDE3DA] rounded">
                  <span className="text-emerald-700 block">Valid</span>
                  <span className="font-mono font-bold text-emerald-800">{importReport.valid.length}</span>
                </div>
                <div className="p-2 bg-white border border-[#DDE3DA] rounded">
                  <span className="text-rose-700 block">Invalid</span>
                  <span className="font-mono font-bold text-rose-800">{importReport.invalid.length}</span>
                </div>
                <div className="p-2 bg-white border border-[#DDE3DA] rounded">
                  <span className="text-[#765B30] block">Duplicates</span>
                  <span className="font-mono font-bold text-[#6A4F22]">{importReport.duplicates.length}</span>
                </div>
              </div>

              {importReport.valid.length > 0 && (
                <div className="overflow-x-auto border border-[#DDE3DA] rounded bg-white">
                  <table className="w-full text-left text-[11px] min-w-[520px]">
                    <thead className="bg-[#EEF1EC] text-[#395144]">
                      <tr>
                        <th className="py-1.5 px-2">Roll No</th>
                        <th className="py-1.5 px-2">Name</th>
                        <th className="py-1.5 px-2">Branch</th>
                        <th className="py-1.5 px-2">Gender</th>
                        <th className="py-1.5 px-2">BL</th>
                        <th className="py-1.5 px-2">CGPA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF1EC]">
                      {importReport.valid.slice(0, 5).map((st) => (
                        <tr key={st.rollNumber}>
                          <td className="py-1.5 px-2 font-mono">{st.rollNumber}</td>
                          <td className="py-1.5 px-2 truncate max-w-[160px]">{st.fullName}</td>
                          <td className="py-1.5 px-2">{st.branch}</td>
                          <td className="py-1.5 px-2">{st.gender}</td>
                          <td className="py-1.5 px-2 font-mono">{st.backlogCount}</td>
                          <td className="py-1.5 px-2 font-mono">{st.cgpa.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {importReport.valid.length > 5 && (
                    <div className="px-2 py-1 text-[10px] text-[#6B776D] bg-[#F6F7F4] border-t border-[#DDE3DA]">
                      Showing first 5 of {importReport.valid.length} valid records
                    </div>
                  )}
                </div>
              )}

              {importReport.invalid.length > 0 && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-rose-800 text-[11px] space-y-1 max-h-32 overflow-y-auto">
                  <strong>Errors detected:</strong>
                  {importReport.invalid.map((err, i) => (
                    <div key={i}>Row {err.row}: {err.reason}</div>
                  ))}
                </div>
              )}

              {importReport.duplicates.length > 0 && (
                <div className="p-2.5 bg-[#FBF6E6] border border-[#DFD0A8] rounded text-[#6A4F22] text-[11px]">
                  <strong>Skipped duplicates:</strong> {importReport.duplicates.join(', ')}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-2 border-t border-[#DDE3DA]">
                <button
                  type="button"
                  onClick={() => setImportReport(null)}
                  className="min-h-10 sm:min-h-0 px-3 py-2 sm:py-1 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg sm:rounded"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={importReport.valid.length === 0 || isCommittingImport}
                  onClick={handleCommitImport}
                  className="min-h-10 sm:min-h-0 px-4 py-2 sm:py-1.5 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] disabled:bg-[#C6CFC3] rounded-lg sm:rounded"
                >
                  {isCommittingImport ? 'Importing...' : `Import ${importReport.valid.length} Valid Records`}
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* DELETE CONFIRM DIALOG */}
      <ConfirmDialog
        isOpen={!!deleteCandidate}
        onClose={() => setDeleteCandidate(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete Student Record"
        message={`Are you sure you want to remove ${deleteCandidate?.fullName} (${deleteCandidate?.rollNumber}) from the Student Master Database? This action is permanent.`}
        confirmLabel="Delete Student"
        isDestructive={true}
      />

      {/* BULK DELETE CONFIRM DIALOG */}
      <ConfirmDialog
        isOpen={isBulkDeleteOpen}
        onClose={() => setIsBulkDeleteOpen(false)}
        onConfirm={handleBulkDeleteConfirm}
        title={`Delete ${selectedIds.size} Selected Student${selectedIds.size === 1 ? '' : 's'}`}
        message={`This will permanently remove ${selectedIds.size} selected student record${selectedIds.size === 1 ? '' : 's'}${
          selectedStudents.length > 0
            ? ` (${selectedStudents
                .slice(0, 5)
                .map((s) => s.rollNumber)
                .join(', ')}${selectedStudents.length > 5 ? `, and ${selectedStudents.length - 5} more` : ''})`
            : ''
        } from the Student Master Database along with their linked drive applications, round outcomes, and placement entries.\n\nThis action cannot be undone.`}
        confirmLabel={`Delete ${selectedIds.size} Student${selectedIds.size === 1 ? '' : 's'}`}
        isDestructive={true}
      />

      {/* BULK EDIT MODAL */}
      <Modal
        isOpen={isBulkEditOpen}
        onClose={() => setIsBulkEditOpen(false)}
        title={`Bulk Edit ${selectedIds.size} Student${selectedIds.size === 1 ? '' : 's'}`}
        subtitle="Check only the fields you want to update across all selected records."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleBulkEditSubmit} className="space-y-3.5 text-xs">
          {bulkEditError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg">
              {bulkEditError}
            </div>
          )}

          {/* Branch */}
          <div className={`p-3 rounded-lg border transition-colors ${bulkApplyBranch ? 'border-[#395144] bg-[#F4F7F2]' : 'border-[#DDE3DA] bg-white'}`}>
            <label className="flex items-center gap-2 font-medium text-[#1F2B24] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyBranch}
                onChange={(e) => setBulkApplyBranch(e.target.checked)}
                className="w-4 h-4 rounded accent-[#395144]"
              />
              <span>Update Branch</span>
            </label>
            {bulkApplyBranch && (
              <select
                value={bulkBranch}
                onChange={(e) => setBulkBranch(e.target.value)}
                className="mt-2 w-full min-h-9 px-2.5 py-1.5 text-xs border border-[#CBD4C7] rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              >
                {STANDARD_BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Batch / Academic Year */}
          <div className={`p-3 rounded-lg border transition-colors ${bulkApplyYear ? 'border-[#395144] bg-[#F4F7F2]' : 'border-[#DDE3DA] bg-white'}`}>
            <label className="flex items-center gap-2 font-medium text-[#1F2B24] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyYear}
                onChange={(e) => setBulkApplyYear(e.target.checked)}
                className="w-4 h-4 rounded accent-[#395144]"
              />
              <span>Update Batch Year</span>
            </label>
            {bulkApplyYear && (
              <input
                type="text"
                placeholder="e.g. 2024-2028"
                value={bulkYear}
                onChange={(e) => setBulkYear(e.target.value)}
                className="mt-2 w-full min-h-9 px-2.5 py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            )}
          </div>

          {/* Backlogs */}
          <div className={`p-3 rounded-lg border transition-colors ${bulkApplyBacklogs ? 'border-[#395144] bg-[#F4F7F2]' : 'border-[#DDE3DA] bg-white'}`}>
            <label className="flex items-center gap-2 font-medium text-[#1F2B24] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyBacklogs}
                onChange={(e) => setBulkApplyBacklogs(e.target.checked)}
                className="w-4 h-4 rounded accent-[#395144]"
              />
              <span>Set Active Backlogs</span>
            </label>
            {bulkApplyBacklogs && (
              <input
                type="number"
                min={0}
                max={50}
                value={bulkBacklogs}
                onChange={(e) => setBulkBacklogs(parseInt(e.target.value, 10) || 0)}
                className="mt-2 w-full min-h-9 px-2.5 py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            )}
          </div>

          {/* CGPA */}
          <div className={`p-3 rounded-lg border transition-colors ${bulkApplyCgpa ? 'border-[#395144] bg-[#F4F7F2]' : 'border-[#DDE3DA] bg-white'}`}>
            <label className="flex items-center gap-2 font-medium text-[#1F2B24] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyCgpa}
                onChange={(e) => setBulkApplyCgpa(e.target.checked)}
                className="w-4 h-4 rounded accent-[#395144]"
              />
              <span>Set CGPA</span>
            </label>
            {bulkApplyCgpa && (
              <input
                type="number"
                step="0.01"
                min={0}
                max={10}
                placeholder="e.g. 7.50"
                value={bulkCgpa}
                onChange={(e) => setBulkCgpa(e.target.value)}
                className="mt-2 w-full min-h-9 px-2.5 py-1.5 text-xs font-mono border border-[#CBD4C7] rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
              />
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DDE3DA]">
            <button
              type="button"
              onClick={() => setIsBulkEditOpen(false)}
              className="min-h-10 sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] rounded-lg sm:rounded hover:bg-[#F6F7F4]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBulkWorking}
              className="min-h-10 sm:min-h-0 px-4 py-2 sm:py-1.5 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] disabled:bg-[#C6CFC3] rounded-lg sm:rounded"
            >
              {isBulkWorking ? 'Applying...' : `Apply to ${selectedIds.size} Student${selectedIds.size === 1 ? '' : 's'}`}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
