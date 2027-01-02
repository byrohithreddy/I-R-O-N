import {
  Student,
  Drive,
  DriveRound,
  DriveCredentials,
  Application,
  RoundCandidate,
  Batch,
  BatchStudent,
  Evaluation,
  RoundResult,
  Placement,
  DriveArchive,
  User,
  BRANCH_DEPARTMENT_MAP,
} from '../types';
import JSZip from 'jszip';
import { api } from './api';
import { calculateDriveRetentionExpiry, calculateIstApplicationDeadline, formatIstTimestamp, getIstCalendarDate } from '../utils/date';
import { generateRecruiterCredentials } from '../utils/credentials';
import { normalizeGender, normalizeEligibleGender, isGenderEligible } from '../utils/serverHelpers';

const STORAGE_KEYS = {
  USERS: 'iron_users_v1',
  DRIVES: 'iron_drives_v1',
  ROUNDS: 'iron_rounds_v1',
  APPLICATIONS: 'iron_applications_v1',
  CANDIDATES: 'iron_candidates_v1',
  BATCHES: 'iron_batches_v1',
  BATCH_STUDENTS: 'iron_batch_students_v1',
  EVALUATIONS: 'iron_evaluations_v1',
  ROUND_RESULTS: 'iron_round_results_v1',
  PLACEMENTS: 'iron_placements_v1',
  ARCHIVES: 'iron_archives_v1',
};

// Student Master DB and Recruitment Drives are backend-authoritative in Cloudflare D1.
const MOCK_DRIVE_IDS = new Set(['drv_google', 'drv_tcs', 'drv_microsoft', 'drv_accenture']);
const MOCK_COMPANY_NAMES = new Set([
  'Google Cloud',
  'Google Cloud India',
  'TCS Digital',
  'Tata Consultancy Services',
  'Microsoft',
  'Microsoft IDC',
  'Accenture',
]);

const INITIAL_DRIVES: Drive[] = [];

const INITIAL_ROUNDS: DriveRound[] = [];

const INITIAL_APPLICATIONS: Application[] = [];
const INITIAL_CANDIDATES: RoundCandidate[] = [];
const INITIAL_BATCHES: Batch[] = [];
const INITIAL_BATCH_STUDENTS: BatchStudent[] = [];
const INITIAL_PLACEMENTS: Placement[] = [];

// Helper functions for LocalStorage persistence & Real-Time Cloudflare D1 Backend Sync
class IronStorage {
  private isSyncing = false;
  private syncListeners: Set<() => void> = new Set();
  private lastSyncRevisionsKey = '';
  private consecutiveSyncErrors = 0;
  private lastSyncAttemptAt = 0;
  private pendingEvaluationWrites = new Map<string, { evaluation: Evaluation; timestamp: number }>();
  private pendingEvaluationPromises = new Map<string, Promise<any>>();
  private evaluationSaveQueues = new Map<string, {
    timer?: ReturnType<typeof setTimeout>;
    items: Array<{
      studentId: string;
      action: 'SELECT' | 'HOLD' | 'NONE';
      updated: Evaluation;
      previous?: Evaluation;
      resolve: (value: Evaluation) => void;
      reject: (reason: Error) => void;
    }>;
  }>();
  private memoryCache: Map<string, any> = new Map();
  private studentsCache: Student[] = [];

  private get<T>(key: string, defaultValue: T): T {
    if (this.memoryCache.has(key)) {
      return this.memoryCache.get(key) as T;
    }
    try {
      const data = localStorage.getItem(key);
      const parsed = data ? JSON.parse(data) : defaultValue;
      this.memoryCache.set(key, parsed);
      return parsed;
    } catch (e) {
      console.error(`Error reading ${key}:`, e);
      return defaultValue;
    }
  }

