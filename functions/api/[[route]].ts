// Cloudflare Pages Function: /api/* Edge API Router
// Powered by Cloudflare Workers Runtime & Cloudflare D1 (SQLite)

import { calculateDriveRetentionExpiry, calculateIstApplicationDeadline, getIstCalendarDate } from '../../src/utils/date';
import { generateRecruiterCredentials } from '../../src/utils/credentials';

import {
  chunkArray,
  checkCampusLookupRateLimit,
  SCOPE_PUBLIC,
  SCOPE_STUDENTS,
  SCOPE_TPO,
  driveScope,
  BUMP_SCOPE_SQL,
  uniqueScopes,
  buildScopedEtag,
  normalizeGender,
  normalizeEligibleGender,
  isGenderEligible,
  NOTIFICATION_TEMPLATES,
  formatRoundAdvancedNotification,
  validatePushSubscriptionInput,
} from '../../src/utils/serverHelpers';

interface D1Result<T = any> {
  results: T[];
  success: boolean;
  meta: any;
}

interface D1PreparedStatement {
  bind(...values: any[]): D1PreparedStatement;
  first<T = any>(colName?: string): Promise<T | null>;
  run(): Promise<D1Result>;
  all<T = any>(): Promise<D1Result<T>>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
  exec(query: string): Promise<any>;
}

type PagesFunction<Env = any> = (context: {
  request: Request;
  env: Env;
  params: Record<string, string | string[]>;
  waitUntil: (promise: Promise<any>) => void;
  next: () => Promise<Response>;
  data: Record<string, any>;
}) => Promise<Response>;

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  VAPID_PUBLIC_KEY?: string;
  IRON_NOTIFY?: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
  NOTIFICATIONS_QUEUE?: { send: (message: unknown) => Promise<void> };
}

