import { Student, Drive, DriveRound, Application, Batch, BatchStudent, Placement, User } from '../types';

const API_BASE = '/api';

const SESSION_END_CODES = new Set([
  'ACCOUNT_DEACTIVATED',
  'ACCOUNT_DELETED',
  'SESSION_REVOKED',
  'DRIVE_DEACTIVATED',
  'SESSION_EXPIRED',
]);

const REVOKED_ONLY_CODES = new Set([
  'ACCOUNT_DEACTIVATED',
  'ACCOUNT_DELETED',
  'SESSION_REVOKED',
  'DRIVE_DEACTIVATED',
]);

function clearLegacyBrowserSession() {
  try {
    sessionStorage.removeItem('iron_auth_token');
    sessionStorage.removeItem('iron_active_user');
    localStorage.removeItem('iron_auth_token');
    localStorage.removeItem('iron_active_user');
  } catch {
    // ignore storage errors
  }
}

function getAuthHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Requested-With': 'IRON',
  };
}

interface RequestOptions extends RequestInit {
  silentAuthCheck?: boolean;
}

async function request<T>(endpoint: string, options: RequestOptions = {}, retries = 0): Promise<T> {
  const { silentAuthCheck = false, ...fetchOptions } = options;
  const headers = {
    ...getAuthHeaders(),
    ...(fetchOptions.headers || {}),
  };

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...fetchOptions,
      headers,
      credentials: 'include',
    });

    // If server is transiently overloaded or recovering (502/503/504/429) and we have retries left
    if (retries > 0 && [429, 502, 503, 504].includes(response.status)) {
      const retryAfterHeader = response.headers.get('Retry-After');
      const retryAfterMs = retryAfterHeader ? Math.min(3000, Math.max(200, Number(retryAfterHeader) * 1000)) : 0;
      const jitterMs = retryAfterMs || (150 + Math.floor(Math.random() * 200));
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
      return request<T>(endpoint, options, retries - 1);
    }

    const data = await response.json();
    if (!response.ok) {
      const code = String(data.code || '');
      const isRevokedMessage =
        data.error?.toLowerCase().includes('session has ended') ||
        data.error?.toLowerCase().includes('completed or cancelled') ||
        data.error?.toLowerCase().includes('deactivated');
      const shouldDispatchExpiry =
        (response.status === 401 || response.status === 403) &&
        (silentAuthCheck
          ? REVOKED_ONLY_CODES.has(code)
          : SESSION_END_CODES.has(code) || isRevokedMessage);

      if (shouldDispatchExpiry) {
        clearLegacyBrowserSession();
        window.dispatchEvent(
          new CustomEvent('iron:session-expired', {
            detail: {
              message:
                data.error ||
                (code === 'SESSION_EXPIRED'
                  ? 'Your 24-hour session has expired. Please sign in again.'
                  : 'Your session has ended because this drive has been marked as completed or cancelled.'),
            },
          })
        );
      }
      throw new Error(data.error || 'Server error occurred');
    }

    return data as T;
  } catch (err: any) {
    if (retries > 0 && !err.message?.includes('already applied') && !err.message?.includes('not found')) {
      const jitterMs = 120 + Math.floor(Math.random() * 180);
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
      return request<T>(endpoint, options, retries - 1);
    }
    throw err;
  }
}