  private set<T>(key: string, value: T): void {
    this.memoryCache.set(key, value);
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.error(`Error writing ${key}:`, e);
    }
  }

  private pendingDriveUpdates = new Map<string, { data: Drive; timestamp: number }>();

  public clearMemoryCache(): void {
    this.memoryCache.clear();
  }

  public subscribe(listener: () => void): () => void {
    this.syncListeners.add(listener);
    return () => {
      this.syncListeners.delete(listener);
    };
  }

  public notifyListeners(): void {
    this.syncListeners.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        console.error('Error notifying sync listener:', err);
      }
    });
  }

  public getNextPollDelayMs(): number {
    if (this.consecutiveSyncErrors > 0) {
      // Exponential backoff: 5s -> 10s -> 20s -> 40s (capped)
      return Math.min(40000, 5000 * Math.pow(2, this.consecutiveSyncErrors - 1));
    }
    // Adaptive jittered interval: 3–5 minutes (180s–300s) to conserve free-tier quotas
    return 180000 + Math.floor(Math.random() * 120000);
  }

  public getLastSyncAttemptAt(): number {
    return this.lastSyncAttemptAt;
  }

  public resetSyncState(): void {
    this.lastSyncRevisionsKey = '';
    this.consecutiveSyncErrors = 0;
    api.sync.reset();
  }

  public async syncWithBackend(): Promise<boolean> {
    if (this.isSyncing) return false;
    this.isSyncing = true;
    this.lastSyncAttemptAt = Date.now();
    try {
      const data = await api.sync.getFullState();
      if (api.sync.lastStatus === 'error') {
        this.consecutiveSyncErrors = Math.min(this.consecutiveSyncErrors + 1, 5);
        return false;
      }

      this.consecutiveSyncErrors = 0;
      if (data) {
        // Use server-issued scoped revision vector instead of recursive JSON.stringify over all records.
        const revisionsKey = data.revisions ? JSON.stringify(data.revisions) : '';
        if (revisionsKey && revisionsKey === this.lastSyncRevisionsKey) {
          return false;
        }
        if (revisionsKey) {
          this.lastSyncRevisionsKey = revisionsKey;
        }

        if (Array.isArray(data.students)) {
          // D1 is authoritative, including the valid empty state.
          this.studentsCache = data.students;
        }
        if (Array.isArray(data.drives)) {
          // Merge drives while preserving recent local optimistic updates
          const mergedDrives = data.drives.map((d) => {
            const pending = this.pendingDriveUpdates.get(d.id);
            if (pending && Date.now() - pending.timestamp < 15000) {
              return { ...d, ...pending.data };
            }
            return d;
          });
          this.set(STORAGE_KEYS.DRIVES, mergedDrives);
        }
        if (Array.isArray(data.rounds)) {
          // Deduplicate rounds by (driveId, roundNumber) as authoritative defense-in-depth
          const uniqueRoundsMap = new Map<string, DriveRound>();
          for (const r of data.rounds) {
            const key = `${r.driveId}_${r.roundNumber}`;
            if (!uniqueRoundsMap.has(key)) {
              uniqueRoundsMap.set(key, r);
            }
          }
          this.set(STORAGE_KEYS.ROUNDS, Array.from(uniqueRoundsMap.values()));
        }
        if (Array.isArray(data.applications)) {
          this.set(STORAGE_KEYS.APPLICATIONS, data.applications);
        }
        if (Array.isArray(data.candidates)) {
          this.set(STORAGE_KEYS.CANDIDATES, data.candidates);
        }
        if (Array.isArray(data.batches)) {
          this.set(STORAGE_KEYS.BATCHES, data.batches);
        }
        if (Array.isArray(data.batchStudents)) {
          this.set(STORAGE_KEYS.BATCH_STUDENTS, data.batchStudents);
        }
        if (Array.isArray(data.evaluations)) {
          // Keep in-flight optimistic edits until their own request settles; stale sync snapshots
          // must not erase a decision while another save is still pending.
          const now = Date.now();
          const remoteByKey = new Map(data.evaluations.map((e: Evaluation) => [`${e.batchId}:${e.studentId}`, e]));
          for (const [key, value] of this.pendingEvaluationWrites) {
            if (now - value.timestamp >= 30000) {
              this.pendingEvaluationWrites.delete(key);
              continue;
            }
            const remote = remoteByKey.get(key);
            const priorOutcome = (data.roundResults || []).find((result: RoundResult) =>
              result.batchId === value.evaluation.batchId && result.studentId === value.evaluation.studentId
            );
            const serverConfirmed = value.evaluation.action === 'NONE'
              ? !remote && (!priorOutcome || priorOutcome.result === 'REJECTED')
              : remote?.action === value.evaluation.action;
            if (serverConfirmed) {
              this.pendingEvaluationWrites.delete(key);
            } else {
              // Keep optimistic decisions over stale snapshots, even after their write request resolves.
              remoteByKey.set(key, value.evaluation);
            }
          }
          this.set(STORAGE_KEYS.EVALUATIONS, Array.from(remoteByKey.values()));
        }
        if (Array.isArray(data.roundResults)) {
          this.set(STORAGE_KEYS.ROUND_RESULTS, data.roundResults);
        }
        if (Array.isArray(data.placements)) {
          this.set(STORAGE_KEYS.PLACEMENTS, data.placements);
        }
        this.notifyListeners();
        return true;
      }
      return false;
    } catch (err) {
      this.consecutiveSyncErrors = Math.min(this.consecutiveSyncErrors + 1, 5);
      console.warn('Backend sync warning (offline or fallback):', err);
      return false;
    } finally {
      this.isSyncing = false;
    }
  }

  constructor() {
    this.init();
    // Background sync on load
    if (typeof window !== 'undefined') {
      setTimeout(() => {
        this.syncWithBackend().catch(() => {});
      }, 50);
    }
  }

  public init(forceReset = false): void {
    // 1. Student Master DB is authoritative in the backend.
    this.memoryCache.delete('iron_students_v1');
    try {
      localStorage.removeItem('iron_students_v1');
    } catch {}

    // 2. Recruitment Drives & related records are authoritative in Cloudflare D1.
    // Purge any legacy sample mock drives that may exist in browser localStorage.
    this.purgeMockData();

    if (forceReset || !localStorage.getItem(STORAGE_KEYS.DRIVES)) {
      this.set(STORAGE_KEYS.DRIVES, []);
      this.set(STORAGE_KEYS.ROUNDS, []);
      this.set(STORAGE_KEYS.APPLICATIONS, []);
      this.set(STORAGE_KEYS.CANDIDATES, []);
      this.set(STORAGE_KEYS.BATCHES, []);
      this.set(STORAGE_KEYS.BATCH_STUDENTS, []);
      this.set(STORAGE_KEYS.EVALUATIONS, []);
      this.set(STORAGE_KEYS.ROUND_RESULTS, []);
      this.set(STORAGE_KEYS.PLACEMENTS, []);
      this.set(STORAGE_KEYS.ARCHIVES, []);
    }
  }

  private purgeMockData(): void {
    try {
      const storedDrives = this.get<Drive[]>(STORAGE_KEYS.DRIVES, []);
      const cleanDrives = storedDrives.filter(
        (d) => !MOCK_DRIVE_IDS.has(d.id) && !MOCK_COMPANY_NAMES.has(d.companyName)
      );
      this.set(STORAGE_KEYS.DRIVES, cleanDrives);

      const storedRounds = this.get<DriveRound[]>(STORAGE_KEYS.ROUNDS, []);
      this.set(
        STORAGE_KEYS.ROUNDS,
        storedRounds.filter((r) => !MOCK_DRIVE_IDS.has(r.driveId))
      );

      const storedApps = this.get<Application[]>(STORAGE_KEYS.APPLICATIONS, []);
      this.set(
        STORAGE_KEYS.APPLICATIONS,
        storedApps.filter((a) => !MOCK_DRIVE_IDS.has(a.driveId))
      );

      const storedCands = this.get<RoundCandidate[]>(STORAGE_KEYS.CANDIDATES, []);
      this.set(
        STORAGE_KEYS.CANDIDATES,
        storedCands.filter((c) => !MOCK_DRIVE_IDS.has(c.driveId))
      );

      const storedBatches = this.get<Batch[]>(STORAGE_KEYS.BATCHES, []);
      const cleanBatches = storedBatches.filter((b) => !MOCK_DRIVE_IDS.has(b.driveId));
      const cleanBatchIds = new Set(cleanBatches.map((b) => b.id));
      this.set(STORAGE_KEYS.BATCHES, cleanBatches);

      const storedBatchStudents = this.get<BatchStudent[]>(STORAGE_KEYS.BATCH_STUDENTS, []);
      this.set(
        STORAGE_KEYS.BATCH_STUDENTS,
        storedBatchStudents.filter((bs) => cleanBatchIds.has(bs.batchId))
      );

      const storedPlacements = this.get<Placement[]>(STORAGE_KEYS.PLACEMENTS, []);
      this.set(
        STORAGE_KEYS.PLACEMENTS,
        storedPlacements.filter(
          (p) => !MOCK_DRIVE_IDS.has(p.driveId) && !MOCK_COMPANY_NAMES.has(p.companyName)
        )
      );
    } catch (e) {
      console.warn('Error purging mock data from localStorage:', e);
    }
  }

  // --- STUDENTS (Student Master DB) ---
  public getStudents(): Student[] {
    return this.studentsCache;
  }

  public getStudentCount(): number {
    return this.studentsCache.length;
  }

  public getStudentById(id: string): Student | undefined {
    return this.studentsCache.find((s) => s.id === id);
  }

  public getStudentByRollNumber(rollNumber: string): Student | undefined {
    const cleanRoll = rollNumber.trim().toUpperCase();
    return this.studentsCache.find(
      (s) => s.rollNumber.trim().toUpperCase() === cleanRoll
    );
  }

  public saveStudent(studentData: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>, id?: string): Student {
    const students = this.studentsCache;
    const prevCache = [...this.studentsCache];
    const now = new Date().toISOString();
    const cleanRoll = studentData.rollNumber.trim().toUpperCase();

    const existingWithRoll = students.find(
      (s) => s.rollNumber.toUpperCase() === cleanRoll && s.id !== id
    );
    if (existingWithRoll) {
      throw new Error(`Roll number ${cleanRoll} is already registered in Student Master DB.`);
    }

    if (id) {
      const idx = students.findIndex((s) => s.id === id);
      if (idx === -1) throw new Error('Student not found.');
      const updated: Student = {
        ...students[idx],
        ...studentData,
        rollNumber: cleanRoll,
        updatedAt: now,
      };
      this.studentsCache = students.map((s, i) => (i === idx ? updated : s));
      this.notifyListeners();
      api.students.update(id, updated)
        .then(() => this.syncWithBackend())
        .catch((err) => {
          console.warn('Backend student update failed, rolling back:', err);
          this.studentsCache = prevCache;
          this.notifyListeners();
        });
      return updated;
    }

    const newStudent: Student = {
      ...studentData,
      id: `std_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      rollNumber: cleanRoll,
      createdAt: now,
      updatedAt: now,
    };
    this.studentsCache = [newStudent, ...students];
    this.notifyListeners();
    api.students.create(newStudent)
      .then(() => this.syncWithBackend())
      .catch((err) => {
        console.warn('Backend student create failed, rolling back:', err);
        this.studentsCache = prevCache;
        this.notifyListeners();
      });
    return newStudent;
  }

  public async saveStudentAsync(
    studentData: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>,
    id?: string
  ): Promise<Student> {
    const prevCache = [...this.studentsCache];
    const saved = this.saveStudent(studentData, id);
    try {
      if (id) {
        await api.students.update(id, saved);
      } else {
        await api.students.create(saved);
      }
      await this.syncWithBackend().catch(() => {});
      return saved;
    } catch (err: any) {
      this.studentsCache = prevCache;
      this.notifyListeners();
      throw new Error(`Failed to persist student record to server: ${err.message || err}`);
    }
  }

  public deleteStudent(id: string): void {
    const prevCache = [...this.studentsCache];
    this.studentsCache = this.studentsCache.filter((s) => s.id !== id);
    this.notifyListeners();
    api.students.delete(id)
      .then(() => this.syncWithBackend())
      .catch((err) => {
        console.warn('Backend student deletion failed, rolling back:', err);
        this.studentsCache = prevCache;
        this.notifyListeners();
      });
  }

  public async deleteStudentAsync(id: string): Promise<void> {
    const prevCache = [...this.studentsCache];
    this.studentsCache = this.studentsCache.filter((s) => s.id !== id);
    this.notifyListeners();
    try {
      await api.students.delete(id);
      await this.syncWithBackend().catch(() => {});
    } catch (err: any) {
      this.studentsCache = prevCache;
      this.notifyListeners();
      throw new Error(`Failed to delete student on server: ${err.message || err}`);
    }
  }

  public async bulkDeleteStudentsAsync(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const idSet = new Set(ids);
    const prevCache = [...this.studentsCache];
    this.studentsCache = this.studentsCache.filter((s) => !idSet.has(s.id));
    this.notifyListeners();
    try {
      const res = await api.students.bulkDelete(ids);
      this.resetSyncState();
      await this.syncWithBackend().catch(() => {});
      return res.deleted ?? ids.length;
    } catch (err: any) {
      this.studentsCache = prevCache;
      this.notifyListeners();
      throw new Error(`Failed to delete selected students: ${err.message || err}`);
    }
  }

  public async bulkUpdateStudentsAsync(
    ids: string[],
    updates: { branch?: string; academicYear?: string; backlogCount?: number; cgpa?: number }
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const idSet = new Set(ids);
    const prevCache = [...this.studentsCache];
    const now = new Date().toISOString();
    this.studentsCache = this.studentsCache.map((s) => {
      if (!idSet.has(s.id)) return s;
      const nextBranch = updates.branch ? updates.branch.trim().toUpperCase() : s.branch;
      return {
        ...s,
        branch: nextBranch,
        department: updates.branch ? BRANCH_DEPARTMENT_MAP[nextBranch] || nextBranch : s.department,
        academicYear: updates.academicYear !== undefined ? updates.academicYear.trim() : s.academicYear,
        backlogCount: updates.backlogCount !== undefined ? updates.backlogCount : s.backlogCount,
        activeBacklogs: updates.backlogCount !== undefined ? updates.backlogCount : s.activeBacklogs,
        cgpa: updates.cgpa !== undefined ? updates.cgpa : s.cgpa,
        updatedAt: now,
      };
    });
    this.notifyListeners();
    try {
      const res = await api.students.bulkUpdate(ids, updates);
      this.resetSyncState();
      await this.syncWithBackend().catch(() => {});
      return res.updated ?? ids.length;
    } catch (err: any) {
      this.studentsCache = prevCache;
      this.notifyListeners();
      throw new Error(`Failed to update selected students: ${err.message || err}`);
    }
  }

  // --- DRIVES ---
  public getDriveCredentials(driveOrId: Drive | string): DriveCredentials {
    const drive = typeof driveOrId === 'string' ? this.getDriveById(driveOrId) : driveOrId;
    if (drive?.credentials?.coordinatorUsername && drive?.credentials?.coordinatorPassword) {
      return drive.credentials;
    }
    return generateRecruiterCredentials(drive?.companyName || 'drive', drive?.id);
  }

  public getDrives(): Drive[] {
    const raw = this.get<Drive[]>(STORAGE_KEYS.DRIVES, []);
    return raw
      .filter((d) => !MOCK_DRIVE_IDS.has(d.id) && !MOCK_COMPANY_NAMES.has(d.companyName))
      .map((d) => {
        const defaultCreds = generateRecruiterCredentials(d.companyName || 'drive', d.id);
        const credentials: DriveCredentials = {
          coordinatorUsername: d.credentials?.coordinatorUsername || defaultCreds.coordinatorUsername,
          coordinatorPassword: d.credentials?.coordinatorPassword || defaultCreds.coordinatorPassword,
          hrUsername: d.credentials?.hrUsername || defaultCreds.hrUsername,
          hrPassword: d.credentials?.hrPassword || defaultCreds.hrPassword,
        };
        return { ...d, credentials };
      });
  }

  public getDriveById(id: string): Drive | undefined {
    const drive = this.getDrives().find((d) => d.id === id);
    if (!drive) return undefined;
    return {
      ...drive,
      credentials: this.getDriveCredentials(drive),
    };
  }

  public saveDrive(
    driveData: Partial<Drive>,
    id?: string,
    customRounds?: Array<Omit<DriveRound, 'id' | 'driveId'>>
  ): Drive {
    const drives = this.getDrives();
    const now = new Date().toISOString();

    // Keep calendar dates in IST and preserve the existing date on partial updates.
    const existingDrive = id ? drives.find((drive) => drive.id === id) : undefined;
    const driveDate = driveData.driveDate || existingDrive?.driveDate || getIstCalendarDate();
    const applicationDeadline = calculateIstApplicationDeadline(driveDate);

    // Retention expiry is a calendar date: 1 year (12 calendar months) from drive date, clamping month-end dates.
    const retentionExpiresAt = calculateDriveRetentionExpiry(driveDate);

    if (id) {
      const idx = drives.findIndex((d) => d.id === id);
      if (idx === -1) throw new Error('Drive not found.');
      const updated: Drive = {
        ...drives[idx],
        ...driveData,
        applicationDeadline,
        retentionExpiresAt,
        updatedAt: now,
      };
      drives[idx] = updated;
      this.pendingDriveUpdates.set(id, { data: updated, timestamp: Date.now() });
      this.set(STORAGE_KEYS.DRIVES, drives);
      this.notifyListeners();
      return updated;
    } else {
      const newDriveId = `drv_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`;
      const generatedCreds = generateRecruiterCredentials(driveData.companyName || 'drive', newDriveId);
      const newDrive: Drive = {
        id: newDriveId,
        companyName: driveData.companyName || 'Untitled Company',
        jobRole: driveData.jobRole || 'Graduate Engineer Trainee',
        package: driveData.package || '₹6.0 LPA',
        jobDescription: driveData.jobDescription || '',
        eligibilityCriteria: driveData.eligibilityCriteria || '',
        minimumCgpa: driveData.minimumCgpa ?? 7.0,
        backlogRule: driveData.backlogRule ?? 0,
        eligibleBranches: driveData.eligibleBranches || ['CSE', 'CSIT', 'ECE'],
        eligibleGender: normalizeEligibleGender(driveData.eligibleGender),
        driveDate,
        driveTime: driveData.driveTime || '09:00',
        location: driveData.location || 'Campus Auditorium',
        applicationDeadline,
        status: driveData.status || 'UPCOMING',
        retentionExpiresAt,
        createdAt: now,
        updatedAt: now,
        credentials: generatedCreds,
      };
      drives.unshift(newDrive);
      this.pendingDriveUpdates.set(newDrive.id, { data: newDrive, timestamp: Date.now() });
      this.set(STORAGE_KEYS.DRIVES, drives);

      // Save custom rounds locally with syncToBackend = false (Rule: single authoritative drive+rounds backend path)
      if (customRounds && customRounds.length > 0) {
        customRounds.forEach((r, idx) => {
          this.saveRound({
            id: `rnd_${newDrive.id}_${idx + 1}`,
            ...r,
            driveId: newDrive.id,
            roundNumber: idx + 1,
            status: r.status || 'UPCOMING',
          }, undefined, false);
        });
      } else {
        // Default 3 rounds
        this.saveRound({
          id: `rnd_${newDrive.id}_1`,
          driveId: newDrive.id,
          roundNumber: 1,
          roundName: 'Round 1: Screening & Aptitude',
          roundType: 'Aptitude',
          description: 'First screening assessment.',
          status: 'UPCOMING',
          isFinalRound: false,
        }, undefined, false);

        this.saveRound({
          id: `rnd_${newDrive.id}_2`,
          driveId: newDrive.id,
          roundNumber: 2,
          roundName: 'Round 2: Technical Interview',
          roundType: 'Technical',
          description: 'Technical evaluation round.',
          status: 'UPCOMING',
          isFinalRound: false,
        }, undefined, false);

        this.saveRound({
          id: `rnd_${newDrive.id}_3`,
          driveId: newDrive.id,
          roundNumber: 3,
          roundName: 'Round 3: Final HR Interview',
          roundType: 'HR',
          description: 'Final round for placement selection.',
          status: 'UPCOMING',
          isFinalRound: true,
        }, undefined, false);
      }

      this.notifyListeners();
      return newDrive;
    }
  }

  public async saveDriveAsync(
    driveData: Partial<Drive>,
    id?: string,
    customRounds?: Array<Omit<DriveRound, 'id' | 'driveId'>>
  ): Promise<Drive> {
    const saved = this.saveDrive(driveData, id, customRounds);
    try {
      if (id) {
        await api.drives.update(id, saved);
        this.pendingDriveUpdates.delete(id);
        await this.syncWithBackend().catch(() => {});
      } else {
        const roundsToSend = customRounds && customRounds.length > 0
          ? customRounds.map((r, idx) => ({
              id: `rnd_${saved.id}_${idx + 1}`,
              roundNumber: idx + 1,
              roundName: r.roundName,
              roundType: r.roundType || 'Technical',
              description: r.description || '',
              status: r.status || 'UPCOMING',
              isFinalRound: Boolean(r.isFinalRound),
            }))
          : [
              { id: `rnd_${saved.id}_1`, roundNumber: 1, roundName: 'Round 1: Screening & Aptitude', roundType: 'Aptitude' as const, isFinalRound: false },
              { id: `rnd_${saved.id}_2`, roundNumber: 2, roundName: 'Round 2: Technical Interview', roundType: 'Technical' as const, isFinalRound: false },
              { id: `rnd_${saved.id}_3`, roundNumber: 3, roundName: 'Round 3: Final HR Interview', roundType: 'HR' as const, isFinalRound: true },
            ];

        await api.drives.create({
          ...saved,
          rounds: roundsToSend,
        });
        this.pendingDriveUpdates.delete(saved.id);
        await this.syncWithBackend().catch(() => {});
      }
    } catch (e) {
      console.warn('Async drive backend sync error:', e);
    }
    return saved;
  }

  // --- ROUNDS ---
  public getRounds(driveId?: string): DriveRound[] {
    const rounds = this.get<DriveRound[]>(STORAGE_KEYS.ROUNDS, []);
    const filtered = rounds.filter((r) => !MOCK_DRIVE_IDS.has(r.driveId));
    if (driveId) {
      return filtered
        .filter((r) => r.driveId === driveId)
        .sort((a, b) => a.roundNumber - b.roundNumber);
    }
    return filtered;
  }

  public getRoundById(id: string): DriveRound | undefined {
    return this.getRounds().find((r) => r.id === id);
  }

  public saveRound(roundData: Partial<DriveRound>, id?: string, syncToBackend: boolean = true): DriveRound {
    const rounds = this.getRounds();
    if (id) {
      const idx = rounds.findIndex((r) => r.id === id);
      if (idx === -1) throw new Error('Round not found.');
      const updated = { ...rounds[idx], ...roundData };
      rounds[idx] = updated;
      this.set(STORAGE_KEYS.ROUNDS, rounds);
      this.notifyListeners();
      if (syncToBackend) {
        api.rounds.create(updated).catch(console.warn);
      }
      return updated;
    } else {
      const newRound: DriveRound = {
        id: roundData.id || `rnd_${roundData.driveId || 'rnd'}_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        driveId: roundData.driveId!,
        roundNumber: roundData.roundNumber || rounds.filter((r) => r.driveId === roundData.driveId).length + 1,
        roundName: roundData.roundName || 'Round',
        roundType: roundData.roundType || 'Aptitude',
        description: roundData.description || '',
        status: roundData.status || 'UPCOMING',
        isFinalRound: roundData.isFinalRound || false,
      };

      // Ensure no duplicate (driveId, roundNumber) exists locally
      const existingIdx = rounds.findIndex(
        (r) => r.driveId === newRound.driveId && r.roundNumber === newRound.roundNumber
      );
      if (existingIdx >= 0) {
        rounds[existingIdx] = newRound;
      } else {
        rounds.push(newRound);
      }

      this.set(STORAGE_KEYS.ROUNDS, rounds);
      this.notifyListeners();

      if (syncToBackend) {
        api.rounds.create(newRound).catch(console.warn);
      }
      return newRound;
    }
  }

  public async saveRoundAsync(roundData: Partial<DriveRound>, id?: string): Promise<DriveRound> {
    const prevRounds = JSON.parse(JSON.stringify(this.getRounds()));
    const saved = this.saveRound(roundData, id, false);
    try {
      await api.rounds.create(saved);
      await this.syncWithBackend().catch(() => {});
      return saved;
    } catch (err: any) {
      this.set(STORAGE_KEYS.ROUNDS, prevRounds);
      this.notifyListeners();
      throw new Error(`Failed to save round on server: ${err.message || err}`);
    }
  }

  public deleteRound(id: string): void {
    const prevRounds = this.getRounds();
    const rounds = this.getRounds().filter((r) => r.id !== id);
    this.set(STORAGE_KEYS.ROUNDS, rounds);
    this.notifyListeners();
    api.rounds.delete(id)
      .then(() => this.syncWithBackend())
      .catch((err) => {
        console.warn('Backend round delete failed, rolling back:', err);
        this.set(STORAGE_KEYS.ROUNDS, prevRounds);
        this.notifyListeners();
      });
  }

  public async deleteRoundAsync(id: string): Promise<void> {
    const prevRounds = this.getRounds();
    const rounds = this.getRounds().filter((r) => r.id !== id);
    this.set(STORAGE_KEYS.ROUNDS, rounds);
    this.notifyListeners();
    try {
      await api.rounds.delete(id);
      await this.syncWithBackend().catch(() => {});
    } catch (err: any) {
      this.set(STORAGE_KEYS.ROUNDS, prevRounds);
      this.notifyListeners();
      throw new Error(`Failed to delete round on server: ${err.message || err}`);
    }
  }

  // --- ELIGIBILITY & APPLICATIONS ---
  public checkEligibility(
    student: Student,
    drive: Drive
  ): { isEligible: boolean; reasons: string[] } {
    const reasons: string[] = [];

    // CGPA Check
    if (student.cgpa < drive.minimumCgpa) {
      reasons.push(
        `CGPA (${student.cgpa.toFixed(2)}) is below the minimum required (${drive.minimumCgpa.toFixed(2)})`
      );
    }

    // Backlog Check (Rule: 'NOT_APPLICABLE' or -1 means no backlog restriction)
    const isBacklogRestricted =
      drive.backlogRule !== 'NOT_APPLICABLE' &&
      drive.backlogRule !== 'Not applicable' &&
      drive.backlogRule !== -1 &&
      drive.backlogRule !== null &&
      drive.backlogRule !== undefined;

    if (isBacklogRestricted && student.backlogCount > Number(drive.backlogRule)) {
      reasons.push(
        `Active backlogs (${student.backlogCount}) exceeds maximum allowed (${drive.backlogRule})`
      );
    }

    // Branch Check
    const normalizedStudentBranch = student.branch.trim().toUpperCase();
    const branchAllowed = drive.eligibleBranches.some(
      (b) => b.trim().toUpperCase() === normalizedStudentBranch
    );
    if (!branchAllowed) {
      reasons.push(
        `Branch (${student.branch}) is not in eligible branches list: ${drive.eligibleBranches.join(', ')}`
      );
    }

    // Gender Check (ALL | MALE | FEMALE)
    const requiredGender = normalizeEligibleGender(drive.eligibleGender);
    if (!isGenderEligible(requiredGender, student.gender)) {
      const studentGenderLabel = normalizeGender(student.gender);
      const reqLabel = requiredGender === 'MALE' ? 'Male' : 'Female';
      reasons.push(
        `Gender (${studentGenderLabel}) does not match drive requirement (${reqLabel} only)`
      );
    }

    return {
      isEligible: reasons.length === 0,
      reasons,
    };
  }

  public getApplications(driveId?: string): Application[] {
    const apps = this.get<Application[]>(STORAGE_KEYS.APPLICATIONS, []);
    const filtered = apps.filter((a) => !MOCK_DRIVE_IDS.has(a.driveId));
    if (driveId) {
      return filtered.filter((a) => a.driveId === driveId);
    }
    return filtered;
  }

  public applyToDrive(
    driveId: string,
    rollNumber: string,
    email: string,
    phone: string
  ): Application {
    const drive = this.getDriveById(driveId);
    if (!drive) throw new Error('Drive not found.');

    // 1. Deadline Check (Rule 10 & 11)
    const now = new Date();
    const deadline = new Date(drive.applicationDeadline);
    if (now >= deadline) {
      throw new Error(
        `Applications for this drive closed on ${drive.driveDate} at 00:00. No further applications can be accepted.`
      );
    }

    // 2. Student lookup in Student Master DB (Rule 4 & 15)
    const student = this.getStudentByRollNumber(rollNumber);
    if (!student) {
      throw new Error(
        `Roll number ${rollNumber} was not found in the College Student Master Database. Contact the TPO office.`
      );
    }

    // 3. Duplicate Application Check (Rule 12 & 18)
    const existingApps = this.getApplications(driveId);
    const alreadyApplied = existingApps.some((a) => a.studentId === student.id);
    if (alreadyApplied) {
      throw new Error(`You have already submitted an application for ${drive.companyName}. Duplicate applications are prohibited.`);
    }

    // 4. Eligibility Check (Rule 8)
    const eligibility = this.checkEligibility(student, drive);
    const isEligible = eligibility.isEligible;

    // 5. Create Application
    const newApp: Application = {
      id: `app_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      driveId,
      studentId: student.id,
      applicationEmail: email.trim(),
      applicationPhone: phone.trim(),
      eligibilityStatus: isEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE',
      eligibilityOverride: false,
      appliedAt: new Date().toISOString(),
      status: 'APPLIED',
    };

    const allApps = this.getApplications();
    allApps.unshift(newApp);
    this.set(STORAGE_KEYS.APPLICATIONS, allApps);

    // 6. Automatically add to Round 1 Candidates pool ONLY IF eligible
    if (isEligible) {
      const rounds = this.getRounds(driveId);
      if (rounds.length > 0) {
        const round1 = rounds[0];
        const candidates = this.getCandidates();
        const newCand: RoundCandidate = {
          id: `cand_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
          driveId,
          roundId: round1.id,
          studentId: student.id,
          applicationId: newApp.id,
          entryStatus: 'ACTIVE',
          createdAt: new Date().toISOString(),
        };
        candidates.push(newCand);
        this.set(STORAGE_KEYS.CANDIDATES, candidates);
      }
    }

    this.notifyListeners();
    // Persist to backend D1 & trigger sync
    api.applications.apply({
      driveId,
      rollNumber,
      email,
      phone,
    }).then(() => this.syncWithBackend()).catch(console.warn);

    return newApp;
  }

  /**
   * High-Concurrency Authoritative Application Submission:
   * Directly awaits backend D1 atomic batch processing. Only updates local state upon verified HTTP 201 response.
   */
  public async applyToDriveAsync(
    driveId: string,
    rollNumber: string,
    email: string,
    phone: string
  ): Promise<Application> {
    const cleanRoll = rollNumber.trim().toUpperCase();

    // 1. Authoritative D1 Batch application execution
    const res = await api.applications.apply({
      driveId,
      rollNumber: cleanRoll,
      email: email.trim(),
      phone: phone.trim(),
    });

    if (!res || !res.applicationId) {
      throw new Error('Application submission was rejected by the placement server.');
    }

    // 2. Locate or resolve the student record
    let student = this.getStudentByRollNumber(cleanRoll);
    if (!student && res.student) {
      const studentData = res.student as any;
      const newStudent: Student = {
        id: studentData.id,
        rollNumber: studentData.rollNumber,
        fullName: studentData.fullName,
        email: email.trim(),
        phone: phone.trim(),
        college: studentData.college || 'Institute of Engineering & Technology',
        branch: studentData.branch || 'CSE',
        department: studentData.department || BRANCH_DEPARTMENT_MAP[studentData.branch] || 'Engineering',
        academicYear: studentData.academicYear || '2023-2027',
        cgpa: studentData.cgpa !== undefined ? Number(studentData.cgpa) : 7.0,
        backlogCount: studentData.backlogCount ?? studentData.activeBacklogs ?? 0,
        historyOfBacklogs: studentData.historyOfBacklogs || 0,
        gender: studentData.gender || 'Other',
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      student = newStudent;
      this.studentsCache = [newStudent, ...this.studentsCache];
      this.notifyListeners();
    }

    const studentId = student?.id || res.student?.id || `std_${cleanRoll}`;

    // 3. Construct authoritative Application object verified by D1
    const newApp: Application = {
      id: res.applicationId,
      driveId,
      studentId,
      applicationEmail: email.trim(),
      applicationPhone: phone.trim(),
      eligibilityStatus: res.eligibilityStatus || 'ELIGIBLE',
      eligibilityOverride: false,
      appliedAt: new Date().toISOString(),
      status: 'APPLIED',
    };

    // Update local applications cache with server-verified ID
    const allApps = this.getApplications();
    const existingIdx = allApps.findIndex(
      (a) => a.id === newApp.id || (a.driveId === driveId && a.studentId === studentId)
    );
    if (existingIdx >= 0) {
      allApps[existingIdx] = newApp;
    } else {
      allApps.unshift(newApp);
    }
    this.set(STORAGE_KEYS.APPLICATIONS, allApps);

    // 4. Enroll into Round 1 Candidates if eligible
    if (res.eligibilityStatus === 'ELIGIBLE') {
      const rounds = this.getRounds(driveId);
      if (rounds.length > 0) {
        const round1 = rounds[0];
        const candidates = this.getCandidates();
        const candExists = candidates.some((c) => c.roundId === round1.id && c.studentId === studentId);
        if (!candExists) {
          const newCand: RoundCandidate = {
            id: `cand_${round1.id}_${studentId}`,
            driveId,
            roundId: round1.id,
            studentId,
            applicationId: newApp.id,
            entryStatus: 'ACTIVE',
            createdAt: new Date().toISOString(),
          };
          candidates.push(newCand);
          this.set(STORAGE_KEYS.CANDIDATES, candidates);
        }
      }
    }

    this.notifyListeners();
    return newApp;
  }

  public overrideEligibility(applicationId: string, reason: string): Application {
    const apps = this.getApplications();
    const idx = apps.findIndex((a) => a.id === applicationId);
    if (idx === -1) throw new Error('Application not found.');

    const updated: Application = {
      ...apps[idx],
      eligibilityStatus: 'OVERRIDDEN',
      eligibilityOverride: true,
      overrideReason: reason,
      overrideAt: new Date().toISOString(),
    };
    apps[idx] = updated;
    this.set(STORAGE_KEYS.APPLICATIONS, apps);
    this.notifyListeners();
    api.applications.override(applicationId, reason).then(() => this.syncWithBackend()).catch(console.warn);
    return updated;
  }

  // --- CANDIDATES & ROUND PROGRESSION ---
  public getCandidates(roundId?: string): RoundCandidate[] {
    const cands = this.get<RoundCandidate[]>(STORAGE_KEYS.CANDIDATES, []);
    const filtered = cands.filter((c) => !MOCK_DRIVE_IDS.has(c.driveId));
    if (roundId) {
      return filtered.filter((c) => c.roundId === roundId);
    }
    return filtered;
  }

  // --- BATCHES ---
  public getBatches(roundId?: string): Batch[] {
    const batches = this.get<Batch[]>(STORAGE_KEYS.BATCHES, []);
    const filtered = batches.filter((b) => !MOCK_DRIVE_IDS.has(b.driveId));
    if (roundId) {
      return filtered.filter((b) => b.roundId === roundId);
    }
    return filtered;
  }

  public getBatchById(id: string): Batch | undefined {
    return this.getBatches().find((b) => b.id === id);
  }

  public createBatch(
    roundId: string,
    driveId: string,
    batchName: string,
    capacityType: 'LIMITED' | 'UNLIMITED',
    capacity: number | null,
    createdBy: string,
    persistRemote: boolean = true
  ): Batch {
    if (capacityType === 'LIMITED' && (!capacity || capacity <= 0)) {
      throw new Error('Limited batches must have a capacity greater than 0.');
    }

    const newBatch: Batch = {
      id: `btch_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      roundId,
      driveId,
      batchName: batchName.trim(),
      capacityType,
      capacity: capacityType === 'LIMITED' ? capacity : null,
      status: 'OPEN',
      createdBy,
      createdAt: new Date().toISOString(),
    };

    const batches = this.getBatches();
    batches.push(newBatch);
    this.set(STORAGE_KEYS.BATCHES, batches);
    this.notifyListeners();

    if (persistRemote) {
      // Persist to backend D1 / SQLite
      api.batches.create({
        id: newBatch.id,
        roundId,
        driveId,
        batchName: newBatch.batchName,
        capacityType,
        capacity: newBatch.capacity,
        status: newBatch.status,
      }).catch((e) => console.warn('Backend batch create warning:', e));
    }

    return newBatch;
  }

  public async createBatchAsync(
    roundId: string,
    driveId: string,
    batchName: string,
    capacityType: 'LIMITED' | 'UNLIMITED' = 'LIMITED',
    capacity?: number,
    createdBy: string = 'Coordinator'
  ): Promise<Batch> {
    const prevBatches = [...this.getBatches()];
    const batch = this.createBatch(roundId, driveId, batchName, capacityType, capacity ?? null, createdBy, false);
    try {
      const res = await api.batches.create({
        id: batch.id,
        roundId,
        driveId,
        batchName: batch.batchName,
        capacityType,
        capacity: batch.capacity,
        status: batch.status,
      });
      if (res && res.id) {
        const batches = this.getBatches();
        const idx = batches.findIndex((b) => b.id === batch.id);
        if (idx >= 0) {
          batches[idx].id = res.id;
          if (res.status) batches[idx].status = res.status;
          this.set(STORAGE_KEYS.BATCHES, batches);
          this.notifyListeners();
          return batches[idx];
        }
      }
      return batch;
    } catch (err: any) {
      this.set(STORAGE_KEYS.BATCHES, prevBatches);
      this.notifyListeners();
      throw new Error(`Failed to create batch on server: ${err.message || err}`);
    }
  }

  public deleteBatch(batchId: string, persistRemote: boolean = true): void {
    const batch = this.getBatchById(batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.status === 'SUBMITTED') {
      throw new Error('Submitted/frozen batches cannot be deleted.');
    }

    // Remove batch students safely
    const allBatchStudents = this.getBatchStudents().filter((bs) => bs.batchId !== batchId);
    this.set(STORAGE_KEYS.BATCH_STUDENTS, allBatchStudents);

    // Remove evaluations for this batch
    const evals = this.getEvaluations().filter((e) => e.batchId !== batchId);
    this.set(STORAGE_KEYS.EVALUATIONS, evals);

    // Remove batch
    const batches = this.getBatches().filter((b) => b.id !== batchId);
    this.set(STORAGE_KEYS.BATCHES, batches);
    this.notifyListeners();

    if (persistRemote) {
      // Persist to backend D1 / SQLite
      api.batches.delete(batchId).catch((e) => console.warn('Backend batch delete warning:', e));
    }
  }

  public async deleteBatchAsync(batchId: string): Promise<void> {
    const prevBatches = [...this.getBatches()];
    const prevStudents = [...this.getBatchStudents()];
    const prevEvals = [...this.getEvaluations()];
    this.deleteBatch(batchId, false);
    try {
      await api.batches.delete(batchId);
    } catch (err: any) {
      this.set(STORAGE_KEYS.BATCHES, prevBatches);
      this.set(STORAGE_KEYS.BATCH_STUDENTS, prevStudents);
      this.set(STORAGE_KEYS.EVALUATIONS, prevEvals);
      this.notifyListeners();
      throw new Error(`Failed to delete batch on server: ${err.message || err}`);
    }
  }

  // --- BATCH STUDENTS ---
  public getBatchStudents(batchId?: string): BatchStudent[] {
    const items = this.get<BatchStudent[]>(STORAGE_KEYS.BATCH_STUDENTS, []);
    if (batchId) {
      return items.filter((bs) => bs.batchId === batchId);
    }
    return items;
  }

  public addStudentsToBatch(
    batchId: string,
    roundId: string,
    studentIds: string[],
    addedBy: string = 'Coordinator',
    persistRemote: boolean = true
  ): { addedCount: number; errors: string[] } {
    const batch = this.getBatchById(batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.status === 'SUBMITTED') {
      throw new Error('Cannot add students to a submitted and frozen batch.');
    }

    const allBatchStudents = this.getBatchStudents();
    const currentBatchStudents = allBatchStudents.filter((bs) => bs.batchId === batchId);
    const roundCandidates = this.getCandidates(roundId);

    // Rule 29: Student Batch Uniqueness constraint -> UNIQUE(round_id, student_id)
    const assignedInRoundStudentIds = new Set(
      allBatchStudents.filter((bs) => bs.roundId === roundId).map((bs) => bs.studentId)
    );

    const errors: string[] = [];
    const newItems: BatchStudent[] = [];
    const successfullyAddedIds: string[] = [];

    for (const studentId of studentIds) {
      const student = this.getStudentById(studentId);
      const studentName = student ? `${student.fullName} (${student.rollNumber})` : studentId;

      // 1. Verify candidate belongs to round
      const candidate = roundCandidates.find((c) => c.studentId === studentId);
      if (!candidate) {
        errors.push(`${studentName} is not an active candidate in this round.`);
        continue;
      }

      // 2. Check if student already assigned to ANY batch in this round
      if (assignedInRoundStudentIds.has(studentId)) {
        errors.push(`${studentName} is already assigned to a batch in this round (Rule 15: One batch per student).`);
        continue;
      }

      // 3. Check capacity limit
      if (batch.capacityType === 'LIMITED' && batch.capacity !== null) {
        if (currentBatchStudents.length + newItems.length >= batch.capacity) {
          errors.push(`Batch capacity (${batch.capacity}) reached. Could not add remaining students.`);
          break;
        }
      }

      const item: BatchStudent = {
        id: `bs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        batchId,
        roundId,
        studentId,
        roundCandidateId: candidate.id,
        addedBy,
        addedAt: new Date().toISOString(),
      };
      newItems.push(item);
      successfullyAddedIds.push(studentId);
      assignedInRoundStudentIds.add(studentId);
    }

    if (newItems.length > 0) {
      allBatchStudents.push(...newItems);
      this.set(STORAGE_KEYS.BATCH_STUDENTS, allBatchStudents);
      this.notifyListeners();

      if (persistRemote) {
        // Persist to backend D1 / SQLite
        api.batches.assignStudents(batchId, successfullyAddedIds).catch((e) =>
          console.warn('Backend assignStudents warning:', e)
        );
      }
    }

    return { addedCount: newItems.length, errors };
  }

  public async addStudentsToBatchAsync(
    batchId: string,
    roundId: string,
    studentIds: string[],
    addedBy: string
  ): Promise<{ addedCount: number; errors: string[] }> {
    const prevBatchStudents = [...this.getBatchStudents()];
    const result = this.addStudentsToBatch(batchId, roundId, studentIds, addedBy, false);
    if (result.addedCount > 0) {
      try {
        await api.batches.assignStudents(batchId, studentIds);
      } catch (err: any) {
        this.set(STORAGE_KEYS.BATCH_STUDENTS, prevBatchStudents);
        this.notifyListeners();
        throw new Error(`Server rejection on batch assignment: ${err.message || err}`);
      }
    }
    return result;
  }

  public removeStudentFromBatch(batchId: string, studentId: string, persistRemote: boolean = true): void {
    const batch = this.getBatchById(batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.status === 'SUBMITTED') {
      throw new Error('Cannot modify a submitted/frozen batch.');
    }

    const items = this.getBatchStudents().filter(
      (bs) => !(bs.batchId === batchId && bs.studentId === studentId)
    );
    this.set(STORAGE_KEYS.BATCH_STUDENTS, items);
    this.notifyListeners();

    if (persistRemote) {
      // Persist to backend D1 / SQLite
      api.batches.removeStudent(batchId, studentId).catch((e) =>
        console.warn('Backend removeStudent warning:', e)
      );
    }
  }

  public async removeStudentFromBatchAsync(batchId: string, studentId: string): Promise<void> {
    const prevBatchStudents = [...this.getBatchStudents()];
    this.removeStudentFromBatch(batchId, studentId, false);
    try {
      await api.batches.removeStudent(batchId, studentId);
    } catch (err: any) {
      this.set(STORAGE_KEYS.BATCH_STUDENTS, prevBatchStudents);
      this.notifyListeners();
      throw new Error(`Server rejection removing student: ${err.message || err}`);
    }
  }

  // --- HR EVALUATIONS & BATCH SUBMISSION ---
  public getEvaluations(batchId?: string): Evaluation[] {
    const evals = this.get<Evaluation[]>(STORAGE_KEYS.EVALUATIONS, []);
    if (batchId) {
      return evals.filter((e) => e.batchId === batchId);
    }
    return evals;
  }

  public saveEvaluation(
    batchId: string,
    batchStudentId: string,
    studentId: string,
    action: 'SELECT' | 'HOLD' | 'NONE',
    allowSubmittedEdit: boolean = true,
    persistRemote: boolean = true
  ): Evaluation {
    const batch = this.getBatchById(batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.status === 'SUBMITTED' && !allowSubmittedEdit) {
      throw new Error('Batch is frozen and read-only. Evaluations cannot be edited.');
    }

    const round = this.getRoundById(batch.roundId);
    if (round?.isFinalRound && action === 'HOLD') {
      throw new Error('Rule 22: HOLD is not permitted in the Final Round.');
    }

    const evals = this.getEvaluations();
    const existingIdx = evals.findIndex(
      (e) => e.batchStudentId === batchStudentId || (e.batchId === batchId && e.studentId === studentId)
    );

    const now = new Date().toISOString();
    let updated: Evaluation;

    if (existingIdx !== -1) {
      updated = { ...evals[existingIdx], action, evaluatedAt: now };
      evals[existingIdx] = updated;
    } else {
      updated = {
        id: `eval_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        batchId,
        batchStudentId,
        studentId,
        action,
        evaluatedAt: now,
      };
      evals.push(updated);
    }

    this.set(STORAGE_KEYS.EVALUATIONS, evals);
    this.notifyListeners();

    if (persistRemote) {
      // Persist to backend D1 / SQLite
      api.evaluations.evaluate({
        batchId,
        roundId: batch.roundId,
        studentId,
        action,
      }).catch((e) => console.warn('Backend evaluate warning:', e));
    }

    return updated;
  }

  private async flushEvaluationSaveQueue(batchId: string): Promise<void> {
    const queue = this.evaluationSaveQueues.get(batchId);
    if (!queue) return;
    this.evaluationSaveQueues.delete(batchId);
    if (queue.timer) clearTimeout(queue.timer);
    if (queue.items.length === 0) return;

    const latestByStudent = new Map<string, typeof queue.items[number]>();
    for (const item of queue.items) latestByStudent.set(item.studentId, item);
    try {
      const response = await api.evaluations.evaluateBulk({
        batchId,
        decisions: Array.from(latestByStudent.values()).map(({ studentId, action }) => ({ studentId, action })),
      });
      if (!response?.success) throw new Error('The server did not confirm evaluation saves.');

      // Keep optimistic values over any in-flight stale sync until a later sync confirms them.
      for (const item of queue.items) item.resolve(item.updated);
    } catch (err: any) {
      // Roll back once per student to the state before this debounce group, but only if no newer
      // user action has replaced the latest optimistic value.
      const current = this.getEvaluations();
      for (const [studentId, latest] of latestByStudent) {
        const key = `${batchId}:${studentId}`;
        const first = queue.items.find((item) => item.studentId === studentId)!;
        const index = current.findIndex((e) => e.batchId === batchId && e.studentId === studentId);
        if (index >= 0 && current[index].evaluatedAt === latest.updated.evaluatedAt) {
          if (first.previous) current[index] = first.previous;
          else current.splice(index, 1);
        }
        if (this.pendingEvaluationWrites.get(key)?.evaluation.evaluatedAt === latest.updated.evaluatedAt) {
          this.pendingEvaluationWrites.delete(key);
        }
      }
      this.set(STORAGE_KEYS.EVALUATIONS, current);
      this.notifyListeners();
      const error = new Error(`Server rejection: ${err?.message || err}`);
      queue.items.forEach((item) => item.reject(error));
    }
  }

  public async saveEvaluationAsync(
    batchId: string,
    batchStudentId: string,
    studentId: string,
    action: 'SELECT' | 'HOLD' | 'NONE',
    allowSubmittedEdit: boolean = true
  ): Promise<Evaluation> {
    const batch = this.getBatchById(batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.status === 'SUBMITTED' && !allowSubmittedEdit) {
      throw new Error('Batch is frozen and read-only. Evaluations cannot be edited.');
    }

    const round = this.getRoundById(batch.roundId);
    if (round?.isFinalRound && action === 'HOLD') {
      throw new Error('Rule 22: HOLD is not permitted in the Final Round.');
    }

    const key = `${batchId}:${studentId}`;
    const evals = this.getEvaluations();
    const previous = evals.find((e) => e.batchId === batchId && e.studentId === studentId);
    const updated = this.saveEvaluation(batchId, batchStudentId, studentId, action, allowSubmittedEdit, false);
    this.pendingEvaluationWrites.set(key, { evaluation: updated, timestamp: Date.now() });

    const requestPromise = new Promise<Evaluation>((resolve, reject) => {
      let queue = this.evaluationSaveQueues.get(batchId);
      if (!queue) {
        queue = { items: [] };
        this.evaluationSaveQueues.set(batchId, queue);
      }
      if (queue.timer) clearTimeout(queue.timer);
      queue.items.push({ studentId, action, updated, previous, resolve, reject });
      queue.timer = setTimeout(() => {
        this.flushEvaluationSaveQueue(batchId).catch((err) => {
          console.error('Bulk evaluation save failed:', err);
        });
      }, 400);
    });

    const requestKey = `${key}:${updated.evaluatedAt || Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
    this.pendingEvaluationPromises.set(requestKey, requestPromise);
    requestPromise.finally(() => this.pendingEvaluationPromises.delete(requestKey)).catch(() => {});
    return requestPromise;
  }

  public submitBatch(
    batchId: string,
    submittedBy: string,
    allowResubmit: boolean = true,
    persist: boolean = true
  ): {
    selectedCount: number;
    holdCount: number;
    rejectedCount: number;
    placedCount: number;
  } {
    const batch = this.getBatchById(batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.status === 'SUBMITTED' && !allowResubmit) {
      throw new Error('This batch has already been submitted.');
    }

    const round = this.getRoundById(batch.roundId);
    if (!round) throw new Error('Round not found.');

    const drive = this.getDriveById(batch.driveId);
    if (!drive) throw new Error('Drive not found.');

    const batchStudents = this.getBatchStudents(batchId);
    const evals = this.getEvaluations(batchId);
    const evalMap = new Map(evals.map((e) => [e.studentId, e.action]));

    const rounds = this.getRounds(batch.driveId);
    const nextRound = rounds.find((r) => r.roundNumber === round.roundNumber + 1);

    const batchStudentIds = new Set(batchStudents.map((bs) => bs.studentId));

    // Remove existing roundResults for this batch so re-submission doesn't duplicate
    const roundResults = this.getRoundResults().filter((rr) => rr.batchId !== batchId);

    // If re-evaluating, clear candidates or placements previously generated from this batch
    let candidates = this.getCandidates();
    let placements = this.getPlacements();

    if (round.isFinalRound) {
      placements = placements.filter(
        (p) => !(p.driveId === batch.driveId && batchStudentIds.has(p.studentId))
      );
    } else if (nextRound) {
      candidates = candidates.filter(
        (c) => !(c.roundId === nextRound.id && batchStudentIds.has(c.studentId) && c.sourceRoundId === batch.roundId)
      );
    }

    const applications = this.getApplications(batch.driveId);
    const students = this.getStudents();
    const studentMap = new Map(students.map((s) => [s.id, s]));

    let selectedCount = 0;
    let holdCount = 0;
    let rejectedCount = 0;
    let placedCount = 0;

    const now = new Date().toISOString();

    for (const bs of batchStudents) {
      const action = evalMap.get(bs.studentId) || 'NONE';
      const app = applications.find((a) => a.studentId === bs.studentId);
      const student = studentMap.get(bs.studentId);

      if (round.isFinalRound) {
        // Final Round Business Logic (Rule 22, 23, 24, 25)
        if (action === 'SELECT') {
          selectedCount++;
          placedCount++;

          // 1. Record Final Round Result: SELECTED
          roundResults.push({
            id: `rr_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            driveId: batch.driveId,
            roundId: batch.roundId,
            studentId: bs.studentId,
            batchId,
            result: 'SELECTED',
            createdAt: now,
          });

          // 2. Automatic Placement Record Creation (Rule 25)
          placements.push({
            id: `plc_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            studentId: bs.studentId,
            driveId: batch.driveId,
            companyName: drive.companyName,
            jobRole: drive.jobRole,
            package: drive.package,
            finalRoundId: batch.roundId,
            selectedAt: now,
            createdAt: now,
            rollNumber: student?.rollNumber,
            studentName: student?.fullName,
            branch: student?.branch,
          });

          // 3. Update Application Status to PLACED
          if (app) {
            app.status = 'PLACED';
          }
        } else {
          // No selection / deselected -> REJECTED (Rule 24)
          rejectedCount++;
          roundResults.push({
            id: `rr_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            driveId: batch.driveId,
            roundId: batch.roundId,
            studentId: bs.studentId,
            batchId,
            result: 'REJECTED',
            createdAt: now,
          });
          if (app) {
            app.status = 'REJECTED';
          }
        }
      } else {
        // Non-Final Round Business Logic (Rule 16, 17, 18, 19, 20)
        if (action === 'SELECT') {
          selectedCount++;
          roundResults.push({
            id: `rr_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            driveId: batch.driveId,
            roundId: batch.roundId,
            studentId: bs.studentId,
            batchId,
            result: 'SELECTED',
            createdAt: now,
          });

          // Advance to next round as ACTIVE candidate
          if (nextRound) {
            const alreadyInNext = candidates.some(
              (c) => c.roundId === nextRound.id && c.studentId === bs.studentId
            );
            if (!alreadyInNext) {
              candidates.push({
                id: `cand_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
                driveId: batch.driveId,
                roundId: nextRound.id,
                studentId: bs.studentId,
                applicationId: app?.id || '',
                entryStatus: 'ACTIVE',
                sourceRoundId: batch.roundId,
                createdAt: now,
              });
            } else {
              // Update status to ACTIVE if previously HOLD
              const cIdx = candidates.findIndex(
                (c) => c.roundId === nextRound.id && c.studentId === bs.studentId
              );
              if (cIdx !== -1) {
                candidates[cIdx].entryStatus = 'ACTIVE';
              }
            }
          }
          if (app && app.status !== 'PLACED') {
            app.status = 'ACTIVE';
          }
        } else if (action === 'HOLD') {
          // HOLD IS NOT REJECTION (Rule 17, 18)
          holdCount++;
          roundResults.push({
            id: `rr_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            driveId: batch.driveId,
            roundId: batch.roundId,
            studentId: bs.studentId,
            batchId,
            result: 'HOLD',
            createdAt: now,
          });

          if (nextRound) {
            const alreadyInNext = candidates.some(
              (c) => c.roundId === nextRound.id && c.studentId === bs.studentId
            );
            if (!alreadyInNext) {
              candidates.push({
                id: `cand_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
                driveId: batch.driveId,
                roundId: nextRound.id,
                studentId: bs.studentId,
                applicationId: app?.id || '',
                entryStatus: 'HOLD',
                sourceRoundId: batch.roundId,
                createdAt: now,
              });
            } else {
              const cIdx = candidates.findIndex(
                (c) => c.roundId === nextRound.id && c.studentId === bs.studentId
              );
              if (cIdx !== -1) {
                candidates[cIdx].entryStatus = 'HOLD';
              }
            }
          }
          if (app && app.status !== 'PLACED') {
            app.status = 'ACTIVE';
          }
        } else {
          // No Action / Deselected -> Automatically REJECTED (Rule 20)
          rejectedCount++;
          roundResults.push({
            id: `rr_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            driveId: batch.driveId,
            roundId: batch.roundId,
            studentId: bs.studentId,
            batchId,
            result: 'REJECTED',
            createdAt: now,
          });
          if (app && app.status !== 'PLACED') {
            app.status = 'REJECTED';
          }
        }
      }
    }

    // Freeze batch
    const allBatches = this.getBatches();
    const bIdx = allBatches.findIndex((b) => b.id === batchId);
    if (bIdx !== -1) {
      allBatches[bIdx].status = 'SUBMITTED';
      allBatches[bIdx].submittedAt = now;
      allBatches[bIdx].submittedBy = submittedBy;
    }

    this.set(STORAGE_KEYS.BATCHES, allBatches);
    this.set(STORAGE_KEYS.ROUND_RESULTS, roundResults);
    this.set(STORAGE_KEYS.CANDIDATES, candidates);
    this.set(STORAGE_KEYS.PLACEMENTS, placements);
    this.set(STORAGE_KEYS.APPLICATIONS, applications);
    this.notifyListeners();

    // Persist to backend D1 / SQLite if requested
    if (persist) {
      api.evaluations.submitBatch(batchId).catch((e) =>
        console.warn('Backend submitBatch warning:', e)
      );
    }

    return { selectedCount, holdCount, rejectedCount, placedCount };
  }

  public async submitBatchAsync(
    batchId: string,
    submittedBy: string,
    allowResubmit: boolean = true
  ): Promise<{
    selectedCount: number;
    holdCount: number;
    rejectedCount: number;
    placedCount: number;
  }> {
    // Flush all in-flight decisions for this batch before the server freezes it.
    // A failed save rejects this wait and prevents an incomplete submission.
    while (true) {
      const pendingWrites = Array.from(this.pendingEvaluationPromises.entries())
        .filter(([key]) => key.startsWith(`${batchId}:`))
        .map(([, promise]) => promise);
      if (pendingWrites.length === 0) break;
      await Promise.all(pendingWrites);
    }

    // The backend is authoritative: do not mutate local results or show success until it confirms.
    const backendRes = await api.evaluations.submitBatch(batchId);
    if (!backendRes?.success || backendRes.status !== 'SUBMITTED') {
      throw new Error('The server did not confirm batch submission.');
    }
    await this.syncWithBackend();
    return {
      selectedCount: backendRes.selectedCount ?? 0,
      holdCount: backendRes.holdCount ?? 0,
      rejectedCount: backendRes.rejectedCount ?? 0,
      placedCount: backendRes.placedCount ?? 0,
    };
  }

  // --- ROUND RESULTS ---
  public getRoundResults(roundId?: string): RoundResult[] {
    const results = this.get<RoundResult[]>(STORAGE_KEYS.ROUND_RESULTS, []);
    if (roundId) {
      return results.filter((r) => r.roundId === roundId);
    }
    return results;
  }

  // --- PLACEMENTS ---
  public getPlacements(driveId?: string): Placement[] {
    const list = this.get<Placement[]>(STORAGE_KEYS.PLACEMENTS, []);
    const filtered = list.filter(
      (p) => !MOCK_DRIVE_IDS.has(p.driveId) && !MOCK_COMPANY_NAMES.has(p.companyName)
    );
    if (driveId) {
      return filtered.filter((p) => p.driveId === driveId);
    }
    return filtered;
  }

  // --- 1-YEAR ARCHIVE & SAFE DRIVE DELETION ---
  public async generateDriveArchive(driveId: string): Promise<{ zipBlob: Blob; fileName: string }> {
    const drive = this.getDriveById(driveId);
    if (!drive) throw new Error('Drive not found.');

    const applications = this.getApplications(driveId);
    const rounds = this.getRounds(driveId);
    const candidates = this.getCandidates().filter((c) => c.driveId === driveId);
    const batches = this.getBatches().filter((b) => b.driveId === driveId);
    const batchStudents = this.getBatchStudents().filter((bs) =>
      batches.some((b) => b.id === bs.batchId)
    );
    const placements = this.getPlacements(driveId);
    const students = this.getStudents();
    const studentMap = new Map(students.map((s) => [s.id, s]));

    const zip = new JSZip();

    // 1. README.txt
    const readmeContent = `IRON DRIVE ARCHIVE
----------------------------------------
Company: ${drive.companyName}
Job Role: ${drive.jobRole}
Drive Date: ${drive.driveDate}
Generated At: ${new Date().toISOString()}

SUMMARY STATISTICS:
- Total Applications: ${applications.length}
- Total Rounds: ${rounds.length}
- Total Batches Formed: ${batches.length}
- Placed Candidates: ${placements.length}

Retained as permanent backup in accordance with IRON 1-Year Data Retention Policy.
`;
    zip.file('README.txt', readmeContent);

    // 2. Drive Details CSV
    const driveDetailsCsv = [
      'Field,Value',
      `Drive ID,"${drive.id}"`,
      `Company Name,"${drive.companyName}"`,
      `Job Role,"${drive.jobRole}"`,
      `Package,"${drive.package}"`,
      `Drive Date,"${drive.driveDate}"`,
      `Drive Time,"${drive.driveTime}"`,
      `Location,"${drive.location}"`,
      `Minimum CGPA,"${drive.minimumCgpa}"`,
      `Max Backlogs,"${drive.backlogRule}"`,
      `Eligible Branches,"${drive.eligibleBranches.join('; ')}"`,
      `Eligible Gender,"${normalizeEligibleGender(drive.eligibleGender)}"`,
      `Retention Expiry,"${drive.retentionExpiresAt}"`,
      `Status,"${drive.status}"`,
    ].join('\n');
    zip.file('drive_details.csv', driveDetailsCsv);

    // 3. Applications CSV
    const appsHeaders = ['Roll Number,Student Name,Branch,Gender,CGPA,Backlogs,Applied At,Eligibility Status,Final Status'];
    const appRows = applications.map((a) => {
      const s = studentMap.get(a.studentId);
      return `"${s?.rollNumber || ''}","${s?.fullName || ''}","${s?.branch || ''}","${normalizeGender(s?.gender)}",${s?.cgpa || ''},${s?.backlogCount || 0},"${formatIstTimestamp(a.appliedAt)}","${a.eligibilityStatus}","${a.status}"`;
    });
    zip.file('applications.csv', [appsHeaders, ...appRows].join('\n'));

    // 4. Final Placed Students CSV
    const placedHeaders = ['Roll Number,Student Name,Branch,Department,Company,Role,Package,Selected At'];
    const placedRows = placements.map((p) => {
      const s = studentMap.get(p.studentId);
      return `"${s?.rollNumber || ''}","${s?.fullName || ''}","${s?.branch || ''}","${s?.department || ''}","${p.companyName}","${p.jobRole}","${p.package}","${formatIstTimestamp(p.selectedAt)}"`;
    });
    zip.file('final_placed_students.csv', [placedHeaders, ...placedRows].join('\n'));

    // 5. Rounds & Batches CSV
    const rbHeaders = ['Round Number,Round Name,Batch Name,Student Roll,Student Name,Batch Status'];
    const rbRows: string[] = [];
    rounds.forEach((r) => {
      const rBatches = batches.filter((b) => b.roundId === r.id);
      rBatches.forEach((b) => {
        const bsList = batchStudents.filter((bs) => bs.batchId === b.id);
        bsList.forEach((bs) => {
          const s = studentMap.get(bs.studentId);
          rbRows.push(
            `"${r.roundNumber}","${r.roundName}","${b.batchName}","${s?.rollNumber || ''}","${s?.fullName || ''}","${b.status}"`
          );
        });
      });
    });
    zip.file('rounds_and_batches.csv', [rbHeaders, ...rbRows].join('\n'));

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const cleanCompany = drive.companyName.replace(/[^a-zA-Z0-9]/g, '_');
    const fileName = `${cleanCompany}_Drive_Archive_${drive.driveDate}.zip`;

    return { zipBlob, fileName };
  }

  public async confirmArchiveAndDeleteDrive(driveId: string): Promise<void> {
    // Delete on the backend first so the server remains authoritative if purge fails.
    await api.drives.purge(driveId);

    // Clear any pending optimistic state for this drive before purging local caches.
    this.pendingDriveUpdates.delete(driveId);

    // Capture drive round and batch IDs before filtering them out.
    const allRounds = this.getRounds();
    const deletedRoundIds = new Set(allRounds.filter((r) => r.driveId === driveId).map((r) => r.id));

    const allBatches = this.getBatches();
    const deletedBatchIds = new Set(
      allBatches
        .filter((b) => b.driveId === driveId || deletedRoundIds.has(b.roundId))
        .map((b) => b.id)
    );

    for (const [key, value] of this.pendingEvaluationWrites) {
      if (deletedBatchIds.has(value.evaluation.batchId)) {
        this.pendingEvaluationWrites.delete(key);
      }
    }

    // 1. Delete drive-specific applications
    const apps = this.getApplications().filter((a) => a.driveId !== driveId);
    this.set(STORAGE_KEYS.APPLICATIONS, apps);

    // 2. Delete drive-specific rounds
    const rounds = allRounds.filter((r) => r.driveId !== driveId);
    this.set(STORAGE_KEYS.ROUNDS, rounds);

    // 3. Delete drive candidates
    const cands = this.getCandidates().filter(
      (c) => c.driveId !== driveId && !deletedRoundIds.has(c.roundId)
    );
    this.set(STORAGE_KEYS.CANDIDATES, cands);

    // 4. Delete drive batches, batch students, and evaluations
    const batches = allBatches.filter((b) => !deletedBatchIds.has(b.id));
    this.set(STORAGE_KEYS.BATCHES, batches);

    const remainingBatchIds = new Set(batches.map((b) => b.id));
    const batchStudents = this.getBatchStudents().filter(
      (bs) =>
        remainingBatchIds.has(bs.batchId) &&
        !deletedBatchIds.has(bs.batchId) &&
        !deletedRoundIds.has(bs.roundId)
    );
    this.set(STORAGE_KEYS.BATCH_STUDENTS, batchStudents);

    const evaluations = this.getEvaluations().filter((e) => !deletedBatchIds.has(e.batchId));
    this.set(STORAGE_KEYS.EVALUATIONS, evaluations);

    // 5. Delete drive round results
    const results = this.getRoundResults().filter(
      (rr) =>
        rr.driveId !== driveId &&
        !deletedRoundIds.has(rr.roundId) &&
        !deletedBatchIds.has(rr.batchId)
    );
    this.set(STORAGE_KEYS.ROUND_RESULTS, results);

    // 6. Delete all placement records linked to this drive so they never appear in TPO repository or analytics
    const placements = this.getPlacements().filter(
      (p) =>
        p.driveId !== driveId &&
        (!p.sourceRoundId || !deletedRoundIds.has(p.sourceRoundId)) &&
        (!p.finalRoundId || !deletedRoundIds.has(p.finalRoundId))
    );
    this.set(STORAGE_KEYS.PLACEMENTS, placements);

    // 7. Delete drive record itself
    const drives = this.getDrives().filter((d) => d.id !== driveId);
    this.set(STORAGE_KEYS.DRIVES, drives);

    // Reset revision cursor so subsequent sync pulls fresh authoritative state
    this.resetSyncState();
    this.notifyListeners();
    await this.syncWithBackend().catch(() => {});

    // NOTE: Permanent Student Master DB (students table) remains untouched.
  }
}

export const ironStorage = new IronStorage();