// Crypto Helpers using Web Crypto API
function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = new Uint8Array(salt.match(/.{1,2}/g)!.map((byte: string) => parseInt(byte, 16)));
  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes as any, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(derivedBits)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  const SESSION_COOKIE_NAME = 'iron_session';
  const SESSION_TTL_SECONDS = 86400; // Strict 24-hour login session

  const dispatchNotificationEvents = (eventIds: string[]) => {
    const uniqueIds = Array.from(new Set(eventIds.filter(Boolean)));
    if (uniqueIds.length === 0) return;
    if (!env.IRON_NOTIFY && !env.NOTIFICATIONS_QUEUE) {
      console.warn('[IRON] Notification dispatch skipped: neither IRON_NOTIFY nor NOTIFICATIONS_QUEUE is bound.');
      return;
    }

    const work = Promise.allSettled(
      uniqueIds.map(async (eventId) => {
        try {
          if (env.IRON_NOTIFY) {
            const resp = await env.IRON_NOTIFY.fetch('https://iron-notify.internal/internal/dispatch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ eventId }),
            });
            if (!resp.ok) {
              console.warn(`[IRON] IRON_NOTIFY dispatch returned HTTP ${resp.status}`);
            }
          } else if (env.NOTIFICATIONS_QUEUE) {
            await env.NOTIFICATIONS_QUEUE.send({ eventId });
          }
        } catch (err: any) {
          console.warn(`[IRON] Notification dispatch error: ${String(err?.message || 'unknown').slice(0, 80)}`);
        }
      })
    );
    context.waitUntil(work);
  };

  const requestOrigin = request.headers.get('Origin');
  const isSameOrigin = Boolean(requestOrigin && requestOrigin === url.origin);
  const corsHeaders: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, If-None-Match, X-Requested-With',
    'Access-Control-Expose-Headers': 'ETag, X-Iron-Revisions, Retry-After',
    'Vary': 'Origin',
    ...(isSameOrigin && requestOrigin
      ? {
          'Access-Control-Allow-Origin': requestOrigin,
          'Access-Control-Allow-Credentials': 'true',
        }
      : {}),
  };

  if (method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const parseCookieValue = (cookieHeader: string | null, name: string): string | null => {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return null;
  };

  const extractSessionToken = (): { token: string | null; source: 'bearer' | 'cookie' | null } => {
    const authHeader = request.headers.get('Authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.substring(7).trim();
      if (bearer) return { token: bearer, source: 'bearer' };
    }
    const cookieToken = parseCookieValue(request.headers.get('Cookie'), SESSION_COOKIE_NAME);
    if (cookieToken) {
      return { token: cookieToken, source: 'cookie' };
    }
    return { token: null, source: null };
  };

  const isCookieCsrfSafe = (source: 'bearer' | 'cookie' | null): boolean => {
    if (source !== 'cookie') return true;
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
    if (request.headers.get('X-Requested-With')) return true;
    const origin = request.headers.get('Origin');
    if (origin) {
      try {
        return new URL(origin).host.toLowerCase() === url.host.toLowerCase();
      } catch {
        return false;
      }
    }
    return false;
  };

  const buildSessionCookieHeader = (token: string): string =>
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`;

  const buildClearSessionCookieHeader = (): string =>
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned`;

  const readRevisions = async (scopeKeys: string[]): Promise<Record<string, number>> => {
    const revisions: Record<string, number> = {};
    if (scopeKeys.length === 0) return revisions;
    try {
      const placeholders = scopeKeys.map(() => '?').join(',');
      const { results } = await env.DB
        .prepare(`SELECT scope_key, revision FROM sync_revisions WHERE scope_key IN (${placeholders})`)
        .bind(...scopeKeys)
        .all<any>();
      for (const row of results || []) {
        revisions[row.scope_key] = Number(row.revision);
      }
    } catch {
      // Graceful fallback if sync_revisions table is not yet initialized
    }
    return revisions;
  };

  const bumpScopeStatements = (scopes: Array<string | null | undefined>) =>
    uniqueScopes(scopes).map((scopeKey) => env.DB.prepare(BUMP_SCOPE_SQL).bind(scopeKey));

  const jsonResponse = (data: any, status = 200, extraHeaders: Record<string, string> = {}) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', ...extraHeaders },
    });
  };

  // Fail closed if JWT_SECRET is not configured (SEC-03)
  const secret = env.JWT_SECRET || '';

  const BRANCH_DEPT_MAP: Record<string, string> = {
    CSE: 'Computer Science & Engineering',
    'CSE-DS': 'CSE (Data Science)',
    'CSE AIML': 'CSE (AI & Machine Learning)',
    'CSE-CS': 'CSE (Cyber Security)',
    CSIT: 'Computer Science & Information Technology',
    ECE: 'Electronics & Communication',
    EEE: 'Electrical & Electronics',
    MECH: 'Mechanical Engineering',
    CIVIL: 'Civil Engineering',
    AERO: 'Aeronautical Engineering',
    MBA: 'Master of Business Administration',
  };

  // Real Web Crypto HMAC-SHA256 JWT Signature Verification (Bearer or 24h HttpOnly Cookie)
  const getAuthStatus = async (): Promise<{
    user: any | null;
    source: 'bearer' | 'cookie' | null;
    errorResponse?: Response;
  }> => {
    if (!secret) {
      return {
        user: null,
        source: null,
        errorResponse: jsonResponse({ error: 'Server authentication configuration error: JWT_SECRET is not configured' }, 500),
      };
    }

    const { token, source } = extractSessionToken();
    if (!token) {
      return {
        user: null,
        source: null,
        errorResponse: jsonResponse({ error: 'Unauthorized: Authentication token is missing or invalid' }, 401),
      };
    }

    const clearIfCookie: Record<string, string> = source === 'cookie' ? { 'Set-Cookie': buildClearSessionCookieHeader() } : {};
    const parts = token.split('.');
    if (parts.length !== 3) {
      return {
        user: null,
        source,
        errorResponse: jsonResponse({ error: 'Session expired or token invalid', code: 'SESSION_EXPIRED' }, 401, clearIfCookie),
      };
    }
    const [headerB64, payloadB64, sigB64] = parts;

    try {
      const enc = new TextEncoder();
      const data = enc.encode(`${headerB64}.${payloadB64}`);
      const sigBin = atob(sigB64.replace(/-/g, '+').replace(/_/g, '/'));
      const sigBytes = new Uint8Array(sigBin.length);
      for (let i = 0; i < sigBin.length; i++) {
        sigBytes[i] = sigBin.charCodeAt(i);
      }

      const key = await crypto.subtle.importKey(
        'raw',
        enc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify']
      );

      const isValid = await crypto.subtle.verify('HMAC', key, sigBytes, data);
      if (!isValid) {
        return {
          user: null,
          source,
          errorResponse: jsonResponse({ error: 'Session expired or token invalid', code: 'SESSION_EXPIRED' }, 401, clearIfCookie),
        };
      }

      const payload = JSON.parse(atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/')));
      if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
        return {
          user: null,
          source,
          errorResponse: jsonResponse({ error: 'Your 24-hour session has expired. Please sign in again.', code: 'SESSION_EXPIRED' }, 401, clearIfCookie),
        };
      }

      const dbUser = await env.DB.prepare('SELECT is_active, token_version, role, drive_id FROM users WHERE id = ?').bind(payload.sub).first<any>();
      if (!dbUser) {
        return {
          user: null,
          source,
          errorResponse: jsonResponse(
            { error: 'Your session has ended because this account or drive archive has been removed.', code: 'ACCOUNT_DELETED' },
            401,
            clearIfCookie
          ),
        };
      }
      if (dbUser.is_active === 0) {
        return {
          user: null,
          source,
          errorResponse: jsonResponse(
            { error: 'Your session has ended because this drive has been marked as completed or cancelled.', code: 'ACCOUNT_DEACTIVATED' },
            401,
            clearIfCookie
          ),
        };
      }
      const dbVersion = Number(dbUser.token_version || 1);
      const tokenVersion = Number(payload.tokenVersion || 1);
      if (tokenVersion < dbVersion) {
        return {
          user: null,
          source,
          errorResponse: jsonResponse(
            { error: 'Your session has ended because this drive was updated or your password changed. Please sign in again.', code: 'SESSION_REVOKED' },
            401,
            clearIfCookie
          ),
        };
      }

      const checkRole = payload.role || dbUser.role;
      const checkDriveId = payload.driveId || dbUser.drive_id;
      if ((checkRole === 'HR' || checkRole === 'COORDINATOR') && checkDriveId) {
        const drive = await env.DB.prepare('SELECT status FROM drives WHERE id = ?').bind(checkDriveId).first<any>();
        if (!drive) {
          return {
            user: null,
            source,
            errorResponse: jsonResponse(
              { error: 'Your session has ended because this drive archive has been deleted.', code: 'ACCOUNT_DELETED' },
              401,
              clearIfCookie
            ),
          };
        }
        if (drive.status === 'COMPLETED' || drive.status === 'CANCELLED') {
          return {
            user: null,
            source,
            errorResponse: jsonResponse(
              {
                error: `Your session has ended because this drive has been marked as ${drive.status.toLowerCase()}. Access for HR and Coordinators is deactivated.`,
                code: 'DRIVE_DEACTIVATED',
                driveStatus: drive.status,
              },
              401,
              clearIfCookie
            ),
          };
        }
      }

      return { user: payload, source };
    } catch {
      return {
        user: null,
        source,
        errorResponse: jsonResponse({ error: 'Session expired or token invalid', code: 'SESSION_EXPIRED' }, 401, clearIfCookie),
      };
    }
  };

  const getAuthUser = async (): Promise<any | null> => {
    const status = await getAuthStatus();
    return status.user;
  };

  const requireAuth = async (allowedRoles?: string[], targetDriveId?: string): Promise<{ user: any; error?: Response }> => {
    const status = await getAuthStatus();
    if (!status.user) {
      return { user: null, error: status.errorResponse || jsonResponse({ error: 'Unauthorized' }, 401) };
    }
    if (!isCookieCsrfSafe(status.source)) {
      return { user: null, error: jsonResponse({ error: 'Cross-site request rejected' }, 403) };
    }
    const user = status.user;
    if (allowedRoles && !allowedRoles.includes(user.role)) {
      return { user: null, error: jsonResponse({ error: `Forbidden: Role ${user.role} is not permitted for this operation` }, 403) };
    }
    if (user.role !== 'TPO' && targetDriveId && user.driveId && user.driveId !== targetDriveId) {
      return { user: null, error: jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403) };
    }
    return { user };
  };

  try {
    // Health check
    if (path === '/api/health') {
      return jsonResponse({ status: 'ok', platform: 'cloudflare-pages-d1', timestamp: new Date().toISOString() });
    }

    // 0. Unified Real-Time Single-Request Sync: GET /api/sync (Public Visitors & Authenticated Users with ETag / 304)
    if (path === '/api/sync' && method === 'GET') {
      const currentUser = await getAuthUser();
      const isTpo = currentUser?.role === 'TPO';
      const isStaff = Boolean(currentUser && ['TPO', 'COORDINATOR', 'HR'].includes(currentUser.role));
      const staffDriveId = !isTpo && currentUser?.driveId ? currentUser.driveId : undefined;
      const includeStudents = url.searchParams.get('includeStudents') !== '0';

      const scopeKeys = isTpo
        ? [SCOPE_TPO]
        : staffDriveId
        ? [SCOPE_PUBLIC, driveScope(staffDriveId)]
        : [SCOPE_PUBLIC];

      const revisions = await readRevisions(scopeKeys);
      const hasAllRevisions = scopeKeys.every((k) => Number.isFinite(revisions[k]));
      const roleKey = isTpo ? 'tpo' : staffDriveId ? `staff_${staffDriveId}` : 'pub';
      const etag = hasAllRevisions
        ? buildScopedEtag(roleKey, revisions, scopeKeys)
        : `W/"sync_uncached_${roleKey}_${Date.now()}"`;
      const revisionsHeader = scopeKeys.map((k) => `${k}:${revisions[k] ?? 0}`).join(',');

      const ifNoneMatch = request.headers.get('If-None-Match');
      if (ifNoneMatch && ifNoneMatch === etag) {
        return new Response(null, {
          status: 304,
          headers: {
            ...corsHeaders,
            ETag: etag,
            'X-Iron-Revisions': revisionsHeader,
            'Cache-Control': 'private, no-cache',
          },
        });
      }

      const [
        studentsRes,
        drivesRes,
        roundsRes,
        appsRes,
        candsRes,
        batchesRes,
        batchStudentsRes,
        evalsRes,
        roundResultsRes,
        placementsRes,
      ] = await Promise.all([
        isTpo && includeStudents
          ? env.DB.prepare('SELECT * FROM students ORDER BY roll_number ASC').all()
          : staffDriveId && includeStudents
          ? env.DB.prepare('SELECT DISTINCT s.* FROM students s JOIN applications a ON s.id = a.student_id WHERE a.drive_id = ? ORDER BY s.roll_number ASC').bind(staffDriveId).all()
          : Promise.resolve({ results: [] }),
        env.DB.prepare(
          isTpo
            ? `SELECT d.*, 
                      c.coordinator_username, c.plain_coordinator_password, 
                      c.hr_username, c.plain_hr_password 
               FROM drives d 
               LEFT JOIN drive_credentials c ON d.id = c.drive_id 
               ORDER BY d.drive_date DESC`
            : staffDriveId
            ? `SELECT * FROM drives WHERE id = ? OR status != 'DRAFT' ORDER BY drive_date DESC`
            : `SELECT * FROM drives WHERE status != 'DRAFT' ORDER BY drive_date DESC`
        ).bind(...(isTpo ? [] : staffDriveId ? [staffDriveId] : [])).all(),
        isTpo
          ? env.DB.prepare('SELECT * FROM rounds ORDER BY round_number ASC').all()
          : staffDriveId
          ? env.DB.prepare('SELECT * FROM rounds WHERE drive_id = ? ORDER BY round_number ASC').bind(staffDriveId).all()
          : env.DB.prepare("SELECT r.* FROM rounds r JOIN drives d ON r.drive_id = d.id WHERE d.status != 'DRAFT' ORDER BY r.round_number ASC").all(),
        isTpo
          ? env.DB.prepare('SELECT * FROM applications ORDER BY applied_at DESC').all()
          : staffDriveId
          ? env.DB.prepare('SELECT * FROM applications WHERE drive_id = ? ORDER BY applied_at DESC').bind(staffDriveId).all()
          : Promise.resolve({ results: [] }),
        isTpo
          ? env.DB.prepare('SELECT * FROM round_candidates').all()
          : staffDriveId
          ? env.DB.prepare('SELECT * FROM round_candidates WHERE drive_id = ?').bind(staffDriveId).all()
          : Promise.resolve({ results: [] }),
        isTpo
          ? env.DB.prepare('SELECT * FROM batches ORDER BY created_at ASC').all()
          : staffDriveId
          ? env.DB.prepare('SELECT * FROM batches WHERE drive_id = ? ORDER BY created_at ASC').bind(staffDriveId).all()
          : Promise.resolve({ results: [] }),
        isTpo
          ? env.DB.prepare('SELECT * FROM batch_students').all()
          : staffDriveId
          ? env.DB.prepare('SELECT bs.* FROM batch_students bs JOIN batches b ON bs.batch_id = b.id WHERE b.drive_id = ?').bind(staffDriveId).all()
          : Promise.resolve({ results: [] }),
        isTpo
          ? env.DB.prepare('SELECT * FROM evaluations').all()
          : staffDriveId
          ? env.DB.prepare('SELECT e.* FROM evaluations e JOIN batches b ON e.batch_id = b.id WHERE b.drive_id = ?').bind(staffDriveId).all()
          : Promise.resolve({ results: [] }),
        isTpo
          ? env.DB.prepare('SELECT * FROM round_results').all()
          : staffDriveId
          ? env.DB.prepare('SELECT * FROM round_results WHERE drive_id = ?').bind(staffDriveId).all()
          : Promise.resolve({ results: [] }),
        isTpo
          ? env.DB.prepare('SELECT * FROM placements WHERE drive_id IN (SELECT id FROM drives) ORDER BY placed_at DESC').all()
          : staffDriveId
          ? env.DB.prepare('SELECT * FROM placements WHERE drive_id = ? AND drive_id IN (SELECT id FROM drives) ORDER BY placed_at DESC').bind(staffDriveId).all()
          : env.DB.prepare('SELECT * FROM placements WHERE drive_id IN (SELECT id FROM drives) ORDER BY placed_at DESC').all(),
      ]);

      return jsonResponse({
        revisions,
        students: (studentsRes.results || []).map((s: any) => ({
          id: s.id,
          rollNumber: s.roll_number,
          fullName: s.full_name,
          email: s.email,
          phone: s.phone,
          college: s.college || 'Institute of Engineering & Technology',
          branch: s.branch,
          department: s.department || BRANCH_DEPT_MAP[s.branch] || 'Engineering',
          academicYear: s.academic_year || '2023-2027',
          cgpa: s.cgpa,
          backlogCount: s.active_backlogs ?? 0,
          activeBacklogs: s.active_backlogs ?? 0,
          historyOfBacklogs: s.history_of_backlogs ?? 0,
          gender: normalizeGender(s.gender),
          isActive: Boolean(s.is_active ?? 1),
          createdAt: s.created_at,
          updatedAt: s.updated_at,
        })),
        drives: (drivesRes.results || []).map((d: any) => {
          let branches: string[] = [];
          try {
            branches = typeof d.eligible_branches === 'string' ? JSON.parse(d.eligible_branches) : d.eligible_branches || [];
          } catch {
            branches = ['CSE', 'IT', 'ECE'];
          }

          const credentials = isTpo && d.coordinator_username ? {
            coordinatorUsername: d.coordinator_username,
            coordinatorPassword: d.plain_coordinator_password,
            hrUsername: d.hr_username,
            hrPassword: d.plain_hr_password,
          } : {
            coordinatorUsername: '',
            coordinatorPassword: '',
            hrUsername: '',
            hrPassword: '',
          };

          return {
            id: d.id,
            companyName: d.company_name,
            jobRole: d.job_role,
            package: d.package,
            jobDescription: d.job_description,
            eligibilityCriteria: d.eligibility_criteria,
            minimumCgpa: d.minimum_cgpa,
            backlogRule: d.backlog_rule,
            eligibleBranches: branches,
            eligibleGender: normalizeEligibleGender(d.eligible_gender),
            driveDate: d.drive_date,
            driveTime: d.drive_time,
            location: d.location,
            applicationDeadline: d.application_deadline,
            status: d.status,
            retentionExpiresAt: calculateDriveRetentionExpiry(d.drive_date, d.retention_expires_at),
            createdAt: d.created_at,
            updatedAt: d.updated_at,
            credentials,
          };
        }),
        rounds: (roundsRes.results || []).map((r: any) => ({
          id: r.id,
          driveId: r.drive_id,
          roundNumber: r.round_number,
          roundName: r.round_name,
          roundType: r.round_type,
          description: r.description,
          status: r.status,
          isFinalRound: Boolean(r.is_final_round),
          createdAt: r.created_at,
        })),
        applications: isStaff ? (appsRes.results || []).map((a: any) => ({
          id: a.id,
          driveId: a.drive_id,
          studentId: a.student_id,
          applicationEmail: a.application_email,
          applicationPhone: a.application_phone,
          eligibilityStatus: a.eligibility_status,
          eligibilityOverride: Boolean(a.eligibility_override),
          overrideReason: a.override_reason,
          overrideBy: a.override_by,
          overrideAt: a.override_at,
          appliedAt: a.applied_at,
          status: a.status || 'APPLIED',
        })) : [],
        candidates: isStaff ? (candsRes.results || []).map((c: any) => ({
          id: c.id,
          driveId: c.drive_id,
          roundId: c.round_id,
          studentId: c.student_id,
          applicationId: c.application_id,
          entryStatus: c.entry_status,
          sourceRoundId: c.source_round_id,
          createdAt: c.created_at,
        })) : [],
        batches: isStaff ? (batchesRes.results || []).map((b: any) => ({
          id: b.id,
          roundId: b.round_id,
          driveId: b.drive_id,
          batchName: b.batch_name,
          capacityType: b.capacity_type,
          capacity: b.capacity,
          status: b.status,
          createdBy: b.created_by,
          createdAt: b.created_at,
          submittedAt: b.submitted_at,
          submittedBy: b.submitted_by,
        })) : [],
        batchStudents: isStaff ? (batchStudentsRes.results || []).map((bs: any) => ({
          id: bs.id,
          batchId: bs.batch_id,
          roundId: bs.round_id,
          driveId: bs.drive_id,
          studentId: bs.student_id,
          assignedAt: bs.assigned_at,
        })) : [],
        evaluations: isStaff ? (evalsRes.results || []).map((e: any) => ({
          id: e.id,
          batchId: e.batch_id,
          roundId: e.round_id,
          studentId: e.student_id,
          action: e.action,
          notes: e.notes,
          evaluatedAt: e.evaluated_at,
          evaluatedBy: e.evaluated_by,
        })) : [],
        roundResults: isStaff ? (roundResultsRes.results || []).map((rr: any) => ({
          id: rr.id,
          roundId: rr.round_id,
          driveId: rr.drive_id,
          batchId: rr.batch_id,
          studentId: rr.student_id,
          result: rr.result,
          notes: rr.notes,
          finalizedAt: rr.finalized_at,
          createdAt: rr.finalized_at || rr.created_at || new Date().toISOString(),
          finalizedBy: rr.finalized_by,
        })) : [],
        placements: (placementsRes.results || []).map((p: any) => ({
          id: p.id,
          driveId: p.drive_id,
          studentId: p.student_id,
          rollNumber: p.roll_number,
          studentName: p.student_name,
          branch: p.branch,
          companyName: p.company_name,
          jobRole: p.job_role,
          package: p.package,
          placedAt: p.placed_at,
          selectedAt: p.placed_at,
          sourceRoundId: p.source_round_id,
          finalRoundId: p.source_round_id,
        })),
      }, 200, { ETag: etag, 'X-Iron-Revisions': revisionsHeader, 'Cache-Control': 'private, no-cache' });
    }

    // 1. Auth: /api/auth/login
    if (path === '/api/auth/login' && method === 'POST') {
      if (!secret) {
        return jsonResponse({ error: 'Server authentication configuration error: JWT_SECRET is not configured' }, 500);
      }
      const body = (await request.json()) as any;
      const { username, password } = body;
      const cleanUsername = String(username || '').trim();
      const cleanPassword = String(password || '').trim();

      let user = await env.DB.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').bind(cleanUsername).first<any>();

      if (!user) {
        // Check coordinator credentials
        const coordCred = await env.DB.prepare('SELECT * FROM drive_credentials WHERE LOWER(coordinator_username) = LOWER(?)').bind(cleanUsername).first<any>();
        if (coordCred) {
          const drive = await env.DB.prepare('SELECT * FROM drives WHERE id = ?').bind(coordCred.drive_id).first<any>();
          const compName = drive?.company_name || 'Campus Drive';
          const salt = coordCred.coordinator_salt || generateSalt();
          const hash = coordCred.coordinator_password_hash || (await hashPassword(coordCred.plain_coordinator_password, salt));
          user = {
            id: `usr_${coordCred.coordinator_username}`,
            username: coordCred.coordinator_username,
            password_hash: hash,
            salt: salt,
            role: 'COORDINATOR',
            drive_id: coordCred.drive_id,
            company_name: compName,
            full_name: `Student Coordinator (${compName})`,
            plain_pass: coordCred.plain_coordinator_password,
          };
          await env.DB.prepare(
            `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(user.id, user.username, user.password_hash, user.salt, user.role, user.drive_id, user.company_name, user.full_name).run();
        } else {
          // Check HR credentials
          const hrCred = await env.DB.prepare('SELECT * FROM drive_credentials WHERE LOWER(hr_username) = LOWER(?)').bind(cleanUsername).first<any>();
          if (hrCred) {
            const drive = await env.DB.prepare('SELECT * FROM drives WHERE id = ?').bind(hrCred.drive_id).first<any>();
            const compName = drive?.company_name || 'Campus Drive';
            const salt = hrCred.hr_salt || generateSalt();
            const hash = hrCred.hr_password_hash || (await hashPassword(hrCred.plain_hr_password, salt));
            user = {
              id: `usr_${hrCred.hr_username}`,
              username: hrCred.hr_username,
              password_hash: hash,
              salt: salt,
              role: 'HR',
              drive_id: hrCred.drive_id,
              company_name: compName,
              full_name: `Talent Acquisition Partner (${compName})`,
              plain_pass: hrCred.plain_hr_password,
            };
            await env.DB.prepare(
              `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            ).bind(user.id, user.username, user.password_hash, user.salt, user.role, user.drive_id, user.company_name, user.full_name).run();
          }
        }
      }

      if (!user) {
        return jsonResponse({ error: 'Invalid username or password' }, 401);
      }

      // Password verification using Web Crypto PBKDF2
      let isValid = false;
      if (user.salt && user.password_hash) {
        const computedHash = await hashPassword(cleanPassword, user.salt);
        isValid = computedHash === user.password_hash;
      }
      if (!isValid && user.plain_pass && cleanPassword === user.plain_pass) {
        isValid = true;
      }

      // Check drive credentials fallback
      if (!isValid && (user.role === 'COORDINATOR' || user.role === 'HR')) {
        const cred = await env.DB.prepare('SELECT * FROM drive_credentials WHERE drive_id = ?').bind(user.drive_id).first<any>();
        if (cred) {
          if (user.role === 'COORDINATOR' && cred.plain_coordinator_password === cleanPassword) {
            isValid = true;
          } else if (user.role === 'HR' && cred.plain_hr_password === cleanPassword) {
            isValid = true;
          }
        }
      }

      if (!isValid) {
        return jsonResponse({ error: 'Invalid username or password' }, 401);
      }

      // Check if HR or Coordinator account is associated with a completed or cancelled drive
      if (user.role === 'COORDINATOR' || user.role === 'HR') {
        const driveId = user.drive_id;
        if (driveId) {
          const drive = await env.DB.prepare('SELECT status, company_name FROM drives WHERE id = ?').bind(driveId).first<any>();
          if (drive && (drive.status === 'COMPLETED' || drive.status === 'CANCELLED')) {
            return jsonResponse({
              error: `This drive has been marked as ${drive.status.toLowerCase()}. Access for HR and Coordinators is currently deactivated.`,
              code: 'DRIVE_DEACTIVATED',
              driveStatus: drive.status,
            }, 403);
          }
        }
        if (user.is_active === 0) {
          return jsonResponse({
            error: 'This drive has been marked as completed or cancelled. Access for HR and Coordinators is currently deactivated.',
            code: 'ACCOUNT_DEACTIVATED',
          }, 403);
        }
      }

      // Create strict 24-hour JWT + HttpOnly persistent session cookie
      const iat = Math.floor(Date.now() / 1000);
      const exp = iat + SESSION_TTL_SECONDS;
      const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      const payloadObj = {
        sub: user.id,
        username: user.username,
        role: user.role,
        driveId: user.drive_id,
        companyName: user.company_name,
        fullName: user.full_name,
        tokenVersion: Number(user.token_version || 1),
        iat,
        exp,
      };
      const payload = btoa(JSON.stringify(payloadObj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${payload}`));
      const signature = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      const token = `${header}.${payload}.${signature}`;

      return jsonResponse(
        {
          token,
          expiresInSeconds: SESSION_TTL_SECONDS,
          expiresAt: exp * 1000,
          user: {
            id: user.id,
            username: user.username,
            role: user.role,
            driveId: user.drive_id,
            companyName: user.company_name,
            fullName: user.full_name,
            isActive: true,
            iat,
            exp,
          },
        },
        200,
        { 'Set-Cookie': buildSessionCookieHeader(token), 'Cache-Control': 'no-store, private' }
      );
    }

    // Auth logout: POST /api/auth/logout
    if (path === '/api/auth/logout' && method === 'POST') {
      return jsonResponse(
        { success: true },
        200,
        { 'Set-Cookie': buildClearSessionCookieHeader(), 'Cache-Control': 'no-store, private' }
      );
    }

    // Auth check: /api/auth/me
    if (path === '/api/auth/me' && method === 'GET') {
      const status = await getAuthStatus();
      if (!status.user) {
        return status.errorResponse || jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const u = status.user;
      return jsonResponse(
        {
          expiresAt: u.exp * 1000,
          user: {
            id: u.sub,
            username: u.username,
            role: u.role,
            driveId: u.driveId || undefined,
            companyName: u.companyName || undefined,
            fullName: u.fullName,
            isActive: true,
            iat: u.iat,
            exp: u.exp,
          },
        },
        200,
        { 'Cache-Control': 'no-store, private' }
      );
    }

    // POST /api/auth/change-password (TPO Only)
    if (path === '/api/auth/change-password' && method === 'POST') {
      const { user: authUser, error } = await requireAuth(['TPO']);
      if (error) return error;

      const body: any = await request.json().catch(() => ({}));
      const { oldPassword, newPassword, confirmNewPassword } = body;

      if (!oldPassword || !newPassword || !confirmNewPassword) {
        return jsonResponse({ error: 'Current password, new password, and confirmation are all required.' }, 400);
      }

      const cleanOld = String(oldPassword).trim();
      const cleanNew = String(newPassword).trim();
      const cleanConfirm = String(confirmNewPassword).trim();

      if (cleanNew !== cleanConfirm) {
        return jsonResponse({ error: 'New password and confirmation do not match.' }, 400);
      }

      if (cleanOld === cleanNew) {
        return jsonResponse({ error: 'New password must be different from current password.' }, 400);
      }

      if (cleanNew.length < 8) {
        return jsonResponse({ error: 'New password must be at least 8 characters in length.' }, 400);
      }
      if (!/[a-zA-Z]/.test(cleanNew)) {
        return jsonResponse({ error: 'New password must contain at least one letter.' }, 400);
      }
      if (!/[0-9]/.test(cleanNew)) {
        return jsonResponse({ error: 'New password must contain at least one number.' }, 400);
      }
      if (!/[^a-zA-Z0-9]/.test(cleanNew)) {
        return jsonResponse({ error: 'New password must contain at least one special symbol.' }, 400);
      }

      const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(authUser.sub).first<any>();
      if (!user) {
        return jsonResponse({ error: 'User account not found.' }, 404);
      }

      let isCurrentValid = false;
      if (user.salt && user.password_hash) {
        const computedHash = await hashPassword(cleanOld, user.salt);
        isCurrentValid = computedHash === user.password_hash;
      }
      if (!isCurrentValid && user.plain_pass && cleanOld === user.plain_pass) {
        isCurrentValid = true;
      }

      if (!isCurrentValid) {
        return jsonResponse({ error: 'Current password is incorrect.' }, 400);
      }

      const newSalt = generateSalt();
      const newHash = await hashPassword(cleanNew, newSalt);

      await env.DB.prepare(
        `UPDATE users
         SET password_hash = ?, salt = ?, token_version = token_version + 1
         WHERE id = ?`
      ).bind(newHash, newSalt, user.id).run();

      const logId = `pwd_log_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for') || '127.0.0.1';
      const userAgent = request.headers.get('user-agent') || 'IRON Cloudflare Client';

      await env.DB.prepare(
        `INSERT INTO password_change_logs (id, user_id, username, ip_address, user_agent, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'SUCCESS', datetime('now'))`
      ).bind(logId, user.id, user.username, ip, userAgent).run();

      return jsonResponse(
        {
          success: true,
          message: 'Password changed successfully. All active sessions have been invalidated. Please sign in again with your new credentials.',
        },
        200,
        { 'Set-Cookie': buildClearSessionCookieHeader(), 'Cache-Control': 'no-store, private' }
      );
    }

    // GET /api/security/logs (TPO Only)
    if (path === '/api/security/logs' && method === 'GET') {
      const { user: authUser, error } = await requireAuth(['TPO']);
      if (error) return error;

      const result = await env.DB.prepare(
        'SELECT id, user_id, username, ip_address, user_agent, status, created_at FROM password_change_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50'
      ).bind(authUser.sub).all<any>();

      return jsonResponse({ logs: result.results || [] });
    }

    // 2. Drives: GET /api/drives
    if (path === '/api/drives' && method === 'GET') {
      const authUser = await getAuthUser();
      const isTpo = authUser?.role === 'TPO';

      const { results } = await env.DB.prepare(
        isTpo
          ? `SELECT d.*, 
                    c.coordinator_username, c.plain_coordinator_password, 
                    c.hr_username, c.plain_hr_password 
             FROM drives d 
             LEFT JOIN drive_credentials c ON d.id = c.drive_id 
             ORDER BY d.drive_date DESC`
          : `SELECT * FROM drives WHERE status != 'DRAFT' ORDER BY drive_date DESC`
      ).all();

      const mapped = results.map((d: any) => {
        let branches: string[] = [];
        try {
          branches = typeof d.eligible_branches === 'string' ? JSON.parse(d.eligible_branches) : d.eligible_branches || [];
        } catch {
          branches = ['CSE', 'IT', 'ECE'];
        }

        const credentials = isTpo && d.coordinator_username ? {
          coordinatorUsername: d.coordinator_username,
          coordinatorPassword: d.plain_coordinator_password,
          hrUsername: d.hr_username,
          hrPassword: d.plain_hr_password,
        } : {
          coordinatorUsername: '',
          coordinatorPassword: '',
          hrUsername: '',
          hrPassword: '',
        };

        return {
          id: d.id,
          companyName: d.company_name,
          jobRole: d.job_role,
          package: d.package,
          jobDescription: d.job_description,
          eligibilityCriteria: d.eligibility_criteria,
          minimumCgpa: d.minimum_cgpa,
          backlogRule: d.backlog_rule,
          eligibleBranches: branches,
          eligibleGender: normalizeEligibleGender(d.eligible_gender),
          driveDate: d.drive_date,
          driveTime: d.drive_time,
          location: d.location,
          applicationDeadline: d.application_deadline,
          status: d.status,
          retentionExpiresAt: calculateDriveRetentionExpiry(d.drive_date, d.retention_expires_at),
          createdAt: d.created_at,
          updatedAt: d.updated_at,
          credentials,
        };
      });

      return jsonResponse(mapped, 200, {
        'Cache-Control': isTpo ? 'private, no-cache' : 'public, max-age=15, stale-while-revalidate=30',
      });
    }

    // Create Drive: POST /api/drives
    if (path === '/api/drives' && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const d = (await request.json()) as any;
      const driveDate = d.driveDate || getIstCalendarDate();
      const applicationDeadline = calculateIstApplicationDeadline(driveDate);
      const retentionExpiresAt = calculateDriveRetentionExpiry(driveDate);

      const driveId = d.id || `drv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const companySlug = (d.companyName || 'drive').toLowerCase().replace(/[^a-z0-9]/g, '');

      const driveStatus = d.status || 'UPCOMING';
      const driveStatements: D1PreparedStatement[] = [
        env.DB.prepare(
          `INSERT INTO drives
           (id, company_name, job_role, package, job_description, eligibility_criteria, minimum_cgpa, backlog_rule, eligible_branches, eligible_gender, drive_date, drive_time, location, application_deadline, status, retention_expires_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
        ).bind(
          driveId,
          d.companyName || 'Untitled Company',
          d.jobRole || 'Graduate Engineer Trainee',
          d.package || '₹6.0 LPA',
          d.jobDescription || '',
          d.eligibilityCriteria || '',
          Number(d.minimumCgpa) || 7.0,
          d.backlogRule === 'NOT_APPLICABLE' || d.backlogRule === -1
            ? 'NOT_APPLICABLE'
            : Number.isFinite(Number(d.backlogRule))
            ? Number(d.backlogRule)
            : 0,
          JSON.stringify(d.eligibleBranches || ['CSE', 'IT', 'ECE']),
          normalizeEligibleGender(d.eligibleGender),
          driveDate,
          d.driveTime || '09:00',
          d.location || 'Campus Auditorium',
          applicationDeadline,
          driveStatus,
          retentionExpiresAt
        ),
      ];

      // Recruiter credentials
      const defaultCreds = generateRecruiterCredentials(d.companyName || 'drive', driveId);
      const coordUser = d.credentials?.coordinatorUsername || defaultCreds.coordinatorUsername;
      const coordPass = d.credentials?.coordinatorPassword || defaultCreds.coordinatorPassword;
      const hrUser = d.credentials?.hrUsername || defaultCreds.hrUsername;
      const hrPass = d.credentials?.hrPassword || defaultCreds.hrPassword;

      const coordSalt = generateSalt();
      const coordHash = await hashPassword(coordPass, coordSalt);
      const hrSalt = generateSalt();
      const hrHash = await hashPassword(hrPass, hrSalt);

      driveStatements.push(
        env.DB.prepare(
          `INSERT INTO drive_credentials
           (id, drive_id, coordinator_username, coordinator_password_hash, coordinator_salt, hr_username, hr_password_hash, hr_salt, plain_coordinator_password, plain_hr_password)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(`cred_${driveId}`, driveId, coordUser, coordHash, coordSalt, hrUser, hrHash, hrSalt, coordPass, hrPass),
        env.DB.prepare(
          `INSERT INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(username) DO UPDATE SET
             password_hash = excluded.password_hash,
             salt = excluded.salt,
             role = excluded.role,
             drive_id = excluded.drive_id,
             company_name = excluded.company_name,
             full_name = excluded.full_name`
        ).bind(`usr_${coordUser}`, coordUser, coordHash, coordSalt, 'COORDINATOR', driveId, d.companyName, `Coordinator (${d.companyName})`),
        env.DB.prepare(
          `INSERT INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(username) DO UPDATE SET
             password_hash = excluded.password_hash,
             salt = excluded.salt,
             role = excluded.role,
             drive_id = excluded.drive_id,
             company_name = excluded.company_name,
             full_name = excluded.full_name`
        ).bind(`usr_${hrUser}`, hrUser, hrHash, hrSalt, 'HR', driveId, d.companyName, `HR (${d.companyName})`)
      );

      // Create Rounds (custom or standard 3 rounds)
      const customRounds = Array.isArray(d.rounds) && d.rounds.length > 0 ? d.rounds : null;
      if (customRounds) {
        for (let i = 0; i < customRounds.length; i++) {
          const rnd = customRounds[i];
          const rId = rnd.id || `rnd_${driveId}_${i + 1}`;
          driveStatements.push(
            env.DB.prepare(
              `INSERT OR REPLACE INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            ).bind(
              rId,
              driveId,
              i + 1,
              rnd.roundName,
              rnd.roundType || 'Technical',
              rnd.description || '',
              rnd.status || 'UPCOMING',
              rnd.isFinalRound ? 1 : 0
            )
          );
        }
      } else {
        driveStatements.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
             VALUES (?, ?, 1, 'Round 1: Screening & Aptitude', 'Aptitude', 'Screening assessment', 'UPCOMING', 0, datetime('now'))`
          ).bind(`rnd_${driveId}_1`, driveId),
          env.DB.prepare(
            `INSERT OR REPLACE INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
             VALUES (?, ?, 2, 'Round 2: Technical Interview', 'Technical', 'Technical evaluation', 'UPCOMING', 0, datetime('now'))`
          ).bind(`rnd_${driveId}_2`, driveId),
          env.DB.prepare(
            `INSERT OR REPLACE INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
             VALUES (?, ?, 3, 'Round 3: Final HR Interview', 'HR', 'Final HR round', 'UPCOMING', 1, datetime('now'))`
          ).bind(`rnd_${driveId}_3`, driveId)
        );
      }

      const createdOutboxIds: string[] = [];
      if (driveStatus !== 'DRAFT') {
        const outboxId = `ntf_dn_${driveId}`;
        createdOutboxIds.push(outboxId);
        driveStatements.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO notification_outbox
             (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
             VALUES (?, ?, NULL, 'DRIVE_NEW', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
          ).bind(
            outboxId,
            `drive_new:${driveId}`,
            NOTIFICATION_TEMPLATES.DRIVE_NEW.title,
            NOTIFICATION_TEMPLATES.DRIVE_NEW.message
          )
        );
      }

      driveStatements.push(
        ...bumpScopeStatements([SCOPE_TPO, driveScope(driveId), driveStatus !== 'DRAFT' ? SCOPE_PUBLIC : null])
      );
      await env.DB.batch(driveStatements);
      dispatchNotificationEvents(createdOutboxIds);

      return jsonResponse({
        id: driveId,
        ...d,
        applicationDeadline,
        retentionExpiresAt,
        status: driveStatus,
        credentials: {
          coordinatorUsername: coordUser,
          coordinatorPassword: coordPass,
          hrUsername: hrUser,
          hrPassword: hrPass,
        }
      }, 201);
    }

    // Single Drive: GET /api/drives/:id, PUT /api/drives/:id, DELETE /api/drives/:id/purge
    const driveMatch = path.match(/^\/api\/drives\/([a-zA-Z0-9_-]+)$/);
    if (driveMatch && method === 'GET') {
      const d = await env.DB.prepare('SELECT * FROM drives WHERE id = ?').bind(driveMatch[1]).first<any>();
      if (!d) return jsonResponse({ error: 'Drive not found' }, 404);
      if (d.status === 'DRAFT') {
        const authUser = await getAuthUser();
        if (authUser?.role !== 'TPO') {
          return jsonResponse({ error: 'Drive not found' }, 404);
        }
      }
      return jsonResponse({
        id: d.id,
        companyName: d.company_name,
        jobRole: d.job_role,
        package: d.package,
        jobDescription: d.job_description,
        eligibilityCriteria: d.eligibility_criteria,
        minimumCgpa: d.minimum_cgpa,
        backlogRule: d.backlog_rule,
        eligibleBranches: JSON.parse(d.eligible_branches || '[]'),
        eligibleGender: normalizeEligibleGender(d.eligible_gender),
        driveDate: d.drive_date,
        driveTime: d.drive_time,
        location: d.location,
        applicationDeadline: d.application_deadline,
        status: d.status,
        retentionExpiresAt: calculateDriveRetentionExpiry(d.drive_date, d.retention_expires_at),
        createdAt: d.created_at,
        updatedAt: d.updated_at,
      }, 200, {
        'Cache-Control': d.status === 'DRAFT' ? 'private, no-cache' : 'public, max-age=15, stale-while-revalidate=30',
      });
    }

    if (driveMatch && method === 'PUT') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const driveId = driveMatch[1];
      const d = (await request.json()) as any;

      const existingDrive = await env.DB.prepare('SELECT * FROM drives WHERE id = ?').bind(driveId).first<any>();
      if (!existingDrive) return jsonResponse({ error: 'Drive not found' }, 404);

      const companyName = d.companyName ?? existingDrive.company_name ?? 'Untitled Drive';
      const jobRole = d.jobRole ?? existingDrive.job_role ?? 'Engineer';
      const pkg = d.package ?? existingDrive.package ?? '₹6.0 LPA';
      const jobDescription = d.jobDescription ?? existingDrive.job_description ?? '';
      const eligibilityCriteria = d.eligibilityCriteria ?? existingDrive.eligibility_criteria ?? '';
      const minimumCgpa = d.minimumCgpa !== undefined ? Number(d.minimumCgpa) : (existingDrive.minimum_cgpa ?? 7.0);
      const backlogRule = d.backlogRule !== undefined ? (d.backlogRule === 'NOT_APPLICABLE' ? 'NOT_APPLICABLE' : Number(d.backlogRule)) : (existingDrive.backlog_rule ?? 0);
      const eligibleBranches = d.eligibleBranches ? JSON.stringify(d.eligibleBranches) : (existingDrive.eligible_branches ?? '["CSE","IT","ECE"]');
      const eligibleGender = d.eligibleGender !== undefined ? normalizeEligibleGender(d.eligibleGender) : normalizeEligibleGender(existingDrive.eligible_gender);
      const driveDate = d.driveDate ?? existingDrive.drive_date ?? getIstCalendarDate();
      const applicationDeadline = d.applicationDeadline ?? calculateIstApplicationDeadline(driveDate);
      const retentionExpiresAt = calculateDriveRetentionExpiry(driveDate);
      const driveTime = d.driveTime ?? existingDrive.drive_time ?? '09:00';
      const location = d.location ?? existingDrive.location ?? 'Auditorium';
      const status = d.status ?? existingDrive.status ?? 'UPCOMING';

      const updateStatements: D1PreparedStatement[] = [
        env.DB.prepare(
          `UPDATE drives
           SET company_name = ?,
               job_role = ?,
               package = ?,
               job_description = ?,
               eligibility_criteria = ?,
               minimum_cgpa = ?,
               backlog_rule = ?,
               eligible_branches = ?,
               eligible_gender = ?,
               drive_date = ?,
               drive_time = ?,
               location = ?,
               application_deadline = ?,
               retention_expires_at = ?,
               status = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).bind(
          companyName,
          jobRole,
          pkg,
          jobDescription,
          eligibilityCriteria,
          minimumCgpa,
          backlogRule,
          eligibleBranches,
          eligibleGender,
          driveDate,
          driveTime,
          location,
          applicationDeadline,
          retentionExpiresAt,
          status,
          driveId
        ),
      ];

      // Ensure recruiter user accounts exist in users table
      const cred = await env.DB.prepare('SELECT * FROM drive_credentials WHERE drive_id = ?').bind(driveId).first<any>();
      if (cred) {
        if (cred.coordinator_username) {
          updateStatements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            ).bind(
              `usr_${cred.coordinator_username}`,
              cred.coordinator_username,
              cred.coordinator_password_hash || '',
              cred.coordinator_salt || '',
              'COORDINATOR',
              driveId,
              companyName,
              `Coordinator (${companyName})`
            )
          );
        }
        if (cred.hr_username) {
          updateStatements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            ).bind(
              `usr_${cred.hr_username}`,
              cred.hr_username,
              cred.hr_password_hash || '',
              cred.hr_salt || '',
              'HR',
              driveId,
              companyName,
              `HR (${companyName})`
            )
          );
        }
      }

      // Dynamic credential invalidation and session termination upon drive status changes
      if (status === 'COMPLETED' || status === 'CANCELLED') {
        updateStatements.push(
          env.DB.prepare(
            `UPDATE users
             SET is_active = 0,
                 token_version = COALESCE(token_version, 1) + 1
             WHERE drive_id = ? AND role IN ('HR', 'COORDINATOR')`
          ).bind(driveId)
        );
      } else if (status === 'ONGOING' || status === 'UPCOMING') {
        updateStatements.push(
          env.DB.prepare(
            `UPDATE users
             SET is_active = 1
             WHERE drive_id = ? AND role IN ('HR', 'COORDINATOR')`
          ).bind(driveId)
        );
      }

      const publishedOutboxIds: string[] = [];
      if (existingDrive.status === 'DRAFT' && status !== 'DRAFT' && status !== 'CANCELLED' && status !== 'COMPLETED') {
        const outboxId = `ntf_dn_${driveId}`;
        publishedOutboxIds.push(outboxId);
        updateStatements.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO notification_outbox
             (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
             VALUES (?, ?, NULL, 'DRIVE_NEW', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
          ).bind(
            outboxId,
            `drive_new:${driveId}`,
            NOTIFICATION_TEMPLATES.DRIVE_NEW.title,
            NOTIFICATION_TEMPLATES.DRIVE_NEW.message
          )
        );
      }

      const touchesPublic = status !== 'DRAFT' || existingDrive.status !== 'DRAFT';
      updateStatements.push(
        ...bumpScopeStatements([SCOPE_TPO, driveScope(driveId), touchesPublic ? SCOPE_PUBLIC : null])
      );
      await env.DB.batch(updateStatements);
      dispatchNotificationEvents(publishedOutboxIds);

      return jsonResponse({
        id: driveId,
        companyName,
        jobRole,
        package: pkg,
        jobDescription,
        eligibilityCriteria,
        minimumCgpa,
        backlogRule,
        eligibleBranches: typeof eligibleBranches === 'string' ? JSON.parse(eligibleBranches) : eligibleBranches,
        eligibleGender,
        driveDate,
        driveTime,
        location,
        retentionExpiresAt,
        status,
      });
    }

    // Archives list: GET /api/archives (TPO Only - parity with Express)
    if (path === '/api/archives' && method === 'GET') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;
      const { results } = await env.DB.prepare('SELECT * FROM drive_archives ORDER BY archived_at DESC').all();
      return jsonResponse(results || []);
    }

    // Purge Drive: DELETE /api/drives/:id/purge (Atomic & clean wipe preserving Student Master DB + archive log)
    const purgeMatch = path.match(/^\/api\/drives\/([a-zA-Z0-9_-]+)\/purge$/);
    if (purgeMatch && method === 'DELETE') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const driveId = purgeMatch[1];
      const drive = await env.DB.prepare('SELECT * FROM drives WHERE id = ?').bind(driveId).first<any>();
      if (!drive) return jsonResponse({ error: 'Drive not found' }, 404);

      const archiveId = `arch_${Date.now()}`;
      const purgeStatements = [
        env.DB.prepare(
          `INSERT INTO drive_archives (id, drive_id, company_name, drive_date, archive_filename, archived_at, archived_by, metadata_json)
           VALUES (?, ?, ?, ?, ?, datetime('now'), ?, ?)`
        ).bind(
          archiveId,
          driveId,
          drive.company_name,
          drive.drive_date,
          `IRON_ARCHIVE_${String(drive.company_name || 'drive').replace(/[^a-zA-Z0-9]/g, '_')}_${drive.drive_date}.zip`,
          auth.user?.username || 'TPO',
          JSON.stringify(drive)
        ),
        env.DB.prepare('DELETE FROM placements WHERE drive_id = ? OR source_round_id IN (SELECT id FROM rounds WHERE drive_id = ?)').bind(driveId, driveId),
        env.DB.prepare('DELETE FROM evaluations WHERE round_id IN (SELECT id FROM rounds WHERE drive_id = ?) OR batch_id IN (SELECT id FROM batches WHERE drive_id = ?)').bind(driveId, driveId),
        env.DB.prepare('DELETE FROM round_results WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?) OR batch_id IN (SELECT id FROM batches WHERE drive_id = ?)').bind(driveId, driveId, driveId),
        env.DB.prepare('DELETE FROM batch_students WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?) OR batch_id IN (SELECT id FROM batches WHERE drive_id = ?)').bind(driveId, driveId, driveId),
        env.DB.prepare('DELETE FROM batches WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?)').bind(driveId, driveId),
        env.DB.prepare('DELETE FROM round_candidates WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?)').bind(driveId, driveId),
        env.DB.prepare('DELETE FROM applications WHERE drive_id = ?').bind(driveId),
        env.DB.prepare('DELETE FROM rounds WHERE drive_id = ?').bind(driveId),
        env.DB.prepare('DELETE FROM drive_credentials WHERE drive_id = ?').bind(driveId),
        env.DB.prepare('DELETE FROM password_change_logs WHERE user_id IN (SELECT id FROM users WHERE drive_id = ?)').bind(driveId),
        env.DB.prepare('DELETE FROM users WHERE drive_id = ?').bind(driveId),
        env.DB.prepare('DELETE FROM drives WHERE id = ?').bind(driveId),
        ...bumpScopeStatements([SCOPE_PUBLIC, SCOPE_TPO, driveScope(driveId)]),
      ];
      await env.DB.batch(purgeStatements);
      return jsonResponse({ success: true, archiveId });
    }

    // Drive credentials: /api/drives/:id/credentials
    const credMatch = path.match(/^\/api\/drives\/([a-zA-Z0-9_-]+)\/credentials$/);
    if (credMatch && method === 'GET') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const cred = await env.DB.prepare('SELECT * FROM drive_credentials WHERE drive_id = ?').bind(credMatch[1]).first<any>();
      if (!cred) return jsonResponse({ error: 'Credentials not found' }, 404);
      return jsonResponse({
        coordinatorUsername: cred.coordinator_username,
        coordinatorPassword: cred.plain_coordinator_password,
        hrUsername: cred.hr_username,
        hrPassword: cred.plain_hr_password,
      });
    }

    // 3. Students: /api/students
    const studentByRollMatch = path.match(/^\/api\/students\/by-roll\/([a-zA-Z0-9_%-]+)$/);
    if (studentByRollMatch && method === 'GET') {
      const cleanRoll = decodeURIComponent(studentByRollMatch[1]).trim().toUpperCase();
      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
      const limitCheck = checkCampusLookupRateLimit(clientIp, cleanRoll);
      if (!limitCheck.allowed) {
        return jsonResponse(
          { error: limitCheck.reason || 'Rate limit exceeded. Please try again shortly.' },
          429,
          { 'Retry-After': String(limitCheck.retryAfterSec || 30), 'Cache-Control': 'no-store, private' }
        );
      }

      const s = await env.DB.prepare('SELECT * FROM students WHERE UPPER(roll_number) = ?').bind(cleanRoll).first<any>();
      if (!s) {
        return jsonResponse(
          { error: `Roll number ${cleanRoll} is not found in Student Master DB` },
          404,
          { 'Cache-Control': 'no-store, private' }
        );
      }
      return jsonResponse({
        id: s.id,
        rollNumber: s.roll_number,
        fullName: s.full_name,
        email: s.email,
        // Phone number is sensitive and strictly withheld from public lookup response (SEC-05)
        branch: s.branch,
        college: s.college || 'Institute of Engineering & Technology',
        department: s.department || s.branch,
        academicYear: s.academic_year || '2023-2027',
        cgpa: s.cgpa,
        activeBacklogs: s.active_backlogs ?? 0,
        historyOfBacklogs: s.history_of_backlogs ?? 0,
        backlogCount: s.active_backlogs ?? 0,
        gender: s.gender,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
      }, 200, {
        'Cache-Control': 'no-store, private',
      });
    }

    if (path === '/api/students' && method === 'GET') {
      const auth = await requireAuth(['TPO', 'COORDINATOR', 'HR']);
      if (auth.error) return auth.error;

      const search = (url.searchParams.get('search') || '').trim();
      const branch = (url.searchParams.get('branch') || '').trim();
      const isPaginated = url.searchParams.get('paginated') === '1';
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
      const requestedLimit = parseInt(url.searchParams.get('limit') || (isPaginated ? '50' : '2000'), 10) || (isPaginated ? 50 : 2000);
      const limit = Math.min(isPaginated ? 500 : 10000, Math.max(1, requestedLimit));
      const offset = (page - 1) * limit;

      let whereSql = ' WHERE 1=1';
      const params: any[] = [];
      if (search) {
        whereSql += ' AND (roll_number LIKE ? OR full_name LIKE ? OR email LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      if (branch && branch !== 'ALL') {
        whereSql += ' AND branch = ?';
        params.push(branch);
      }

      const mapStudent = (s: any) => ({
        id: s.id,
        rollNumber: s.roll_number,
        fullName: s.full_name,
        email: s.email,
        phone: s.phone,
        branch: s.branch,
        college: s.college || 'Institute of Engineering & Technology',
        department: s.department || BRANCH_DEPT_MAP[s.branch] || s.branch,
        academicYear: s.academic_year || '2023-2027',
        cgpa: s.cgpa,
        activeBacklogs: s.active_backlogs ?? 0,
        historyOfBacklogs: s.history_of_backlogs ?? 0,
        backlogCount: s.active_backlogs ?? 0,
        gender: s.gender,
        isActive: Boolean(s.is_active ?? 1),
        createdAt: s.created_at,
        updatedAt: s.updated_at,
      });

      if (isPaginated) {
        const [countRow, dataRes] = await Promise.all([
          env.DB.prepare(`SELECT COUNT(*) as total FROM students${whereSql}`).bind(...params).first<any>(),
          env.DB.prepare(`SELECT * FROM students${whereSql} ORDER BY roll_number ASC LIMIT ? OFFSET ?`).bind(...params, limit, offset).all(),
        ]);
        const total = Number(countRow?.total || 0);
        return jsonResponse({
          items: (dataRes.results || []).map(mapStudent),
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        });
      }

      const { results } = await env.DB
        .prepare(`SELECT * FROM students${whereSql} ORDER BY roll_number ASC LIMIT ? OFFSET ?`)
        .bind(...params, limit, offset)
        .all();
      return jsonResponse((results || []).map(mapStudent));
    }

    // Create Student: POST /api/students
    if (path === '/api/students' && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const s = (await request.json()) as any;
      const cleanRoll = (s.rollNumber || s.roll_number || '').trim().toUpperCase();

      if (!cleanRoll || !s.fullName) {
        return jsonResponse({ error: 'Roll number and full name are required' }, 400);
      }

      const existing = await env.DB.prepare('SELECT id FROM students WHERE UPPER(roll_number) = ?').bind(cleanRoll).first();
      if (existing) {
        return jsonResponse({ error: `Roll number ${cleanRoll} is already registered` }, 409);
      }

      const id = s.id || `std_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO students (id, roll_number, full_name, email, phone, college, branch, department, academic_year, cgpa, active_backlogs, history_of_backlogs, gender, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
        ).bind(
          id,
          cleanRoll,
          s.fullName,
          s.email || `${cleanRoll.toLowerCase()}@college.edu`,
          s.phone || '',
          s.college || 'Institute of Engineering & Technology',
          s.branch || 'CSE',
          s.department || BRANCH_DEPT_MAP[s.branch] || s.branch || 'Engineering',
          s.academicYear || s.academic_year || '2023-2027',
          Number(s.cgpa ?? 0),
          Number(s.activeBacklogs ?? s.backlogCount ?? s.active_backlogs ?? 0),
          Number(s.historyOfBacklogs || s.history_of_backlogs) || 0,
          normalizeGender(s.gender)
        ),
        ...bumpScopeStatements([SCOPE_STUDENTS, SCOPE_TPO]),
      ]);

      return jsonResponse({ id, rollNumber: cleanRoll, ...s }, 201);
    }

    // Update Student: PUT /api/students/:id
    const studentMatch = path.match(/^\/api\/students\/([a-zA-Z0-9_-]+)$/);
    if (studentMatch && method === 'PUT') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const id = studentMatch[1];
      const s = (await request.json()) as any;
      const cleanRoll = (s.rollNumber || s.roll_number || '').trim().toUpperCase();

      await env.DB.batch([
        env.DB.prepare(
          `UPDATE students
           SET roll_number = ?, full_name = ?, email = ?, phone = ?, college = ?, branch = ?, department = ?, academic_year = ?, cgpa = ?, active_backlogs = ?, history_of_backlogs = ?, gender = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).bind(
          cleanRoll,
          s.fullName,
          s.email,
          s.phone,
          s.college,
          s.branch,
          s.department || BRANCH_DEPT_MAP[s.branch] || s.branch || 'Engineering',
          s.academicYear ?? s.academic_year ?? '2023-2027',
          Number(s.cgpa ?? 0),
          Number(s.activeBacklogs ?? s.backlogCount ?? s.active_backlogs ?? 0),
          Number(s.historyOfBacklogs ?? s.history_of_backlogs ?? 0),
          normalizeGender(s.gender),
          id
        ),
        ...bumpScopeStatements([SCOPE_STUDENTS, SCOPE_TPO]),
      ]);

      return jsonResponse({ id, ...s });
    }

    // Delete Student: DELETE /api/students/:id
    if (studentMatch && method === 'DELETE') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const id = studentMatch[1];
      await env.DB.batch([
        env.DB.prepare('DELETE FROM students WHERE id = ?').bind(id),
        ...bumpScopeStatements([SCOPE_STUDENTS, SCOPE_TPO]),
      ]);
      return jsonResponse({ success: true });
    }

    // Bulk Delete Students: POST /api/students/bulk-delete (Chunked D1-safe batch delete)
    if (path === '/api/students/bulk-delete' && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const body = (await request.json()) as any;
      const rawIds = body?.ids;
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        return jsonResponse({ error: 'Expected a non-empty ids array.' }, 400);
      }

      const ids = Array.from(
        new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean))
      );
      if (ids.length === 0) {
        return jsonResponse({ error: 'No valid student IDs provided.' }, 400);
      }

      const statements: D1PreparedStatement[] = [];
      for (const chunk of chunkArray(ids, 85)) {
        const placeholders = chunk.map(() => '?').join(',');
        statements.push(
          env.DB.prepare(`DELETE FROM students WHERE id IN (${placeholders})`).bind(...chunk)
        );
      }
      statements.push(...bumpScopeStatements([SCOPE_STUDENTS, SCOPE_TPO, SCOPE_PUBLIC]));

      await env.DB.batch(statements);
      return jsonResponse({ success: true, deleted: ids.length });
    }

    // Bulk Update Students: POST /api/students/bulk-update (Chunked update of allowed fields)
    if (path === '/api/students/bulk-update' && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const body = (await request.json()) as any;
      const rawIds = body?.ids;
      const updates = body?.updates;
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        return jsonResponse({ error: 'Expected a non-empty ids array.' }, 400);
      }
      if (!updates || typeof updates !== 'object') {
        return jsonResponse({ error: 'Expected an updates object.' }, 400);
      }

      const ids = Array.from(
        new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean))
      );
      if (ids.length === 0) {
        return jsonResponse({ error: 'No valid student IDs provided.' }, 400);
      }

      const setClauses: string[] = [];
      const setValues: any[] = [];

      if (updates.branch !== undefined && String(updates.branch).trim() !== '') {
        const cleanBranch = String(updates.branch).trim().toUpperCase();
        const dept = BRANCH_DEPT_MAP[cleanBranch] || cleanBranch;
        setClauses.push('branch = ?', 'department = ?');
        setValues.push(cleanBranch, dept);
      }
      if (updates.academicYear !== undefined && String(updates.academicYear).trim() !== '') {
        setClauses.push('academic_year = ?');
        setValues.push(String(updates.academicYear).trim());
      }
      if (updates.backlogCount !== undefined) {
        const bl = Number(updates.backlogCount);
        if (!Number.isInteger(bl) || bl < 0 || bl > 50) {
          return jsonResponse({ error: 'Backlogs must be a whole number between 0 and 50.' }, 400);
        }
        setClauses.push('active_backlogs = ?');
        setValues.push(bl);
      }
      if (updates.cgpa !== undefined) {
        const cgpa = Number(updates.cgpa);
        if (!Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10) {
          return jsonResponse({ error: 'CGPA must be between 0 and 10.' }, 400);
        }
        setClauses.push('cgpa = ?');
        setValues.push(cgpa);
      }

      if (setClauses.length === 0) {
        return jsonResponse({ error: 'Select at least one field to update.' }, 400);
      }

      setClauses.push("updated_at = datetime('now')");
      const statements: D1PreparedStatement[] = [];
      const maxIdsPerChunk = Math.max(1, 85 - setValues.length);
      for (const chunk of chunkArray(ids, maxIdsPerChunk)) {
        const placeholders = chunk.map(() => '?').join(',');
        statements.push(
          env.DB.prepare(`UPDATE students SET ${setClauses.join(', ')} WHERE id IN (${placeholders})`).bind(
            ...setValues,
            ...chunk
          )
        );
      }
      statements.push(...bumpScopeStatements([SCOPE_STUDENTS, SCOPE_TPO]));

      await env.DB.batch(statements);
      return jsonResponse({ success: true, updated: ids.length });
    }

    // Bulk Import Students: POST /api/students/bulk-import (Chunked D1-safe lookup & batched writes)
    if (path === '/api/students/bulk-import' && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;
      const { students: rawStudents } = (await request.json()) as any;
      if (!Array.isArray(rawStudents)) {
        return jsonResponse({ error: 'Expected students array' }, 400);
      }

      const validRows: Array<{ roll: string; data: any }> = [];
      let errors = 0;
      const seenRolls = new Set<string>();
      for (const s of rawStudents) {
        const cleanRoll = (s.rollNumber || s.roll_number || '').trim().toUpperCase();
        if (!cleanRoll || !s.fullName) {
          errors++;
          continue;
        }
        if (!seenRolls.has(cleanRoll)) {
          seenRolls.add(cleanRoll);
          validRows.push({ roll: cleanRoll, data: s });
        }
      }

      const existingMap = new Map<string, string>();
      for (const rollChunk of chunkArray(validRows.map((r) => r.roll))) {
        const placeholders = rollChunk.map(() => '?').join(',');
        const { results } = await env.DB
          .prepare(`SELECT id, UPPER(roll_number) as roll_key FROM students WHERE UPPER(roll_number) IN (${placeholders})`)
          .bind(...rollChunk)
          .all<any>();
        for (const row of results || []) {
          existingMap.set(row.roll_key, row.id);
        }
      }

      let inserted = 0;
      let updated = 0;
      const writeStatements: D1PreparedStatement[] = [];

      for (const { roll: cleanRoll, data: s } of validRows) {
        const values = [
          s.fullName || s.full_name,
          s.email || `${cleanRoll.toLowerCase()}@college.edu`,
          s.phone ?? '',
          s.college || 'Institute of Engineering & Technology',
          String(s.branch || 'CSE').trim().toUpperCase(),
          s.department || BRANCH_DEPT_MAP[String(s.branch || '').trim().toUpperCase()] || s.branch || 'Engineering',
          s.academicYear ?? s.academic_year ?? '2023-2027',
          Number(s.cgpa ?? 0),
          Number(s.backlogCount ?? s.activeBacklogs ?? s.active_backlogs ?? 0),
          Number(s.historyOfBacklogs ?? s.history_of_backlogs ?? 0),
          normalizeGender(s.gender),
        ];
        const existingId = existingMap.get(cleanRoll);
        if (existingId) {
          writeStatements.push(
            env.DB.prepare(
              `UPDATE students
               SET roll_number = ?, full_name = ?, email = ?, phone = ?, college = ?, branch = ?,
                   department = ?, academic_year = ?, cgpa = ?, active_backlogs = ?,
                   history_of_backlogs = ?, gender = ?, updated_at = datetime('now')
               WHERE id = ?`
            ).bind(cleanRoll, ...values, existingId)
          );
          updated++;
        } else {
          const id = s.id || `std_${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${inserted}`;
          writeStatements.push(
            env.DB.prepare(
              `INSERT INTO students
               (id, roll_number, full_name, email, phone, college, branch, department, academic_year,
                cgpa, active_backlogs, history_of_backlogs, gender, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
            ).bind(id, cleanRoll, ...values)
          );
          inserted++;
        }
      }

      for (const stmtChunk of chunkArray(writeStatements, 80)) {
        await env.DB.batch(stmtChunk);
      }
      if (writeStatements.length > 0) {
        await env.DB.batch(bumpScopeStatements([SCOPE_STUDENTS, SCOPE_TPO]));
      }

      return jsonResponse({ total: rawStudents.length, inserted, updated, errors });
    }

    // 4. Placements: /api/placements
    if (path === '/api/placements' && method === 'GET') {
      const driveId = url.searchParams.get('driveId');
      let sql = 'SELECT * FROM placements WHERE drive_id IN (SELECT id FROM drives)';
      const params: any[] = [];
      if (driveId) {
        sql += ' AND drive_id = ?';
        params.push(driveId);
      }
      sql += ' ORDER BY placed_at DESC';
      const { results } = await env.DB.prepare(sql).bind(...params).all();
      const mapped = results.map((p: any) => ({
        id: p.id,
        driveId: p.drive_id,
        studentId: p.student_id,
        rollNumber: p.roll_number,
        studentName: p.student_name,
        branch: p.branch,
        companyName: p.company_name,
        jobRole: p.job_role,
        package: p.package,
        placedAt: p.placed_at,
        sourceRoundId: p.source_round_id,
      }));
      return jsonResponse(mapped, 200, {
        'Cache-Control': 'public, max-age=15, stale-while-revalidate=30',
      });
    }

    // 5. Rounds: GET /api/rounds/drive/:driveId, POST /api/rounds, DELETE /api/rounds/:id
    const roundsMatch = path.match(/^\/api\/rounds\/drive\/([a-zA-Z0-9_-]+)$/);
    if (roundsMatch && method === 'GET') {
      const drive = await env.DB.prepare('SELECT status FROM drives WHERE id = ?').bind(roundsMatch[1]).first<any>();
      const { results } = await env.DB.prepare('SELECT * FROM rounds WHERE drive_id = ? ORDER BY round_number ASC').bind(roundsMatch[1]).all();
      const mapped = results.map((r: any) => ({
        id: r.id,
        driveId: r.drive_id,
        roundNumber: r.round_number,
        roundName: r.round_name,
        roundType: r.round_type,
        description: r.description,
        status: r.status,
        isFinalRound: Boolean(r.is_final_round),
        createdAt: r.created_at,
      }));
      return jsonResponse(mapped, 200, {
        'Cache-Control': drive && drive.status !== 'DRAFT' ? 'public, max-age=15, stale-while-revalidate=30' : 'private, no-cache',
      });
    }

    if (path === '/api/rounds' && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;
      const r = (await request.json()) as any;
      if (!r.driveId) return jsonResponse({ error: 'driveId is required' }, 400);

      const roundId = r.id || `rnd_${r.driveId}_${Date.now()}`;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR REPLACE INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
        ).bind(
          roundId,
          r.driveId,
          r.roundNumber || 1,
          r.roundName || `Round ${r.roundNumber || 1}`,
          r.roundType || 'Technical',
          r.description || '',
          r.status || 'UPCOMING',
          r.isFinalRound ? 1 : 0
        ),
        ...bumpScopeStatements([driveScope(r.driveId), SCOPE_TPO, SCOPE_PUBLIC]),
      ]);

      return jsonResponse({ id: roundId, ...r }, 201);
    }

    const deleteRoundMatch = path.match(/^\/api\/rounds\/([a-zA-Z0-9_-]+)$/);
    if (deleteRoundMatch && method === 'DELETE') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;
      const roundId = deleteRoundMatch[1];
      const round = await env.DB.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
      await env.DB.batch([
        env.DB.prepare('DELETE FROM rounds WHERE id = ?').bind(roundId),
        env.DB.prepare('DELETE FROM batches WHERE round_id = ?').bind(roundId),
        env.DB.prepare('DELETE FROM round_candidates WHERE round_id = ?').bind(roundId),
        ...bumpScopeStatements([round?.drive_id ? driveScope(round.drive_id) : null, SCOPE_TPO, SCOPE_PUBLIC]),
      ]);
      return jsonResponse({ success: true });
    }

    // 6. Applications: GET /api/applications/drive/:driveId
    const appsMatch = path.match(/^\/api\/applications\/drive\/([a-zA-Z0-9_-]+)$/);
    if (appsMatch && method === 'GET') {
      const driveId = appsMatch[1];
      const auth = await requireAuth(['TPO', 'COORDINATOR', 'HR'], driveId);
      if (auth.error) return auth.error;

      const { results } = await env.DB.prepare('SELECT * FROM applications WHERE drive_id = ? ORDER BY applied_at DESC').bind(driveId).all();
      const mapped = results.map((a: any) => ({
        id: a.id,
        driveId: a.drive_id,
        studentId: a.student_id,
        applicationEmail: a.application_email,
        applicationPhone: a.application_phone,
        eligibilityStatus: a.eligibility_status,
        eligibilityOverride: Boolean(a.eligibility_override),
        overrideReason: a.override_reason,
        overrideBy: a.override_by,
        overrideAt: a.override_at,
        appliedAt: a.applied_at,
        status: a.status || 'APPLIED',
      }));
      return jsonResponse(mapped);
    }

    // 7. Student apply: /api/applications/apply (Atomic & 1000-Concurrent-Safe)
    if (path === '/api/applications/apply' && method === 'POST') {
      const { driveId, rollNumber, email, phone } = (await request.json()) as any;
      const cleanRoll = (rollNumber || '').trim().toUpperCase();

      if (!driveId || !cleanRoll) {
        return jsonResponse({ error: 'Drive ID and Roll Number are required' }, 400);
      }

      // Single consolidated read query using index-backed covering lookup
      const row = await env.DB.prepare(
        `SELECT 
           d.id as drive_id, d.company_name, d.application_deadline, d.minimum_cgpa, d.backlog_rule, d.eligible_branches, d.eligible_gender, d.status as drive_status,
           s.id as student_id, s.roll_number, s.full_name, s.email as student_email, s.phone as student_phone, s.branch as student_branch, s.cgpa as student_cgpa, s.active_backlogs as student_backlogs, s.gender as student_gender,
           a.id as existing_app_id,
           r.id as round1_id
         FROM drives d
         LEFT JOIN students s ON UPPER(s.roll_number) = UPPER(?)
         LEFT JOIN applications a ON a.drive_id = d.id AND a.student_id = s.id
         LEFT JOIN rounds r ON r.drive_id = d.id AND r.round_number = 1
         WHERE d.id = ?
         LIMIT 1`
      ).bind(cleanRoll, driveId).first<any>();

      if (!row || !row.drive_id) {
        return jsonResponse({ error: 'Drive not found' }, 404);
      }

      if (row.drive_status === 'CANCELLED' || row.drive_status === 'COMPLETED') {
        return jsonResponse({ error: `This drive is ${row.drive_status.toLowerCase()} and is no longer accepting applications.` }, 403);
      }

      // Strict deadline check
      const deadline = new Date(row.application_deadline);
      if (new Date() >= deadline) {
        return jsonResponse({ error: 'Applications are closed for this drive (application deadline has passed).' }, 403);
      }

      if (!row.student_id) {
        return jsonResponse({ error: `Roll number ${cleanRoll} is not found in Student Master DB. Please contact the TPO office.` }, 404);
      }

      if (row.existing_app_id) {
        return jsonResponse({ error: `Student ${cleanRoll} has already applied to this drive. Duplicate applications are prohibited.` }, 409);
      }

      // Calculate eligibility
      let branches: string[] = [];
      try {
        branches = JSON.parse(row.eligible_branches || '[]');
      } catch {
        branches = ['CSE', 'IT', 'ECE'];
      }

      const branchEligible = branches.some((b: string) => b.trim().toUpperCase() === (row.student_branch || '').trim().toUpperCase());
      const cgpaEligible = Number(row.student_cgpa) >= Number(row.minimum_cgpa);
      const backlogOk =
        row.backlog_rule === 'NOT_APPLICABLE' ||
        row.backlog_rule === 'Not applicable' ||
        row.backlog_rule === -1 ||
        row.backlog_rule === null ||
        row.backlog_rule === undefined ||
        Number(row.student_backlogs) <= Number(row.backlog_rule);

      const genderEligible = isGenderEligible(row.eligible_gender, row.student_gender);
      const isEligible = branchEligible && cgpaEligible && backlogOk && genderEligible;

      const appId = `app_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const appEmail = email || row.student_email || `${cleanRoll.toLowerCase()}@college.edu`;
      const appPhone = phone || row.student_phone || '';

      const insertApp = env.DB.prepare(
        `INSERT INTO applications (id, drive_id, student_id, application_email, application_phone, eligibility_status, eligibility_override, applied_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'))`
      ).bind(appId, driveId, row.student_id, appEmail, appPhone, isEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE');

      const batchStatements = [insertApp];

      if (isEligible && row.round1_id) {
        const insertCand = env.DB.prepare(
          `INSERT OR IGNORE INTO round_candidates (id, drive_id, round_id, student_id, application_id, entry_status, created_at)
           VALUES (?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))`
        ).bind(`cand_${row.round1_id}_${row.student_id}`, driveId, row.round1_id, row.student_id, appId);
        batchStatements.push(insertCand);
      }

      batchStatements.push(...bumpScopeStatements([driveScope(driveId), SCOPE_TPO]));

      let batchSuccess = false;
      let lastBatchError: any = null;

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await env.DB.batch(batchStatements);
          batchSuccess = true;
          break;
        } catch (err: any) {
          lastBatchError = err;
          const msg = (err.message || '').toLowerCase();
          if (msg.includes('unique') || msg.includes('constraint') || msg.includes('applications.drive_id')) {
            return jsonResponse({ error: `Student ${cleanRoll} has already applied to this drive.` }, 409);
          }
          if (attempt < 3 && (msg.includes('locked') || msg.includes('busy') || msg.includes('d1_error') || msg.includes('timeout') || msg.includes('rate'))) {
            const jitterMs = 30 + Math.floor(Math.random() * 70) * attempt;
            await new Promise((resolve) => setTimeout(resolve, jitterMs));
            continue;
          }
          break;
        }
      }

      if (!batchSuccess) {
        return jsonResponse({ error: lastBatchError?.message || 'Database busy. Please tap submit once more.' }, 500);
      }

      return jsonResponse({
        success: true,
        applicationId: appId,
        eligibilityStatus: isEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE',
        student: {
          id: row.student_id,
          rollNumber: row.roll_number,
          fullName: row.full_name,
        }
      }, 201);
    }

    // Override application eligibility: POST /api/applications/:id/override (TPO Only)
    const overrideMatch = path.match(/^\/api\/applications\/([a-zA-Z0-9_-]+)\/override$/);
    if (overrideMatch && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const appId = overrideMatch[1];
      const body = (await request.json().catch(() => ({}))) as any;
      const reason = String(body?.reason || '').trim();
      if (!reason) {
        return jsonResponse({ error: 'Reason is required for TPO eligibility override' }, 400);
      }

      const app = await env.DB.prepare('SELECT * FROM applications WHERE id = ?').bind(appId).first<any>();
      if (!app) return jsonResponse({ error: 'Application not found' }, 404);

      const round1 = await env.DB.prepare('SELECT id FROM rounds WHERE drive_id = ? AND round_number = 1').bind(app.drive_id).first<any>();
      const overrideStatements: D1PreparedStatement[] = [
        env.DB.prepare(
          `UPDATE applications
           SET eligibility_status = 'ELIGIBLE', eligibility_override = 1, override_reason = ?, override_by = ?, override_at = datetime('now')
           WHERE id = ?`
        ).bind(reason, auth.user.username || 'TPO', appId),
      ];
      if (round1) {
        overrideStatements.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO round_candidates (id, drive_id, round_id, student_id, application_id, entry_status, created_at)
             VALUES (?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))`
          ).bind(`cand_${round1.id}_${app.student_id}`, app.drive_id, round1.id, app.student_id, appId)
        );
      }
      overrideStatements.push(...bumpScopeStatements([driveScope(app.drive_id), SCOPE_TPO]));
      await env.DB.batch(overrideStatements);

      return jsonResponse({ success: true });
    }

    // 8. Candidates for a round: /api/rounds/:roundId/candidates
    const candMatch = path.match(/^\/api\/rounds\/([a-zA-Z0-9_-]+)\/candidates$/);
    if (candMatch && method === 'GET') {
      const auth = await requireAuth(['TPO', 'COORDINATOR', 'HR']);
      if (auth.error) return auth.error;

      const roundId = candMatch[1];
      const round = await env.DB.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
      if (!round) return jsonResponse({ error: 'Round not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== round.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }

      const { results } = await env.DB.prepare('SELECT * FROM round_candidates WHERE round_id = ?').bind(roundId).all();
      const mapped = results.map((rc: any) => ({
        id: rc.id,
        driveId: rc.drive_id,
        roundId: rc.round_id,
        studentId: rc.student_id,
        applicationId: rc.application_id,
        entryStatus: rc.entry_status,
        sourceRoundId: rc.source_round_id,
        createdAt: rc.created_at,
      }));
      return jsonResponse(mapped);
    }
    // 9. Batches for a round: /api/batches/round/:roundId
    const batchesMatch = path.match(/^\/api\/batches\/round\/([a-zA-Z0-9_-]+)$/);
    if (batchesMatch && method === 'GET') {
      const auth = await requireAuth(['TPO', 'COORDINATOR', 'HR']);
      if (auth.error) return auth.error;

      const roundId = batchesMatch[1];
      const round = await env.DB.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
      if (!round) return jsonResponse({ error: 'Round not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== round.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }

      const { results } = await env.DB.prepare('SELECT * FROM batches WHERE round_id = ? ORDER BY created_at ASC').bind(roundId).all();
      const mapped = results.map((b: any) => ({
        id: b.id,
        roundId: b.round_id,
        driveId: b.drive_id,
        batchName: b.batch_name,
        capacityType: b.capacity_type,
        capacity: b.capacity,
        status: b.status,
        createdBy: b.created_by,
        createdAt: b.created_at,
        submittedAt: b.submitted_at,
        submittedBy: b.submitted_by,
      }));
      return jsonResponse(mapped);
    }

    // Create Batch: POST /api/batches
    if (path === '/api/batches' && method === 'POST') {
      const auth = await requireAuth(['COORDINATOR', 'TPO']);
      if (auth.error) return auth.error;
      const user = auth.user;
      const { roundId, driveId, batchName, capacityType, capacity, id, status } = (await request.json()) as any;
      if (!roundId || !batchName) return jsonResponse({ error: 'Round ID and Batch Name are required' }, 400);

      const round = await env.DB.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
      if (!round) return jsonResponse({ error: 'Round not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== round.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }
      const actualDriveId = round.drive_id || driveId;

      const batchId = id || `btch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      let targetStatus = (status === 'DRAFT' || status === 'ACTIVE' || status === 'OPEN') ? status : 'OPEN';

      try {
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO batches (id, round_id, drive_id, batch_name, capacity_type, capacity, status, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            batchId,
            roundId,
            actualDriveId,
            batchName,
            capacityType || 'LIMITED',
            capacityType === 'LIMITED' ? Number(capacity) || 30 : null,
            targetStatus,
            user?.username || 'Coordinator'
          ),
          ...bumpScopeStatements([driveScope(actualDriveId), SCOPE_TPO]),
        ]);
      } catch (insertErr: any) {
        // Safe backward compatibility fallback if database has older CHECK constraint ('DRAFT', 'ACTIVE', 'SUBMITTED')
        if (insertErr?.message?.includes('CHECK constraint failed') && targetStatus === 'OPEN') {
          targetStatus = 'ACTIVE';
          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO batches (id, round_id, drive_id, batch_name, capacity_type, capacity, status, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, datetime('now'))`
            ).bind(
              batchId,
              roundId,
              actualDriveId,
              batchName,
              capacityType || 'LIMITED',
              capacityType === 'LIMITED' ? Number(capacity) || 30 : null,
              user?.username || 'Coordinator'
            ),
            ...bumpScopeStatements([driveScope(actualDriveId), SCOPE_TPO]),
          ]);
        } else {
          throw insertErr;
        }
      }

      return jsonResponse({ id: batchId, roundId, driveId: actualDriveId, batchName, capacityType, capacity, status: targetStatus }, 201);
    }

    // Delete Batch: DELETE /api/batches/:id
    const deleteBatchMatch = path.match(/^\/api\/batches\/([a-zA-Z0-9_-]+)$/);
    if (deleteBatchMatch && method === 'DELETE') {
      const auth = await requireAuth(['COORDINATOR', 'TPO']);
      if (auth.error) return auth.error;

      const batchId = deleteBatchMatch[1];
      const batch = await env.DB.prepare('SELECT drive_id, status FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }
      if (batch.status === 'SUBMITTED') {
        return jsonResponse({ error: 'Cannot delete a frozen/submitted batch' }, 403);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM batch_students WHERE batch_id = ?').bind(batchId),
        env.DB.prepare('DELETE FROM evaluations WHERE batch_id = ?').bind(batchId),
        env.DB.prepare('DELETE FROM round_results WHERE batch_id = ?').bind(batchId),
        env.DB.prepare('DELETE FROM batches WHERE id = ?').bind(batchId),
        ...bumpScopeStatements([driveScope(batch.drive_id), SCOPE_TPO]),
      ]);
      return jsonResponse({ success: true });
    }

    // 10. Batch students: /api/batches/:id/students
    const bStudentsMatch = path.match(/^\/api\/batches\/([a-zA-Z0-9_-]+)\/students$/);
    if (bStudentsMatch && method === 'GET') {
      const auth = await requireAuth(['TPO', 'COORDINATOR', 'HR']);
      if (auth.error) return auth.error;

      const batchId = bStudentsMatch[1];
      const batch = await env.DB.prepare('SELECT drive_id FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }

      const { results } = await env.DB.prepare('SELECT * FROM batch_students WHERE batch_id = ?').bind(batchId).all();
      const mapped = results.map((bs: any) => ({
        id: bs.id,
        batchId: bs.batch_id,
        roundId: bs.round_id,
        driveId: bs.drive_id,
        studentId: bs.student_id,
        assignedAt: bs.assigned_at,
      }));
      return jsonResponse(mapped);
    }

    // Assign Students to Batch: POST /api/batches/:id/assign (Atomic SQL Capacity & Uniqueness Guard + Chunked D1 Queries)
    const assignMatch = path.match(/^\/api\/batches\/([a-zA-Z0-9_-]+)\/assign$/);
    if (assignMatch && method === 'POST') {
      const auth = await requireAuth(['COORDINATOR', 'TPO']);
      if (auth.error) return auth.error;

      const batchId = assignMatch[1];
      const body = (await request.json()) as any;
      const rawStudentIds = Array.isArray(body?.studentIds) ? body.studentIds : [];
      const studentIds = Array.from(new Set(rawStudentIds.map((s: any) => String(s || '').trim()).filter(Boolean))) as string[];
      if (studentIds.length === 0) {
        return jsonResponse({ error: 'studentIds array is required' }, 400);
      }

      const batch = await env.DB.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }
      if (batch.status === 'SUBMITTED') {
        return jsonResponse({ error: 'Cannot add candidates to a frozen/submitted batch' }, 403);
      }

      const currentCountRow = await env.DB.prepare('SELECT COUNT(*) as count FROM batch_students WHERE batch_id = ?').bind(batchId).first<any>();
      const currentCount = currentCountRow ? Number(currentCountRow.count) : 0;
      if (batch.capacity_type === 'LIMITED' && batch.capacity !== null) {
        if (currentCount + studentIds.length > Number(batch.capacity)) {
          return jsonResponse({
            error: `Capacity exceeded! Batch limit is ${batch.capacity}. Currently assigned: ${currentCount}. Attempting to add: ${studentIds.length}.`
          }, 400);
        }
      }

      // Chunked pre-validation (D1 max 100 bound params/statement)
      const assignedSet = new Set<string>();
      for (const idChunk of chunkArray(studentIds)) {
        const placeholders = idChunk.map(() => '?').join(',');
        const existingRows = await env.DB
          .prepare(`SELECT student_id FROM batch_students WHERE round_id = ? AND student_id IN (${placeholders})`)
          .bind(batch.round_id, ...idChunk)
          .all<any>();
        for (const r of existingRows.results || []) {
          assignedSet.add(r.student_id);
        }
      }

      const validStudentIds = studentIds.filter((id: string) => !assignedSet.has(id));
      const errors = studentIds
        .filter((id: string) => assignedSet.has(id))
        .map((id: string) => `Student ${id} is already assigned to a batch in this round.`);

      let added = 0;
      if (validStudentIds.length > 0) {
        const assignStatements = validStudentIds.map((sid: string) =>
          env.DB.prepare(
            `INSERT INTO batch_students (id, batch_id, round_id, drive_id, student_id, assigned_at)
             SELECT ?, ?, ?, ?, ?, datetime('now')
             WHERE (
               (SELECT capacity_type FROM batches WHERE id = ?) != 'LIMITED'
               OR (SELECT capacity FROM batches WHERE id = ?) IS NULL
               OR (SELECT COUNT(*) FROM batch_students WHERE batch_id = ?) < (SELECT capacity FROM batches WHERE id = ?)
             )
             AND NOT EXISTS (
               SELECT 1 FROM batch_students WHERE round_id = ? AND student_id = ?
             )`
          ).bind(
            `bs_${batchId}_${sid}`,
            batchId,
            batch.round_id,
            batch.drive_id,
            sid,
            batchId,
            batchId,
            batchId,
            batchId,
            batch.round_id,
            sid
          )
        );

        for (const stmtChunk of chunkArray(assignStatements, 80)) {
          const results = await env.DB.batch(stmtChunk);
          for (const r of results || []) {
            added += Number(r?.meta?.changes || 0);
          }
        }

        if (added > 0) {
          await env.DB.batch(bumpScopeStatements([driveScope(batch.drive_id), SCOPE_TPO]));
        }
        if (added < validStudentIds.length) {
          errors.push(`${validStudentIds.length - added} student(s) could not be added due to batch capacity or concurrent assignment.`);
        }
      }

      return jsonResponse({ success: true, added, errors });
    }

    // Remove Student from Batch: POST /api/batches/:id/remove
    const removeMatch = path.match(/^\/api\/batches\/([a-zA-Z0-9_-]+)\/remove$/);
    if (removeMatch && method === 'POST') {
      const auth = await requireAuth(['COORDINATOR', 'TPO']);
      if (auth.error) return auth.error;

      const batchId = removeMatch[1];
      const { studentId } = (await request.json()) as any;
      const batch = await env.DB.prepare('SELECT drive_id, status FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }
      if (batch.status === 'SUBMITTED') {
        return jsonResponse({ error: 'Cannot remove candidates from a frozen/submitted batch' }, 403);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM batch_students WHERE batch_id = ? AND student_id = ?').bind(batchId, studentId),
        ...bumpScopeStatements([driveScope(batch.drive_id), SCOPE_TPO]),
      ]);
      return jsonResponse({ success: true });
    }

    // 11. Evaluations for batch: /api/evaluations/batch/:batchId
    const evalsMatch = path.match(/^\/api\/evaluations\/batch\/([a-zA-Z0-9_-]+)$/);
    if (evalsMatch && method === 'GET') {
      const auth = await requireAuth(['TPO', 'HR']);
      if (auth.error) return auth.error;

      const batchId = evalsMatch[1];
      const batch = await env.DB.prepare('SELECT drive_id FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }

      const { results } = await env.DB.prepare('SELECT * FROM evaluations WHERE batch_id = ?').bind(batchId).all();
      const mapped = results.map((e: any) => ({
        id: e.id,
        batchId: e.batch_id,
        roundId: e.round_id,
        studentId: e.student_id,
        action: e.action,
        notes: e.notes,
        evaluatedAt: e.evaluated_at,
        evaluatedBy: e.evaluated_by,
      }));
      return jsonResponse(mapped);
    }

    // Bulk save in-flight HR decisions in one D1 batch.
    if (path === '/api/evaluations/bulk' && method === 'POST') {
      const auth = await requireAuth(['HR', 'TPO']);
      if (auth.error) return auth.error;
      const user = auth.user;
      const body = (await request.json()) as any;
      const batchId = String(body?.batchId || '');
      const decisions = Array.isArray(body?.decisions) ? body.decisions : [];
      if (!batchId || decisions.length === 0 || decisions.length > 500) {
        return jsonResponse({ error: 'batchId and 1–500 decisions are required' }, 400);
      }

      const batch = await env.DB.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (user.role !== 'TPO' && user.driveId && user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }
      const round = await env.DB.prepare('SELECT * FROM rounds WHERE id = ?').bind(batch.round_id).first<any>();
      if (!round) return jsonResponse({ error: 'Round not found' }, 404);

      const latestByStudent = new Map<string, 'SELECT' | 'HOLD' | 'NONE'>();
      for (const item of decisions) {
        const studentId = String(item?.studentId || '');
        const action = item?.action;
        if (!studentId || !['SELECT', 'HOLD', 'NONE'].includes(action)) {
          return jsonResponse({ error: 'Each decision requires a studentId and SELECT, HOLD, or NONE action' }, 400);
        }
        if (round.is_final_round && action === 'HOLD') {
          return jsonResponse({ error: 'HOLD is not permitted in the Final Round' }, 400);
        }
        latestByStudent.set(studentId, action);
      }

      // Chunked membership verification (replaces N+1 per-student queries)
      const studentIds = Array.from(latestByStudent.keys());
      const memberSet = new Set<string>();
      for (const studentChunk of chunkArray(studentIds)) {
        const placeholders = studentChunk.map(() => '?').join(',');
        const { results } = await env.DB
          .prepare(`SELECT student_id FROM batch_students WHERE batch_id = ? AND student_id IN (${placeholders})`)
          .bind(batchId, ...studentChunk)
          .all<any>();
        for (const row of results || []) {
          memberSet.add(row.student_id);
        }
      }
      if (memberSet.size !== studentIds.length) {
        return jsonResponse({ error: 'Every student must belong to the specified batch' }, 400);
      }

      const statements = Array.from(latestByStudent.entries()).map(([studentId, action]) => {
        if (action === 'NONE') {
          return env.DB.prepare('DELETE FROM evaluations WHERE batch_id = ? AND student_id = ?')
            .bind(batchId, studentId);
        }
        return env.DB.prepare(
          `INSERT OR REPLACE INTO evaluations (id, batch_id, round_id, student_id, action, notes, evaluated_at, evaluated_by)
           VALUES (?, ?, ?, ?, ?, '', datetime('now'), ?)`
        ).bind(`eval_${batchId}_${studentId}`, batchId, batch.round_id, studentId, action, user?.username || 'HR');
      });
      statements.push(...bumpScopeStatements([driveScope(batch.drive_id), SCOPE_TPO]));
      await env.DB.batch(statements);
      return jsonResponse({ success: true, savedCount: latestByStudent.size });
    }

    // Set Evaluation: POST /api/evaluations
    if (path === '/api/evaluations' && method === 'POST') {
      const auth = await requireAuth(['HR', 'TPO']);
      if (auth.error) return auth.error;
      const user = auth.user;

      const { batchId, roundId, studentId, action, notes } = (await request.json()) as any;
      if (!batchId || !studentId) {
        return jsonResponse({ error: 'batchId and studentId are required' }, 400);
      }

      const batch = await env.DB.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }
      if (roundId && batch.round_id !== roundId) {
        return jsonResponse({ error: 'Mismatch between batch and round' }, 400);
      }

      const membership = await env.DB.prepare('SELECT id FROM batch_students WHERE batch_id = ? AND student_id = ?').bind(batchId, studentId).first<any>();
      if (!membership) {
        return jsonResponse({ error: 'Student is not assigned to this batch' }, 400);
      }

      const effectiveRoundId = roundId || batch.round_id;
      const round = await env.DB.prepare('SELECT * FROM rounds WHERE id = ?').bind(effectiveRoundId).first<any>();
      if (round?.is_final_round && action === 'HOLD') {
        return jsonResponse({ error: 'HOLD is not permitted in the Final Round' }, 400);
      }

      if (!action || action === 'NONE') {
        await env.DB.batch([
          env.DB.prepare('DELETE FROM evaluations WHERE batch_id = ? AND student_id = ?').bind(batchId, studentId),
          ...bumpScopeStatements([driveScope(batch.drive_id), SCOPE_TPO]),
        ]);
        return jsonResponse({ success: true, action: 'NONE' });
      }

      const evalId = `eval_${batchId}_${studentId}`;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR REPLACE INTO evaluations (id, batch_id, round_id, student_id, action, notes, evaluated_at, evaluated_by)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?)`
        ).bind(evalId, batchId, effectiveRoundId, studentId, action, notes || '', user?.username || 'HR'),
        ...bumpScopeStatements([driveScope(batch.drive_id), SCOPE_TPO]),
      ]);

      return jsonResponse({ success: true, action });
    }

    // Submit & Freeze Batch: POST /api/batches/:id/submit
    const submitBatchMatch = path.match(/^\/api\/batches\/([a-zA-Z0-9_-]+)\/submit$/);
    if (submitBatchMatch && method === 'POST') {
      const auth = await requireAuth(['HR', 'TPO']);
      if (auth.error) return auth.error;
      const user = auth.user;
      const batchId = submitBatchMatch[1];
      const batch = await env.DB.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
      if (!batch) return jsonResponse({ error: 'Batch not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== batch.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }

      const round = await env.DB.prepare('SELECT * FROM rounds WHERE id = ?').bind(batch.round_id).first<any>();
      const isFinal = Boolean(round?.is_final_round);

      const { results: batchStudents } = await env.DB.prepare('SELECT student_id FROM batch_students WHERE batch_id = ?').bind(batchId).all<any>();
      const { results: evals } = await env.DB.prepare('SELECT * FROM evaluations WHERE batch_id = ?').bind(batchId).all<any>();
      const evalMap = new Map(evals.map((e: any) => [e.student_id, e]));

      let nextRound: any = null;
      let appMap = new Map<string, string>();
      if (!isFinal && round) {
        nextRound = await env.DB.prepare('SELECT * FROM rounds WHERE drive_id = ? AND round_number = ?').bind(batch.drive_id, round.round_number + 1).first<any>();
        if (nextRound) {
          const { results: driveApps } = await env.DB
            .prepare(
              `SELECT a.id, a.student_id
               FROM applications a
               INNER JOIN batch_students bs ON bs.drive_id = a.drive_id AND bs.student_id = a.student_id
               WHERE bs.batch_id = ?`
            )
            .bind(batchId)
            .all<any>();
          appMap = new Map((driveApps || []).map((a: any) => [a.student_id, a.id]));
        }
      }

      // Fetch previous finalized results for this round so ROUND_ADVANCED fires ONLY on genuine transitions to SELECTED
      const { results: existingRoundResults } = await env.DB
        .prepare('SELECT student_id, result FROM round_results WHERE round_id = ?')
        .bind(batch.round_id)
        .all<any>();
      const prevResultMap = new Map((existingRoundResults || []).map((r: any) => [r.student_id, String(r.result || '')]));

      // Parameterized chunked student lookup (eliminates string interpolation & respects D1 100-param limit)
      const studentMap = new Map<string, any>();
      if (batchStudents.length > 0) {
        const studentIds = batchStudents.map((b: any) => b.student_id);
        for (const idChunk of chunkArray(studentIds)) {
          const placeholders = idChunk.map(() => '?').join(',');
          const { results: studentsList } = await env.DB
            .prepare(`SELECT id, roll_number, full_name, branch FROM students WHERE id IN (${placeholders})`)
            .bind(...idChunk)
            .all<any>();
          for (const s of studentsList || []) {
            studentMap.set(s.id, s);
          }
        }
      }

      const drive = await env.DB.prepare('SELECT * FROM drives WHERE id = ?').bind(batch.drive_id).first<any>();

      let selectedCount = 0;
      let holdCount = 0;
      let rejectedCount = 0;
      let placedCount = 0;

      const atomicBatchStatements: any[] = [];
      const roundAdvancedOutboxIds: string[] = [];

      for (const bs of batchStudents) {
        const studentId = bs.student_id;
        const evaluation = evalMap.get(studentId);
        const action = evaluation ? evaluation.action : 'REJECT';

        if (action === 'SELECT') {
          selectedCount++;
          if (isFinal) placedCount++;
        } else if (action === 'HOLD' && !isFinal) {
          holdCount++;
        } else {
          rejectedCount++;
        }

        const resultId = `rr_${round?.id || 'rnd'}_${studentId}`;
        const outcome = action === 'SELECT' ? 'SELECTED' : action === 'HOLD' && !isFinal ? 'HOLD' : 'REJECTED';

        // Keep application status in the same atomic transaction as the finalized round outcome.
        const applicationStatus = isFinal
          ? (action === 'SELECT' ? 'PLACED' : 'REJECTED')
          : (action === 'SELECT' || (action === 'HOLD' && !isFinal) ? 'ACTIVE' : 'REJECTED');
        atomicBatchStatements.push(
          env.DB.prepare('UPDATE applications SET status = ? WHERE drive_id = ? AND student_id = ?')
            .bind(applicationStatus, batch.drive_id, studentId)
        );

        atomicBatchStatements.push(
          env.DB.prepare(
            `INSERT INTO round_results (id, round_id, drive_id, batch_id, student_id, result, notes, finalized_at, finalized_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
             ON CONFLICT(round_id, student_id) DO UPDATE SET
               batch_id = excluded.batch_id,
               result = excluded.result,
               notes = excluded.notes,
               finalized_at = datetime('now'),
               finalized_by = excluded.finalized_by`
          ).bind(resultId, batch.round_id, batch.drive_id, batchId, studentId, outcome, evaluation?.notes || '', user?.username || 'HR')
        );

        if (action === 'SELECT' || (action === 'HOLD' && !isFinal)) {
          if (action === 'SELECT' && prevResultMap.get(studentId) !== 'SELECTED') {
            const studentForNotify = studentMap.get(studentId);
            if (studentForNotify?.roll_number) {
              const targetKey = isFinal ? 'final' : (nextRound?.id || batch.round_id);
              const eventKey = `round_adv:${batch.drive_id}:${targetKey}:${studentId}`;
              const outboxId = `ntf_ra_${batch.drive_id}_${targetKey}_${studentId}`;
              const roundCopy = formatRoundAdvancedNotification(round, nextRound);
              roundAdvancedOutboxIds.push(outboxId);
              atomicBatchStatements.push(
                env.DB.prepare(
                  `INSERT OR IGNORE INTO notification_outbox
                   (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
                   VALUES (?, ?, ?, 'ROUND_ADVANCED', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
                ).bind(
                  outboxId,
                  eventKey,
                  String(studentForNotify.roll_number).toUpperCase(),
                  roundCopy.title,
                  roundCopy.message
                )
              );
            }
          }

          if (!isFinal && nextRound) {
            const appId = appMap.get(studentId) || null;
            const candId = `cand_${nextRound.id}_${studentId}`;
            atomicBatchStatements.push(
              env.DB.prepare(
                `INSERT INTO round_candidates (id, drive_id, round_id, student_id, application_id, entry_status, source_round_id, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
                 ON CONFLICT(round_id, student_id) DO UPDATE SET
                   entry_status = excluded.entry_status,
                   application_id = COALESCE(excluded.application_id, round_candidates.application_id)`
              ).bind(candId, batch.drive_id, nextRound.id, studentId, appId, action === 'HOLD' ? 'PENDING_EVALUATION' : 'ACTIVE', batch.round_id)
            );
          } else if (isFinal && action === 'SELECT') {
            const student = studentMap.get(studentId);
            const placementId = `plc_${batch.drive_id}_${studentId}`;
            if (student) {
              atomicBatchStatements.push(
                env.DB.prepare(
                  `INSERT INTO placements (id, drive_id, student_id, roll_number, student_name, branch, company_name, job_role, package, placed_at, source_round_id)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
                   ON CONFLICT(id) DO UPDATE SET
                     placed_at = datetime('now'),
                     job_role = excluded.job_role,
                     package = excluded.package`
                ).bind(
                  placementId,
                  batch.drive_id,
                  student.id,
                  student.roll_number,
                  student.full_name,
                  student.branch,
                  drive?.company_name || 'Hiring Company',
                  drive?.job_role || 'Graduate Engineer',
                  drive?.package || '₹6.0 LPA',
                  round?.id
                )
              );
            }
          }
        } else {
          // If HR marked as REJECT / deselect on edit:
          if (isFinal) {
            atomicBatchStatements.push(
              env.DB.prepare('DELETE FROM placements WHERE drive_id = ? AND student_id = ?').bind(batch.drive_id, studentId)
            );
          } else if (nextRound) {
            atomicBatchStatements.push(
              env.DB.prepare('DELETE FROM round_candidates WHERE round_id = ? AND student_id = ?').bind(nextRound.id, studentId)
            );
          }
        }
      }

      // Freeze batch and bump scoped revisions atomically
      atomicBatchStatements.push(
        env.DB.prepare("UPDATE batches SET status = 'SUBMITTED', submitted_at = datetime('now'), submitted_by = ? WHERE id = ?")
          .bind(user?.username || 'HR', batchId),
        ...bumpScopeStatements([driveScope(batch.drive_id), SCOPE_TPO, isFinal ? SCOPE_PUBLIC : null])
      );

      // Execute entire submission atomically
      await env.DB.batch(atomicBatchStatements);
      dispatchNotificationEvents(roundAdvancedOutboxIds);

      return jsonResponse({
        success: true,
        batchId,
        status: 'SUBMITTED',
        selectedCount,
        holdCount,
        rejectedCount,
        placedCount,
      });
    }

    // 12. Round results: /api/round-results/round/:roundId
    const rResultsMatch = path.match(/^\/api\/round-results\/round\/([a-zA-Z0-9_-]+)$/);
    if (rResultsMatch && method === 'GET') {
      const auth = await requireAuth(['TPO', 'COORDINATOR', 'HR']);
      if (auth.error) return auth.error;

      const roundId = rResultsMatch[1];
      const round = await env.DB.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
      if (!round) return jsonResponse({ error: 'Round not found' }, 404);
      if (auth.user.role !== 'TPO' && auth.user.driveId && auth.user.driveId !== round.drive_id) {
        return jsonResponse({ error: 'Forbidden: Cross-drive operations are prohibited' }, 403);
      }

      const { results } = await env.DB.prepare('SELECT * FROM round_results WHERE round_id = ?').bind(roundId).all();
      const mapped = results.map((rr: any) => ({
        id: rr.id,
        roundId: rr.round_id,
        driveId: rr.drive_id,
        batchId: rr.batch_id,
        studentId: rr.student_id,
        result: rr.result,
        notes: rr.notes,
        finalizedAt: rr.finalized_at,
        finalizedBy: rr.finalized_by,
      }));
      return jsonResponse(mapped);
    }

    // 13. Standalone PWA Push Notifications (privacy-safe, zero student account)
    if (path === '/api/notifications/config' && method === 'GET') {
      const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
      return jsonResponse(
        {
          pushEnabled: Boolean(publicKey),
          vapidPublicKey: publicKey || null,
        },
        200,
        { 'Cache-Control': 'public, max-age=300' }
      );
    }

    if (path === '/api/notifications/lookup' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as any;
      const cleanRoll = String(body.rollNumber || '').trim().toUpperCase();
      if (!cleanRoll || cleanRoll.length > 32) {
        return jsonResponse({ error: 'Valid roll number is required.' }, 400);
      }

      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
      const limitCheck = checkCampusLookupRateLimit(clientIp, cleanRoll);
      if (!limitCheck.allowed) {
        return jsonResponse(
          { error: limitCheck.reason || 'Too many lookup requests. Please wait.' },
          429,
          limitCheck.retryAfterSec ? { 'Retry-After': String(limitCheck.retryAfterSec) } : {}
        );
      }

      const student = await env.DB.prepare(
        'SELECT roll_number, full_name, branch FROM students WHERE UPPER(roll_number) = ?'
      ).bind(cleanRoll).first<any>();

      if (!student) {
        return jsonResponse({ error: 'Roll number not found in Student Master DB.' }, 404);
      }

      return jsonResponse({
        rollNumber: String(student.roll_number).toUpperCase(),
        fullName: student.full_name,
        branch: student.branch,
      });
    }

    if (path === '/api/notifications/register' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as any;
      const cleanRoll = String(body.rollNumber || '').trim().toUpperCase();
      if (!cleanRoll || cleanRoll.length > 32) {
        return jsonResponse({ error: 'Valid roll number is required.' }, 400);
      }

      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
      const limitCheck = checkCampusLookupRateLimit(clientIp, cleanRoll);
      if (!limitCheck.allowed) {
        return jsonResponse(
          { error: limitCheck.reason || 'Too many requests. Please wait.' },
          429,
          limitCheck.retryAfterSec ? { 'Retry-After': String(limitCheck.retryAfterSec) } : {}
        );
      }

      const validated = validatePushSubscriptionInput(body.subscription);
      if (validated.ok === false) {
        return jsonResponse({ error: validated.error }, 400);
      }
      const { endpoint, p256dh, auth: authKey } = validated.subscription;

      const student = await env.DB.prepare(
        'SELECT roll_number FROM students WHERE UPPER(roll_number) = ?'
      ).bind(cleanRoll).first<any>();
      if (!student) {
        return jsonResponse({ error: 'Roll number not found in Student Master DB.' }, 404);
      }
      const canonicalRoll = String(student.roll_number).toUpperCase();

      const existingEndpointOwner = await env.DB.prepare(
        'SELECT student_roll_number FROM student_notification_subscriptions WHERE endpoint = ?'
      ).bind(endpoint).first<any>();
      if (existingEndpointOwner && String(existingEndpointOwner.student_roll_number).toUpperCase() !== canonicalRoll) {
        return jsonResponse(
          { error: 'This device is already registered under a different roll number. Disable alerts on this device first before registering another roll number.' },
          409
        );
      }

      const existingRoll = await env.DB.prepare(
        'SELECT endpoint FROM student_notification_subscriptions WHERE student_roll_number = ?'
      ).bind(canonicalRoll).first<any>();
      const replacedPreviousDevice = Boolean(existingRoll && existingRoll.endpoint !== endpoint);

      try {
        await env.DB.prepare(
          `INSERT INTO student_notification_subscriptions
           (student_roll_number, endpoint, p256dh, auth, created_at, updated_at, is_active)
           VALUES (?, ?, ?, ?, datetime('now'), datetime('now'), 1)
           ON CONFLICT(student_roll_number) DO UPDATE SET
             endpoint = excluded.endpoint,
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             updated_at = datetime('now'),
             is_active = 1`
        ).bind(canonicalRoll, endpoint, p256dh, authKey).run();
      } catch (dbErr: any) {
        if (String(dbErr?.message || '').toUpperCase().includes('UNIQUE')) {
          return jsonResponse(
            { error: 'This device endpoint is already linked to another roll number.' },
            409
          );
        }
        throw dbErr;
      }

      return jsonResponse({
        success: true,
        rollNumber: canonicalRoll,
        replacedPreviousDevice,
      });
    }

    if (path === '/api/notifications/unregister' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as any;
      const endpoint = String(body.endpoint || '').trim();
      if (!endpoint || endpoint.length > 2048) {
        return jsonResponse({ error: 'Valid endpoint is required.' }, 400);
      }
      await env.DB.prepare(
        'DELETE FROM student_notification_subscriptions WHERE endpoint = ?'
      ).bind(endpoint).run();
      return jsonResponse({ success: true });
    }

    if (path === '/api/notifications/stats' && method === 'GET') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const [subCountRow, outboxCountRow] = await Promise.all([
        env.DB.prepare('SELECT COUNT(*) as cnt FROM student_notification_subscriptions WHERE is_active = 1').first<any>(),
        env.DB.prepare("SELECT COUNT(*) as cnt FROM notification_outbox WHERE status IN ('PENDING', 'QUEUED', 'PROCESSING')").first<any>(),
      ]);

      return jsonResponse({
        activeSubscriptions: Number(subCountRow?.cnt || 0),
        pendingOutbox: Number(outboxCountRow?.cnt || 0),
      });
    }

    if (path === '/api/notifications/maintenance' && method === 'POST') {
      const auth = await requireAuth(['TPO']);
      if (auth.error) return auth.error;

      const minuteBucket = Math.floor(Date.now() / 60000);
      const eventKey = `sys_maint:${minuteBucket}`;
      const eventId = `ntf_sm_${minuteBucket}`;

      const inserted = await env.DB.prepare(
        `INSERT OR IGNORE INTO notification_outbox
         (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
         VALUES (?, ?, NULL, 'SYSTEM_MAINTENANCE', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
      ).bind(
        eventId,
        eventKey,
        NOTIFICATION_TEMPLATES.SYSTEM_MAINTENANCE.title,
        NOTIFICATION_TEMPLATES.SYSTEM_MAINTENANCE.message
      ).run();

      const alreadySent = !inserted.meta?.changes;
      if (!alreadySent) {
        dispatchNotificationEvents([eventId]);
      }

      return jsonResponse({
        success: true,
        alreadySent,
        queued: !alreadySent && Boolean(env.IRON_NOTIFY || env.NOTIFICATIONS_QUEUE),
        eventId,
      });
    }

    return jsonResponse({ error: `Not found: ${path}` }, 404);
  } catch (err: any) {
    return jsonResponse({ error: err.message }, 500);
  }
};