export const api = {
  // Authentication (24-hour HttpOnly cookie session)
  auth: {
    async login(username: string, password: string): Promise<{ token: string; expiresInSeconds?: number; expiresAt?: number; user: User }> {
      const res = await request<{ token: string; expiresInSeconds?: number; expiresAt?: number; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      clearLegacyBrowserSession();
      api.sync.reset();
      return res;
    },

    async getMe(silent = false): Promise<{ user: User; expiresAt?: number }> {
      return request<{ user: User; expiresAt?: number }>('/auth/me', {
        silentAuthCheck: silent,
      });
    },

    async logout(): Promise<void> {
      clearLegacyBrowserSession();
      try {
        await fetch(`${API_BASE}/auth/logout`, {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'include',
        });
      } catch {
        // Proceed with local state cleanup even if offline
      }
      api.sync.reset();
    },
  },

  // Students
  students: {
    async getAll(search?: string, branch?: string): Promise<Student[]> {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (branch) params.append('branch', branch);
      return request<Student[]>(`/students?${params.toString()}`);
    },

    async getPaginated(options: { search?: string; branch?: string; page?: number; limit?: number } = {}): Promise<{
      items: Student[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }> {
      const params = new URLSearchParams({ paginated: '1' });
      if (options.search) params.append('search', options.search);
      if (options.branch && options.branch !== 'ALL') params.append('branch', options.branch);
      if (options.page) params.append('page', String(options.page));
      if (options.limit) params.append('limit', String(options.limit));
      return request(`/students?${params.toString()}`);
    },

    async getByRollNumber(rollNumber: string): Promise<Student> {
      return request<Student>(`/students/by-roll/${encodeURIComponent(rollNumber)}`);
    },

    async create(student: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>): Promise<Student> {
      return request<Student>('/students', {
        method: 'POST',
        body: JSON.stringify(student),
      });
    },

    async update(id: string, student: Partial<Student>): Promise<Student> {
      return request<Student>(`/students/${id}`, {
        method: 'PUT',
        body: JSON.stringify(student),
      });
    },

    async delete(id: string): Promise<{ success: boolean }> {
      return request<{ success: boolean }>(`/students/${id}`, {
        method: 'DELETE',
      });
    },

    async bulkDelete(ids: string[]): Promise<{ success: boolean; deleted: number }> {
      return request<{ success: boolean; deleted: number }>('/students/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
    },

    async bulkUpdate(
      ids: string[],
      updates: { branch?: string; academicYear?: string; backlogCount?: number; cgpa?: number }
    ): Promise<{ success: boolean; updated: number }> {
      return request<{ success: boolean; updated: number }>('/students/bulk-update', {
        method: 'POST',
        body: JSON.stringify({ ids, updates }),
      });
    },

    async bulkImport(students: Partial<Student>[]): Promise<{ total: number; inserted: number; duplicates?: number; updated?: number; errors: number }> {
      return request('/students/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ students }),
      });
    },
  },

  // Drives
  drives: {
    async getAll(): Promise<Drive[]> {
      return request<Drive[]>('/drives');
    },

    async getById(id: string): Promise<Drive> {
      return request<Drive>(`/drives/${id}`);
    },

    async getCredentials(id: string): Promise<any> {
      return request(`/drives/${id}/credentials`);
    },

    async create(drive: Partial<Drive> & { rounds?: any[] }): Promise<Drive> {
      return request<Drive>('/drives', {
        method: 'POST',
        body: JSON.stringify(drive),
      });
    },

    async update(id: string, drive: Partial<Drive>): Promise<Drive> {
      return request<Drive>(`/drives/${id}`, {
        method: 'PUT',
        body: JSON.stringify(drive),
      });
    },

    async purge(id: string): Promise<{ success: boolean; archiveId: string }> {
      return request(`/drives/${id}/purge`, {
        method: 'DELETE',
      });
    },
  },

  // Rounds
  rounds: {
    async getByDrive(driveId: string): Promise<DriveRound[]> {
      return request<DriveRound[]>(`/rounds/drive/${driveId}`);
    },

    async create(round: Partial<DriveRound>): Promise<DriveRound> {
      return request<DriveRound>('/rounds', {
        method: 'POST',
        body: JSON.stringify(round),
      });
    },

    async delete(id: string): Promise<{ success: boolean }> {
      return request<{ success: boolean }>(`/rounds/${id}`, {
        method: 'DELETE',
      });
    },
  },

  // Applications
  applications: {
    async getByDrive(driveId: string): Promise<Application[]> {
      return request<Application[]>(`/applications/drive/${driveId}`);
    },

    async apply(payload: { driveId: string; rollNumber: string; email?: string; phone?: string }): Promise<{
      success: boolean;
      applicationId: string;
      eligibilityStatus: 'ELIGIBLE' | 'NOT_ELIGIBLE';
      student?: { id: string; rollNumber: string; fullName: string };
      reasons?: any;
    }> {
      return request('/applications/apply', {
        method: 'POST',
        body: JSON.stringify(payload),
      }, 1);
    },

    async override(id: string, reason: string): Promise<{ success: boolean }> {
      return request(`/applications/${id}/override`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    },
  },

  // Batches
  batches: {
    async getCandidates(roundId: string): Promise<any[]> {
      return request(`/rounds/${roundId}/candidates`);
    },

    async getByRound(roundId: string): Promise<Batch[]> {
      return request<Batch[]>(`/batches/round/${roundId}`);
    },

    async create(payload: { id?: string; roundId: string; driveId: string; batchName: string; capacityType: string; capacity: number | null; status?: string }): Promise<Batch> {
      return request<Batch>('/batches', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async delete(id: string): Promise<{ success: boolean }> {
      return request<{ success: boolean }>(`/batches/${id}`, {
        method: 'DELETE',
      });
    },

    async getStudents(batchId: string): Promise<BatchStudent[]> {
      return request<BatchStudent[]>(`/batches/${batchId}/students`);
    },

    async assignStudents(batchId: string, studentIds: string[]): Promise<{ success: boolean; added: number; errors: string[] }> {
      return request(`/batches/${batchId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ studentIds }),
      });
    },

    async removeStudent(batchId: string, studentId: string): Promise<{ success: boolean }> {
      return request(`/batches/${batchId}/remove`, {
        method: 'POST',
        body: JSON.stringify({ studentId }),
      });
    },
  },

  // Evaluations
  evaluations: {
    async evaluateBulk(payload: {
      batchId: string;
      decisions: Array<{ studentId: string; action: 'SELECT' | 'HOLD' | 'NONE' }>;
    }): Promise<{ success: boolean; savedCount: number }> {
      return request('/evaluations/bulk', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async getByBatch(batchId: string): Promise<any[]> {
      return request(`/evaluations/batch/${batchId}`);
    },

    async getRoundResults(roundId: string): Promise<any[]> {
      return request(`/round-results/round/${roundId}`);
    },

    async evaluate(payload: { batchId: string; roundId: string; studentId: string; action: 'SELECT' | 'HOLD' | 'NONE' | 'REJECT'; notes?: string }): Promise<any> {
      return request('/evaluations', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async submitBatch(batchId: string): Promise<{
      success: boolean;
      batchId: string;
      status: 'SUBMITTED';
      selectedCount?: number;
      holdCount?: number;
      rejectedCount?: number;
      placedCount?: number;
    }> {
      return request(`/batches/${batchId}/submit`, {
        method: 'POST',
      });
    },
  },

  // Placements
  placements: {
    async getAll(driveId?: string): Promise<Placement[]> {
      const url = driveId ? `/placements?driveId=${encodeURIComponent(driveId)}` : '/placements';
      return request<Placement[]>(url);
    },
  },

  // Real-Time Sync & Consolidation (Scoped ETag / 304 + in-flight request deduplication)
  sync: {
    lastEtag: '' as string,
    lastStatus: 'idle' as 'idle' | 'ok' | 'not_modified' | 'error',
    inFlight: null as Promise<any> | null,
    reset() {
      this.lastEtag = '';
      this.lastStatus = 'idle';
      this.inFlight = null;
    },
    async getFullState(options?: { includeStudents?: boolean }): Promise<{
      revisions?: Record<string, number>;
      students: Student[];
      drives: Drive[];
      rounds: DriveRound[];
      applications: Application[];
      candidates: any[];
      batches: Batch[];
      batchStudents: BatchStudent[];
      evaluations: any[];
      roundResults: any[];
      placements: Placement[];
    } | null> {
      if (this.inFlight) {
        return this.inFlight;
      }

      const includeStudents = options?.includeStudents !== false;
      const query = includeStudents ? '' : '?includeStudents=0';

      const runner = (async () => {
        try {
          const headers: Record<string, string> = {
            ...(getAuthHeaders() as Record<string, string>),
          };
          if (this.lastEtag && includeStudents) {
            headers['If-None-Match'] = this.lastEtag;
          }

          const res = await fetch(`${API_BASE}/sync${query}`, { headers, credentials: 'include' });
          if (res.status === 304) {
            this.lastStatus = 'not_modified';
            return null;
          }

          const etag = res.headers.get('ETag');
          if (etag && includeStudents) {
            this.lastEtag = etag;
          }

          if (!res.ok) {
            this.lastStatus = 'error';
            return null;
          }

          const data = await res.json();
          this.lastStatus = 'ok';
          return data;
        } catch {
          this.lastStatus = 'error';
          return null;
        } finally {
          this.inFlight = null;
        }
      })();

      this.inFlight = runner;
      return runner;
    },
  },

  // Archives
  archives: {
    async getAll(): Promise<any[]> {
      return request('/archives');
    },
  },

  // Security & TPO Credentials
  security: {
    async changePassword(oldPassword: string, newPassword: string, confirmNewPassword: string): Promise<{ success: boolean; message: string }> {
      return request<{ success: boolean; message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword, newPassword, confirmNewPassword }),
      });
    },

    async getLogs(): Promise<{ logs: Array<{ id: string; user_id: string; username: string; ip_address: string; user_agent: string; status: string; created_at: string }> }> {
      return request<{ logs: Array<{ id: string; user_id: string; username: string; ip_address: string; user_agent: string; status: string; created_at: string }> }>('/security/logs');
    },
  },

  // Standalone PWA Push Notifications (privacy-safe, zero student account)
  notifications: {
    async getConfig(): Promise<{ pushEnabled: boolean; vapidPublicKey: string | null }> {
      return request<{ pushEnabled: boolean; vapidPublicKey: string | null }>('/notifications/config');
    },

    async lookup(rollNumber: string): Promise<{ rollNumber: string; fullName: string; branch: string }> {
      return request<{ rollNumber: string; fullName: string; branch: string }>('/notifications/lookup', {
        method: 'POST',
        body: JSON.stringify({ rollNumber }),
      });
    },

    async register(payload: {
      rollNumber: string;
      subscription: {
        endpoint: string;
        keys: { p256dh: string; auth: string };
      };
    }): Promise<{ success: boolean; rollNumber: string; replacedPreviousDevice?: boolean }> {
      return request<{ success: boolean; rollNumber: string; replacedPreviousDevice?: boolean }>('/notifications/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async unregister(endpoint: string): Promise<{ success: boolean }> {
      return request<{ success: boolean }>('/notifications/unregister', {
        method: 'POST',
        body: JSON.stringify({ endpoint }),
      });
    },

    async getStats(): Promise<{ activeSubscriptions: number; pendingOutbox: number }> {
      return request<{ activeSubscriptions: number; pendingOutbox: number }>('/notifications/stats');
    },

    async sendMaintenance(): Promise<{ success: boolean; alreadySent?: boolean; queued: boolean; eventId: string }> {
      return request<{ success: boolean; alreadySent?: boolean; queued: boolean; eventId: string }>('/notifications/maintenance', {
        method: 'POST',
      });
    },
  },
};

