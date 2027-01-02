import express, { Request, Response, NextFunction } from 'express';
import { getDatabase, IronDatabase } from './db';
import { verifyPassword, signJwt, verifyJwt, JwtPayload, generateSalt, hashPassword, SESSION_TTL_SECONDS } from './crypto';
import { calculateDriveRetentionExpiry, calculateIstApplicationDeadline, getIstCalendarDate } from '../utils/date';
import { BRANCH_DEPARTMENT_MAP } from '../types';
import { generateRecruiterCredentials } from '../utils/credentials';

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
} from '../utils/serverHelpers';

async function readRevisions(db: IronDatabase, scopeKeys: string[]): Promise<Record<string, number>> {
  const revisions: Record<string, number> = {};
  if (scopeKeys.length === 0) return revisions;
  try {
    const placeholders = scopeKeys.map(() => '?').join(',');
    const { results } = await db
      .prepare(`SELECT scope_key, revision FROM sync_revisions WHERE scope_key IN (${placeholders})`)
      .bind(...scopeKeys)
      .all<{ scope_key: string; revision: number }>();
    for (const row of results || []) {
      revisions[row.scope_key] = Number(row.revision);
    }
  } catch {
    // Graceful fallback if sync_revisions table is not yet initialized
  }
  return revisions;
}

function bumpScopeStatements(db: IronDatabase, scopes: Array<string | null | undefined>) {
  return uniqueScopes(scopes).map((scopeKey) => db.prepare(BUMP_SCOPE_SQL).bind(scopeKey));
}

export const apiRouter = express.Router();

// Middleware: Authenticate JWT Token
export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

const SESSION_COOKIE_NAME = 'iron_session';

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function extractRequestToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

function isCookieCsrfSafe(req: Request, source: 'bearer' | 'cookie' | null): boolean {
  if (source !== 'cookie') return true;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && rawHost) {
    try {
      return new URL(origin).host.toLowerCase() === rawHost.toLowerCase();
    } catch {
      return false;
    }
  }
  return false;
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

async function verifyActiveSession(
  req: Request,
  db: IronDatabase
): Promise<{
  user: JwtPayload | null;
  source: 'bearer' | 'cookie' | null;
  status?: number;
  error?: string;
  code?: string;
  driveStatus?: string;
}> {
  const { token, source } = extractRequestToken(req);
  if (!token) {
    return { user: null, source: null, status: 401, error: 'Authentication required' };
  }

  const payload = await verifyJwt(token);
  if (!payload) {
    return {
      user: null,
      source,
      status: 401,
      error: 'Your 24-hour session has expired. Please sign in again.',
      code: 'SESSION_EXPIRED',
    };
  }

  const dbUser = await db
    .prepare('SELECT id, is_active, token_version, role, drive_id FROM users WHERE id = ?')
    .bind(payload.sub)
    .first<any>();

  // If the account was deleted (e.g., drive archive purged), immediately reject active sessions
  if (!dbUser) {
    return {
      user: null,
      source,
      status: 401,
      error: 'Your session has ended because this account or drive archive has been removed.',
      code: 'ACCOUNT_DELETED',
    };
  }

  if (dbUser.is_active === 0) {
    return {
      user: null,
      source,
      status: 401,
      error: 'Your session has ended because this drive has been marked as completed or cancelled.',
      code: 'ACCOUNT_DEACTIVATED',
    };
  }

  const dbVersion = Number(dbUser.token_version || 1);
  const tokenVersion = Number(payload.tokenVersion || 1);
  if (tokenVersion < dbVersion) {
    return {
      user: null,
      source,
      status: 401,
      error: 'Your session has ended because this drive was updated or your password changed. Please sign in again.',
      code: 'SESSION_REVOKED',
    };
  }

  // Direct drive status check for active HR/Coordinator sessions
  const checkRole = payload.role || dbUser.role;
  const checkDriveId = payload.driveId || dbUser.drive_id;
  if ((checkRole === 'HR' || checkRole === 'COORDINATOR') && checkDriveId) {
    const drive = await db.prepare('SELECT status FROM drives WHERE id = ?').bind(checkDriveId).first<any>();
    if (!drive) {
      return {
        user: null,
        source,
        status: 401,
        error: 'Your session has ended because this drive archive has been deleted.',
        code: 'ACCOUNT_DELETED',
      };
    }
    if (drive.status === 'COMPLETED' || drive.status === 'CANCELLED') {
      return {
        user: null,
        source,
        status: 401,
        error: `Your session has ended because this drive has been marked as ${drive.status.toLowerCase()}. Access for HR and Coordinators is deactivated.`,
        code: 'DRIVE_DEACTIVATED',
        driveStatus: drive.status,
      };
    }
  }

  return { user: payload, source };
}

export async function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const db = getDatabase();
  const check = await verifyActiveSession(req, db);

  if (!check.user) {
    if (check.source === 'cookie') {
      clearSessionCookie(res);
    }
    const body: Record<string, any> = { error: check.error || 'Session expired or token invalid' };
    if (check.code) body.code = check.code;
    if (check.driveStatus) body.driveStatus = check.driveStatus;
    return res.status(check.status || 401).json(body);
  }

  if (!isCookieCsrfSafe(req, check.source)) {
    return res.status(403).json({ error: 'Cross-site request rejected' });
  }

  req.user = check.user;
  next();
}

export function roleMiddleware(allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Access forbidden: Insufficient privileges' });
    }
    next();
  };
}

// -------------------------------------------------------------
// AUTHENTICATION ENDPOINTS
// -------------------------------------------------------------

// POST /api/auth/login
apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const db = getDatabase();
    const cleanUsername = String(username).trim();
    const cleanPassword = String(password).trim();

    // 1. Try finding direct user by username (case-insensitive)
    let user = await db
      .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
      .bind(cleanUsername)
      .first<any>();

    // 2. If user not directly found in users table, check drive_credentials table
    if (!user) {
      // Check coordinator credentials
      const coordCred = await db
        .prepare('SELECT * FROM drive_credentials WHERE LOWER(coordinator_username) = LOWER(?)')
        .bind(cleanUsername)
        .first<any>();

      if (coordCred) {
        const drive = await db
          .prepare('SELECT * FROM drives WHERE id = ?')
          .bind(coordCred.drive_id)
          .first<any>();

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

        // Self-heal/insert into users table without resetting is_active or token_version
        await db
          .prepare(
            `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .bind(user.id, user.username, user.password_hash, user.salt, user.role, user.drive_id, user.company_name, user.full_name)
          .run();
      } else {
        // Check HR credentials
        const hrCred = await db
          .prepare('SELECT * FROM drive_credentials WHERE LOWER(hr_username) = LOWER(?)')
          .bind(cleanUsername)
          .first<any>();

        if (hrCred) {
          const drive = await db
            .prepare('SELECT * FROM drives WHERE id = ?')
            .bind(hrCred.drive_id)
            .first<any>();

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

          // Self-heal/insert into users table without resetting is_active or token_version
          await db
            .prepare(
              `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            )
            .bind(user.id, user.username, user.password_hash, user.salt, user.role, user.drive_id, user.company_name, user.full_name)
            .run();
        }
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Verify Password: first try cryptographic hash verification, fallback to plain check if seeded
    let isValid = false;
    if (user.salt && user.password_hash) {
      isValid = await verifyPassword(cleanPassword, user.salt, user.password_hash);
    }
    if (!isValid && user.plain_pass && cleanPassword === user.plain_pass) {
      isValid = true;
    }

    // Also check drive_credentials table plain password as backup verification
    if (!isValid && (user.role === 'COORDINATOR' || user.role === 'HR')) {
      const cred = await db
        .prepare('SELECT * FROM drive_credentials WHERE drive_id = ?')
        .bind(user.drive_id)
        .first<any>();

      if (cred) {
        if (user.role === 'COORDINATOR' && cred.plain_coordinator_password === cleanPassword) {
          isValid = true;
          // Re-hash and update user password hash for future logins
          const newSalt = generateSalt();
          const newHash = await hashPassword(cleanPassword, newSalt);
          await db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').bind(newHash, newSalt, user.id).run();
        } else if (user.role === 'HR' && cred.plain_hr_password === cleanPassword) {
          isValid = true;
          const newSalt = generateSalt();
          const newHash = await hashPassword(cleanPassword, newSalt);
          await db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').bind(newHash, newSalt, user.id).run();
        }
      }
    }

    if (!isValid) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Check if HR or Coordinator account is associated with a completed or cancelled drive
    if (user.role === 'COORDINATOR' || user.role === 'HR') {
      const driveId = user.drive_id;
      if (driveId) {
        const drive = await db.prepare('SELECT status, company_name FROM drives WHERE id = ?').bind(driveId).first<any>();
        if (drive && (drive.status === 'COMPLETED' || drive.status === 'CANCELLED')) {
          return res.status(403).json({
            error: `This drive has been marked as ${drive.status.toLowerCase()}. Access for HR and Coordinators is currently deactivated.`,
            code: 'DRIVE_DEACTIVATED',
            driveStatus: drive.status,
          });
        }
      }
      if (user.is_active === 0) {
        return res.status(403).json({
          error: 'This drive has been marked as completed or cancelled. Access for HR and Coordinators is currently deactivated.',
          code: 'ACCOUNT_DEACTIVATED',
        });
      }
    }

    const userTokenVersion = Number(user.token_version || 1);
    const token = await signJwt(
      {
        sub: user.id,
        username: user.username,
        role: user.role,
        driveId: user.drive_id || undefined,
        companyName: user.company_name || undefined,
        fullName: user.full_name,
        tokenVersion: userTokenVersion,
      },
      SESSION_TTL_SECONDS
    );

    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + SESSION_TTL_SECONDS;
    setSessionCookie(res, token);

    res.json({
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
    });
  } catch (err: any) {
    console.error('Login error:', err);
    res.status(500).json({ error: err.message || 'Authentication error' });
  }
});

// POST /api/auth/logout
apiRouter.post('/auth/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

// GET /api/auth/me
apiRouter.get('/auth/me', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const payload = req.user!;
  res.setHeader('Cache-Control', 'no-store, private');
  res.json({
    expiresAt: payload.exp * 1000,
    user: {
      id: payload.sub,
      username: payload.username,
      role: payload.role,
      driveId: payload.driveId || undefined,
      companyName: payload.companyName || undefined,
      fullName: payload.fullName,
      isActive: true,
      iat: payload.iat,
      exp: payload.exp,
    },
  });
});

// POST /api/auth/change-password - Change TPO Admin Password and Invalidate Sessions
apiRouter.post('/auth/change-password', authMiddleware, roleMiddleware(['TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { oldPassword, newPassword, confirmNewPassword } = req.body;

    if (!oldPassword || !newPassword || !confirmNewPassword) {
      return res.status(400).json({ error: 'Current password, new password, and confirmation are all required.' });
    }

    const cleanOld = String(oldPassword).trim();
    const cleanNew = String(newPassword).trim();
    const cleanConfirm = String(confirmNewPassword).trim();

    if (cleanNew !== cleanConfirm) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }

    if (cleanOld === cleanNew) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    // Strict password complexity enforcement:
    // At least 8 characters, with letters, numbers, and symbols
    if (cleanNew.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters in length.' });
    }
    if (!/[a-zA-Z]/.test(cleanNew)) {
      return res.status(400).json({ error: 'New password must contain at least one letter.' });
    }
    if (!/[0-9]/.test(cleanNew)) {
      return res.status(400).json({ error: 'New password must contain at least one number.' });
    }
    if (!/[^a-zA-Z0-9]/.test(cleanNew)) {
      return res.status(400).json({ error: 'New password must contain at least one special symbol.' });
    }

    const db = getDatabase();
    const user = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(req.user!.sub)
      .first<any>();

    if (!user) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    // Verify current password against cryptographic PBKDF2 hash or seeded fallback
    let isCurrentValid = false;
    if (user.salt && user.password_hash) {
      isCurrentValid = await verifyPassword(cleanOld, user.salt, user.password_hash);
    }
    if (!isCurrentValid && user.plain_pass && cleanOld === user.plain_pass) {
      isCurrentValid = true;
    }

    if (!isCurrentValid) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    // Generate new cryptographic salt and PBKDF2 hash
    const newSalt = generateSalt();
    const newHash = await hashPassword(cleanNew, newSalt);

    // Update user record: replace password hash and salt, increment token_version (invalidating existing active sessions)
    await db
      .prepare(
        `UPDATE users
         SET password_hash = ?, salt = ?, token_version = token_version + 1
         WHERE id = ?`
      )
      .bind(newHash, newSalt, user.id)
      .run();

    // Record password change audit trail log with timestamp and client metadata
    const logId = `pwd_log_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const forwardedFor = req.headers['x-forwarded-for'];
    const clientIp = (typeof forwardedFor === 'string' ? forwardedFor.split(',')[0].trim() : req.ip) || '127.0.0.1';
    const clientUserAgent = (req.headers['user-agent'] as string) || 'IRON Web Client';

    await db
      .prepare(
        `INSERT INTO password_change_logs (id, user_id, username, ip_address, user_agent, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'SUCCESS', datetime('now'))`
      )
      .bind(logId, user.id, user.username, clientIp, clientUserAgent)
      .run();

    clearSessionCookie(res);
    res.json({
      success: true,
      message: 'Password changed successfully. All active sessions have been invalidated. Please sign in again with your new password.',
    });
  } catch (err: any) {
    console.error('Change password error:', err);
    res.status(500).json({ error: err.message || 'Failed to change password.' });
  }
});

// GET /api/security/logs - Retrieve Password Change Audit Log
apiRouter.get('/security/logs', authMiddleware, roleMiddleware(['TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const result = await db
      .prepare('SELECT id, user_id, username, ip_address, user_agent, status, created_at FROM password_change_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .bind(req.user!.sub)
      .all<any>();

    res.json({ logs: result.results || [] });
  } catch (err: any) {
    console.error('Fetch security logs error:', err);
    res.status(500).json({ error: err.message || 'Failed to retrieve security logs.' });
  }
});

// GET /api/sync - Unified single-request real-time database sync for all clients
apiRouter.get('/sync', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { user: currentUser } = await verifyActiveSession(req, db);
    const isTpo = currentUser?.role === 'TPO';
    const isStaff = Boolean(currentUser && ['TPO', 'COORDINATOR', 'HR'].includes(currentUser.role));
    const staffDriveId = !isTpo && isStaff ? currentUser?.driveId : null;
    const includeStudents = req.query.includeStudents !== '0';

    const scopeKeys = isTpo
      ? [SCOPE_TPO]
      : staffDriveId
      ? [SCOPE_PUBLIC, driveScope(staffDriveId)]
      : [SCOPE_PUBLIC];

    const revisions = await readRevisions(db, scopeKeys);
    const hasAllRevisions = scopeKeys.every((k) => Number.isFinite(revisions[k]));
    const roleKey = isTpo ? 'tpo' : staffDriveId ? `staff_${staffDriveId}` : 'pub';
    const etag = hasAllRevisions
      ? buildScopedEtag(roleKey, revisions, scopeKeys)
      : `W/"sync_uncached_${roleKey}_${Date.now()}"`;
    const revisionsHeader = scopeKeys.map((k) => `${k}:${revisions[k] ?? 0}`).join(',');

    const ifNoneMatch = req.headers['if-none-match'];
    if (ifNoneMatch && ifNoneMatch === etag) {
      return res
        .status(304)
        .setHeader('ETag', etag)
        .setHeader('X-Iron-Revisions', revisionsHeader)
        .setHeader('Cache-Control', 'private, no-cache')
        .end();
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
        ? db.prepare('SELECT * FROM students ORDER BY roll_number ASC').all<any>()
        : staffDriveId && includeStudents
        ? db.prepare('SELECT DISTINCT s.* FROM students s JOIN applications a ON s.id = a.student_id WHERE a.drive_id = ? ORDER BY s.roll_number ASC').bind(staffDriveId).all<any>()
        : Promise.resolve({ results: [] }),
      isTpo
        ? db.prepare(
            `SELECT d.*, 
                    c.coordinator_username, c.plain_coordinator_password, 
                    c.hr_username, c.plain_hr_password 
             FROM drives d 
             LEFT JOIN drive_credentials c ON d.id = c.drive_id 
             ORDER BY d.drive_date DESC`
          ).all<any>()
        : staffDriveId
        ? db.prepare(`SELECT * FROM drives WHERE id = ? OR status != 'DRAFT' ORDER BY drive_date DESC`).bind(staffDriveId).all<any>()
        : db.prepare(`SELECT * FROM drives WHERE status != 'DRAFT' ORDER BY drive_date DESC`).all<any>(),
      isTpo
        ? db.prepare('SELECT * FROM rounds ORDER BY round_number ASC').all<any>()
        : staffDriveId
        ? db.prepare('SELECT * FROM rounds WHERE drive_id = ? ORDER BY round_number ASC').bind(staffDriveId).all<any>()
        : db.prepare("SELECT r.* FROM rounds r JOIN drives d ON r.drive_id = d.id WHERE d.status != 'DRAFT' ORDER BY r.round_number ASC").all<any>(),
      isTpo
        ? db.prepare('SELECT * FROM applications ORDER BY applied_at DESC').all<any>()
        : staffDriveId
        ? db.prepare('SELECT * FROM applications WHERE drive_id = ? ORDER BY applied_at DESC').bind(staffDriveId).all<any>()
        : Promise.resolve({ results: [] }),
      isTpo
        ? db.prepare('SELECT * FROM round_candidates').all<any>()
        : staffDriveId
        ? db.prepare('SELECT * FROM round_candidates WHERE drive_id = ?').bind(staffDriveId).all<any>()
        : Promise.resolve({ results: [] }),
      isTpo
        ? db.prepare('SELECT * FROM batches ORDER BY created_at ASC').all<any>()
        : staffDriveId
        ? db.prepare('SELECT * FROM batches WHERE drive_id = ? ORDER BY created_at ASC').bind(staffDriveId).all<any>()
        : Promise.resolve({ results: [] }),
      isTpo
        ? db.prepare('SELECT * FROM batch_students').all<any>()
        : staffDriveId
        ? db.prepare('SELECT bs.* FROM batch_students bs JOIN batches b ON bs.batch_id = b.id WHERE b.drive_id = ?').bind(staffDriveId).all<any>()
        : Promise.resolve({ results: [] }),
      isTpo
        ? db.prepare('SELECT * FROM evaluations').all<any>()
        : staffDriveId
        ? db.prepare('SELECT e.* FROM evaluations e JOIN batches b ON e.batch_id = b.id WHERE b.drive_id = ?').bind(staffDriveId).all<any>()
        : Promise.resolve({ results: [] }),
      isTpo
        ? db.prepare('SELECT * FROM round_results').all<any>()
        : staffDriveId
        ? db.prepare('SELECT * FROM round_results WHERE drive_id = ?').bind(staffDriveId).all<any>()
        : Promise.resolve({ results: [] }),
      isTpo
        ? db.prepare('SELECT * FROM placements WHERE drive_id IN (SELECT id FROM drives) ORDER BY placed_at DESC').all<any>()
        : staffDriveId
        ? db.prepare('SELECT * FROM placements WHERE drive_id = ? AND drive_id IN (SELECT id FROM drives) ORDER BY placed_at DESC').bind(staffDriveId).all<any>()
        : db.prepare('SELECT * FROM placements WHERE drive_id IN (SELECT id FROM drives) ORDER BY placed_at DESC').all<any>(),
    ]);

    res.setHeader('ETag', etag);
    res.setHeader('X-Iron-Revisions', revisionsHeader);
    res.setHeader('Cache-Control', 'private, no-cache');
    return res.json({
      revisions,
      students: studentsRes.results.map((s) => ({
        id: s.id,
        rollNumber: s.roll_number,
        fullName: s.full_name,
        email: s.email,
        phone: s.phone,
        college: s.college || 'Institute of Engineering & Technology',
        branch: s.branch,
        department: s.department || BRANCH_DEPARTMENT_MAP[s.branch] || 'Engineering',
        academicYear: s.academic_year || '2023-2027',
        cgpa: s.cgpa,
        backlogCount: s.active_backlogs ?? 0,
        activeBacklogs: s.active_backlogs ?? 0,
        historyOfBacklogs: s.history_of_backlogs ?? 0,
        gender: normalizeGender(s.gender),
        isActive: true,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
      })),
      drives: drivesRes.results.map((d) => {
        let branches: string[] = [];
        try {
          branches = JSON.parse(d.eligible_branches);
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
      rounds: roundsRes.results.map((r) => ({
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
      applications: appsRes.results.map((a) => ({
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
        status: a.status || 'IN_PROGRESS',
      })),
      candidates: candsRes.results.map((c) => ({
        id: c.id,
        driveId: c.drive_id,
        roundId: c.round_id,
        studentId: c.student_id,
        applicationId: c.application_id,
        entryStatus: c.entry_status,
        sourceRoundId: c.source_round_id,
        createdAt: c.created_at,
      })),
      batches: batchesRes.results.map((b) => ({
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
      })),
      batchStudents: batchStudentsRes.results.map((bs) => ({
        id: bs.id,
        batchId: bs.batch_id,
        roundId: bs.round_id,
        driveId: bs.drive_id,
        studentId: bs.student_id,
        assignedAt: bs.assigned_at,
      })),
      evaluations: evalsRes.results.map((e) => ({
        id: e.id,
        batchId: e.batch_id,
        roundId: e.round_id,
        studentId: e.student_id,
        action: e.action,
        notes: e.notes,
        evaluatedAt: e.evaluated_at,
        evaluatedBy: e.evaluated_by,
      })),
      roundResults: roundResultsRes.results.map((rr) => ({
        id: rr.id,
        roundId: rr.round_id,
        driveId: rr.drive_id,
        batchId: rr.batch_id,
        studentId: rr.student_id,
        result: rr.result,
        notes: rr.notes,
        finalizedAt: rr.finalized_at,
        finalizedBy: rr.finalized_by,
      })),
      placements: placementsRes.results.map((p) => ({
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
      })),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// STUDENTS (STUDENT MASTER DB) ENDPOINTS
// -------------------------------------------------------------

// GET /api/students (Authorized Staff Only; supports optional pagination via ?paginated=1&page=1&limit=50)
apiRouter.get('/students', authMiddleware, roleMiddleware(['TPO', 'COORDINATOR', 'HR']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const search = req.query.search ? String(req.query.search).trim() : '';
    const branch = req.query.branch ? String(req.query.branch).trim() : '';
    const isPaginated = req.query.paginated === '1';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const requestedLimit = parseInt(String(req.query.limit || (isPaginated ? '50' : '2000')), 10) || (isPaginated ? 50 : 2000);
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

    const mapStudent = (r: any) => ({
      id: r.id,
      rollNumber: r.roll_number,
      fullName: r.full_name,
      email: r.email,
      phone: r.phone,
      college: r.college || 'Institute of Engineering & Technology',
      branch: r.branch,
      department: r.department || BRANCH_DEPARTMENT_MAP[r.branch] || 'Engineering',
      academicYear: r.academic_year || '2023-2027',
      cgpa: r.cgpa,
      backlogCount: r.active_backlogs ?? 0,
      activeBacklogs: r.active_backlogs ?? 0,
      historyOfBacklogs: r.history_of_backlogs ?? 0,
      gender: r.gender,
      isActive: Boolean(r.is_active ?? 1),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });

    if (isPaginated) {
      const [countRow, dataRes] = await Promise.all([
        db.prepare(`SELECT COUNT(*) as total FROM students${whereSql}`).bind(...params).first<{ total: number }>(),
        db.prepare(`SELECT * FROM students${whereSql} ORDER BY roll_number ASC LIMIT ? OFFSET ?`).bind(...params, limit, offset).all<any>(),
      ]);
      const total = Number(countRow?.total || 0);
      return res.json({
        items: (dataRes.results || []).map(mapStudent),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    }

    const { results } = await db
      .prepare(`SELECT * FROM students${whereSql} ORDER BY roll_number ASC LIMIT ? OFFSET ?`)
      .bind(...params, limit, offset)
      .all<any>();

    return res.json((results || []).map(mapStudent));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/students/by-roll/:rollNumber (Campus-NAT-safe rate limit: 120/min per IP, 8/min per IP+roll; phone withheld)
apiRouter.get('/students/by-roll/:rollNumber', async (req: Request, res: Response) => {
  try {
    const cleanRoll = req.params.rollNumber.trim().toUpperCase();
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || req.socket.remoteAddress || 'anon';
    const limitCheck = checkCampusLookupRateLimit(clientIp, cleanRoll);
    if (!limitCheck.allowed) {
      res.setHeader('Retry-After', String(limitCheck.retryAfterSec || 30));
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(429).json({ error: limitCheck.reason || 'Rate limit exceeded. Please try again shortly.' });
    }

    const db = getDatabase();

    const r = await db
      .prepare('SELECT * FROM students WHERE UPPER(roll_number) = ?')
      .bind(cleanRoll)
      .first<any>();

    if (!r) {
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(404).json({ error: `Roll number ${cleanRoll} is not found in Student Master DB` });
    }

    res.setHeader('Cache-Control', 'no-store, private');
    res.json({
      id: r.id,
      rollNumber: r.roll_number,
      fullName: r.full_name,
      email: r.email,
      // Phone number is sensitive and strictly withheld from public lookup response (SEC-05)
      branch: r.branch,
      college: r.college || 'Institute of Engineering & Technology',
      department: r.department || r.branch,
      academicYear: r.academic_year || '2023-2027',
      cgpa: r.cgpa,
      activeBacklogs: r.active_backlogs ?? 0,
      historyOfBacklogs: r.history_of_backlogs ?? 0,
      backlogCount: r.active_backlogs ?? 0,
      gender: r.gender,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/students (TPO Only)
apiRouter.post('/students', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const s = req.body;
    const cleanRoll = (s.rollNumber || '').trim().toUpperCase();

    if (!cleanRoll || !s.fullName) {
      return res.status(400).json({ error: 'Roll number and full name are required' });
    }

    const existing = await db
      .prepare('SELECT id FROM students WHERE UPPER(roll_number) = ?')
      .bind(cleanRoll)
      .first();

    if (existing) {
      return res.status(409).json({ error: `Roll number ${cleanRoll} is already registered` });
    }

    const id = `std_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    await db.batch([
      db
        .prepare(
          `INSERT INTO students (id, roll_number, full_name, email, phone, college, branch, department, academic_year, cgpa, active_backlogs, history_of_backlogs, gender, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
        )
        .bind(
          id,
          cleanRoll,
          s.fullName,
          s.email || `${cleanRoll.toLowerCase()}@college.edu`,
          s.phone || '',
          s.college || 'Institute of Engineering & Technology',
          s.branch || 'CSE',
          s.department || BRANCH_DEPARTMENT_MAP[s.branch] || s.branch || 'Engineering',
          s.academicYear || s.academic_year || '2023-2027',
          Number(s.cgpa ?? 0),
          Number(s.activeBacklogs ?? s.backlogCount ?? s.active_backlogs ?? 0),
          Number(s.historyOfBacklogs || s.history_of_backlogs || 0),
          normalizeGender(s.gender)
        ),
      ...bumpScopeStatements(db, [SCOPE_STUDENTS, SCOPE_TPO]),
    ]);

    res.status(201).json({ id, rollNumber: cleanRoll, ...s });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/students/:id (TPO Only)
apiRouter.put('/students/:id', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = req.params.id;
    const s = req.body;
    const cleanRoll = (s.rollNumber || '').trim().toUpperCase();

    await db.batch([
      db
        .prepare(
          `UPDATE students
           SET roll_number = ?, full_name = ?, email = ?, phone = ?, college = ?, branch = ?, department = ?, academic_year = ?, cgpa = ?, active_backlogs = ?, history_of_backlogs = ?, gender = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .bind(
          cleanRoll,
          s.fullName,
          s.email,
          s.phone,
          s.college,
          s.branch,
          s.department || BRANCH_DEPARTMENT_MAP[s.branch] || s.branch || 'Engineering',
          s.academicYear || s.academic_year || '2023-2027',
          Number(s.cgpa ?? 0),
          Number(s.activeBacklogs ?? s.backlogCount ?? s.active_backlogs ?? 0),
          Number(s.historyOfBacklogs ?? s.history_of_backlogs ?? 0),
          normalizeGender(s.gender),
          id
        ),
      ...bumpScopeStatements(db, [SCOPE_STUDENTS, SCOPE_TPO]),
    ]);

    res.json({ id, ...s });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/students/:id (TPO Only)
apiRouter.delete('/students/:id', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    await db.batch([
      db.prepare('DELETE FROM students WHERE id = ?').bind(req.params.id),
      ...bumpScopeStatements(db, [SCOPE_STUDENTS, SCOPE_TPO]),
    ]);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/students/bulk-delete (TPO Only - Chunked D1-safe batch delete)
apiRouter.post('/students/bulk-delete', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rawIds = req.body?.ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return res.status(400).json({ error: 'Expected a non-empty ids array.' });
    }

    const ids = Array.from(
      new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean))
    );
    if (ids.length === 0) {
      return res.status(400).json({ error: 'No valid student IDs provided.' });
    }

    const statements: any[] = [];
    for (const chunk of chunkArray(ids, 85)) {
      const placeholders = chunk.map(() => '?').join(',');
      statements.push(
        db.prepare(`DELETE FROM students WHERE id IN (${placeholders})`).bind(...chunk)
      );
    }
    statements.push(...bumpScopeStatements(db, [SCOPE_STUDENTS, SCOPE_TPO, SCOPE_PUBLIC]));

    await db.batch(statements);
    res.json({ success: true, deleted: ids.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/students/bulk-update (TPO Only - Chunked update of allowed fields)
apiRouter.post('/students/bulk-update', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rawIds = req.body?.ids;
    const updates = req.body?.updates;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return res.status(400).json({ error: 'Expected a non-empty ids array.' });
    }
    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({ error: 'Expected an updates object.' });
    }

    const ids = Array.from(
      new Set(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean))
    );
    if (ids.length === 0) {
      return res.status(400).json({ error: 'No valid student IDs provided.' });
    }

    const setClauses: string[] = [];
    const setValues: any[] = [];

    if (updates.branch !== undefined && String(updates.branch).trim() !== '') {
      const cleanBranch = String(updates.branch).trim().toUpperCase();
      const dept = BRANCH_DEPARTMENT_MAP[cleanBranch] || cleanBranch;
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
        return res.status(400).json({ error: 'Backlogs must be a whole number between 0 and 50.' });
      }
      setClauses.push('active_backlogs = ?');
      setValues.push(bl);
    }
    if (updates.cgpa !== undefined) {
      const cgpa = Number(updates.cgpa);
      if (!Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10) {
        return res.status(400).json({ error: 'CGPA must be between 0 and 10.' });
      }
      setClauses.push('cgpa = ?');
      setValues.push(cgpa);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'Select at least one field to update.' });
    }

    setClauses.push("updated_at = datetime('now')");
    const statements: any[] = [];
    const maxIdsPerChunk = Math.max(1, 85 - setValues.length);
    for (const chunk of chunkArray(ids, maxIdsPerChunk)) {
      const placeholders = chunk.map(() => '?').join(',');
      statements.push(
        db
          .prepare(`UPDATE students SET ${setClauses.join(', ')} WHERE id IN (${placeholders})`)
          .bind(...setValues, ...chunk)
      );
    }
    statements.push(...bumpScopeStatements(db, [SCOPE_STUDENTS, SCOPE_TPO]));

    await db.batch(statements);
    res.json({ success: true, updated: ids.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/students/bulk-import (TPO Only - Chunked D1-safe lookup & batched writes)
apiRouter.post('/students/bulk-import', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { students: rawStudents } = req.body;

    if (!Array.isArray(rawStudents)) {
      return res.status(400).json({ error: 'Expected students array' });
    }

    const validRows: Array<{ roll: string; data: any }> = [];
    let errors = 0;
    const seenRolls = new Set<string>();
    for (const s of rawStudents) {
      const cleanRoll = (s.rollNumber || s.roll_number || '').trim().toUpperCase();
      if (!cleanRoll) {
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
      const { results } = await db
        .prepare(`SELECT id, UPPER(roll_number) as roll_key FROM students WHERE UPPER(roll_number) IN (${placeholders})`)
        .bind(...rollChunk)
        .all<{ id: string; roll_key: string }>();
      for (const row of results || []) {
        existingMap.set(row.roll_key, row.id);
      }
    }

    let inserted = 0;
    let updated = 0;
    const writeStatements: any[] = [];

    for (const { roll: cleanRoll, data: s } of validRows) {
      const existingId = existingMap.get(cleanRoll);
      if (existingId) {
        writeStatements.push(
          db.prepare(
            `UPDATE students
             SET roll_number = ?, full_name = ?, email = ?, phone = ?, college = ?, branch = ?,
                 department = ?, academic_year = ?, cgpa = ?, active_backlogs = ?,
                 history_of_backlogs = ?, gender = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).bind(
            cleanRoll,
            s.fullName || s.full_name || 'Student',
            s.email || `${cleanRoll.toLowerCase()}@college.edu`,
            s.phone ?? '',
            s.college || 'Institute of Engineering & Technology',
            String(s.branch || 'CSE').trim().toUpperCase(),
            s.department || BRANCH_DEPARTMENT_MAP[String(s.branch || '').trim().toUpperCase()] || s.branch || 'Engineering',
            s.academicYear ?? s.academic_year ?? '2023-2027',
            Number(s.cgpa ?? 0),
            Number(s.backlogCount ?? s.activeBacklogs ?? s.active_backlogs ?? 0),
            Number(s.historyOfBacklogs ?? s.history_of_backlogs ?? 0),
            normalizeGender(s.gender),
            existingId
          )
        );
        updated++;
      } else {
        const id = `std_${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${inserted}`;
        writeStatements.push(
          db.prepare(
            `INSERT INTO students (id, roll_number, full_name, email, phone, college, branch, department, academic_year, cgpa, active_backlogs, history_of_backlogs, gender, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
          ).bind(
            id,
            cleanRoll,
            s.fullName || s.full_name || 'Student',
            s.email || `${cleanRoll.toLowerCase()}@college.edu`,
            s.phone || '',
            s.college || 'Institute of Engineering & Technology',
            String(s.branch || 'CSE').trim().toUpperCase(),
            s.department || BRANCH_DEPARTMENT_MAP[String(s.branch || '').trim().toUpperCase()] || s.branch || 'Engineering',
            s.academicYear || s.academic_year || '2023-2027',
            Number(s.cgpa ?? 0),
            Number(s.backlogCount ?? s.activeBacklogs ?? s.active_backlogs ?? 0),
            Number(s.historyOfBacklogs || s.history_of_backlogs) || 0,
            normalizeGender(s.gender)
          )
        );
        inserted++;
      }
    }

    for (const stmtChunk of chunkArray(writeStatements, 80)) {
      await db.batch(stmtChunk);
    }
    if (writeStatements.length > 0) {
      await db.batch(bumpScopeStatements(db, [SCOPE_STUDENTS, SCOPE_TPO]));
    }

    res.json({ total: rawStudents.length, inserted, updated, errors });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// DRIVES ENDPOINTS
// -------------------------------------------------------------

// GET /api/drives (Public)
apiRouter.get('/drives', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { user: currentUser } = await verifyActiveSession(req, db);
    const isTpo = currentUser?.role === 'TPO';

    const { results } = await db
      .prepare(
        isTpo
          ? `SELECT d.*, 
                    c.coordinator_username, c.plain_coordinator_password, 
                    c.hr_username, c.plain_hr_password 
             FROM drives d 
             LEFT JOIN drive_credentials c ON d.id = c.drive_id 
             ORDER BY d.drive_date DESC`
          : `SELECT * FROM drives WHERE status != 'DRAFT' ORDER BY drive_date DESC`
      )
      .all<any>();

    const mapped = results.map((d) => {
      let branches: string[] = [];
      try {
        branches = JSON.parse(d.eligible_branches);
      } catch {
        branches = ['CSE', 'CSIT', 'ECE'];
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

    res.setHeader('Cache-Control', isTpo ? 'private, no-cache' : 'public, max-age=15, stale-while-revalidate=30');
    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/drives/:id (Public)
apiRouter.get('/drives/:id', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { user: currentUser } = await verifyActiveSession(req, db);
    const isTpo = currentUser?.role === 'TPO';

    const d = await db
      .prepare(`
        SELECT d.*, 
               c.coordinator_username, c.plain_coordinator_password, 
               c.hr_username, c.plain_hr_password 
        FROM drives d 
        LEFT JOIN drive_credentials c ON d.id = c.drive_id 
        WHERE d.id = ?
      `)
      .bind(req.params.id)
      .first<any>();

    if (!d) return res.status(404).json({ error: 'Drive not found' });
    if (d.status === 'DRAFT' && !isTpo) {
      return res.status(404).json({ error: 'Drive not found' });
    }

    let branches: string[] = [];
    try {
      branches = JSON.parse(d.eligible_branches);
    } catch {
      branches = ['CSE', 'CSIT', 'ECE'];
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

    res.setHeader('Cache-Control', isTpo ? 'private, no-cache' : 'public, max-age=15, stale-while-revalidate=30');
    res.json({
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
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/drives/:id/credentials (TPO Only)
apiRouter.get('/drives/:id/credentials', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const cred = await db
      .prepare('SELECT * FROM drive_credentials WHERE drive_id = ?')
      .bind(req.params.id)
      .first<any>();

    if (!cred) {
      const drive = await db.prepare('SELECT id, company_name FROM drives WHERE id = ?').bind(req.params.id).first<any>();
      if (!drive) {
        return res.status(404).json({ error: 'Credentials not found' });
      }
      return res.json(generateRecruiterCredentials(drive.company_name || 'drive', drive.id));
    }

    res.json({
      coordinatorUsername: cred.coordinator_username,
      coordinatorPassword: cred.plain_coordinator_password,
      hrUsername: cred.hr_username,
      hrPassword: cred.plain_hr_password,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/drives (TPO Only, with custom rounds)
apiRouter.post('/drives', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const d = req.body;

    const driveDate = d.driveDate || getIstCalendarDate();
    const applicationDeadline = calculateIstApplicationDeadline(driveDate);
    const retentionExpiresAt = calculateDriveRetentionExpiry(driveDate);

    const driveId = d.id || `drv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const companySlug = (d.companyName || 'drive').toLowerCase().replace(/[^a-z0-9]/g, '');

    const backlogRule =
      d.backlogRule === 'NOT_APPLICABLE' || d.backlogRule === -1
        ? 'NOT_APPLICABLE'
        : Number.isFinite(Number(d.backlogRule))
        ? Number(d.backlogRule)
        : 0;

    const driveStatements: any[] = [];

    driveStatements.push(
      db.prepare(
        `INSERT INTO drives
         (id, company_name, job_role, package, job_description, eligibility_criteria, minimum_cgpa, backlog_rule, eligible_branches, eligible_gender, drive_date, drive_time, location, application_deadline, status, retention_expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
      ).bind(
        driveId,
        d.companyName,
        d.jobRole,
        d.package || '₹6.0 LPA',
        d.jobDescription || '',
        d.eligibilityCriteria || '',
        Number(d.minimumCgpa) || 7.0,
        backlogRule,
        JSON.stringify(d.eligibleBranches || ['CSE', 'CSIT', 'ECE']),
        normalizeEligibleGender(d.eligibleGender),
        driveDate,
        d.driveTime || '09:00',
        d.location || 'Campus Auditorium',
        applicationDeadline,
        d.status || 'UPCOMING',
        retentionExpiresAt
      )
    );

    // Recruiter accounts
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
      db.prepare(
        `INSERT INTO drive_credentials
         (id, drive_id, coordinator_username, coordinator_password_hash, coordinator_salt, hr_username, hr_password_hash, hr_salt, plain_coordinator_password, plain_hr_password)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        `cred_${driveId}`,
        driveId,
        coordUser,
        coordHash,
        coordSalt,
        hrUser,
        hrHash,
        hrSalt,
        coordPass,
        hrPass
      )
    );

    // Insert user logins into users table
    driveStatements.push(
      db.prepare(
        `INSERT INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(username) DO UPDATE SET
           password_hash = excluded.password_hash,
           salt = excluded.salt,
           role = excluded.role,
           drive_id = excluded.drive_id,
           company_name = excluded.company_name,
           full_name = excluded.full_name`
      ).bind(`usr_${coordUser}`, coordUser, coordHash, coordSalt, 'COORDINATOR', driveId, d.companyName, `Coordinator (${d.companyName})`)
    );

    driveStatements.push(
      db.prepare(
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

    // Rounds: Custom rounds or default 3 rounds
    const customRounds = Array.isArray(d.rounds) && d.rounds.length > 0 ? d.rounds : null;

    if (customRounds) {
      for (let i = 0; i < customRounds.length; i++) {
        const rnd = customRounds[i];
        const rId = rnd.id || `rnd_${driveId}_${i + 1}`;
        driveStatements.push(
          db.prepare(
            `INSERT INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               round_name = excluded.round_name,
               round_type = excluded.round_type,
               description = excluded.description,
               status = excluded.status,
               is_final_round = excluded.is_final_round`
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
      // Default 3 rounds
      driveStatements.push(
        db.prepare(
          `INSERT INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
           VALUES (?, ?, 1, 'Round 1: Screening & Aptitude', 'Aptitude', 'Screening assessment', 'UPCOMING', 0, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET round_name = excluded.round_name`
        ).bind(`rnd_${driveId}_1`, driveId)
      );

      driveStatements.push(
        db.prepare(
          `INSERT INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
           VALUES (?, ?, 2, 'Round 2: Technical Interview', 'Technical', 'Technical evaluation', 'UPCOMING', 0, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET round_name = excluded.round_name`
        ).bind(`rnd_${driveId}_2`, driveId)
      );

      driveStatements.push(
        db.prepare(
          `INSERT INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
           VALUES (?, ?, 3, 'Round 3: Final HR Interview', 'HR', 'Final HR round', 'UPCOMING', 1, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET round_name = excluded.round_name`
        ).bind(`rnd_${driveId}_3`, driveId)
      );
    }

    const createdStatus = d.status || 'UPCOMING';
    if (createdStatus !== 'DRAFT') {
      driveStatements.push(
        db.prepare(
          `INSERT OR IGNORE INTO notification_outbox
           (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
           VALUES (?, ?, NULL, 'DRIVE_NEW', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
        ).bind(
          `ntf_dn_${driveId}`,
          `drive_new:${driveId}`,
          NOTIFICATION_TEMPLATES.DRIVE_NEW.title,
          NOTIFICATION_TEMPLATES.DRIVE_NEW.message
        )
      );
    }

    driveStatements.push(
      ...bumpScopeStatements(db, [SCOPE_TPO, driveScope(driveId), createdStatus !== 'DRAFT' ? SCOPE_PUBLIC : null])
    );

    await db.batch(driveStatements);

    res.status(201).json({ id: driveId, ...d });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/drives/:id (TPO / Admin Update)
apiRouter.put('/drives/:id', authMiddleware, roleMiddleware(['TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const driveId = req.params.id;
    const d = req.body;

    const existingDrive = await db.prepare('SELECT * FROM drives WHERE id = ?').bind(driveId).first<any>();
    if (!existingDrive) {
      return res.status(404).json({ error: 'Drive not found' });
    }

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

    const updateStatements: any[] = [
      db
        .prepare(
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
        )
        .bind(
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

    // Ensure recruiter credentials and user accounts exist
    const cred = await db.prepare('SELECT * FROM drive_credentials WHERE drive_id = ?').bind(driveId).first<any>();
    const defaultCreds = generateRecruiterCredentials(companyName || 'drive', driveId);
    const coordUser = cred?.coordinator_username || defaultCreds.coordinatorUsername;
    const coordPass = cred?.plain_coordinator_password || defaultCreds.coordinatorPassword;
    const hrUser = cred?.hr_username || defaultCreds.hrUsername;
    const hrPass = cred?.plain_hr_password || defaultCreds.hrPassword;

    if (!cred) {
      const coordSalt = generateSalt();
      const coordHash = await hashPassword(coordPass, coordSalt);
      const hrSalt = generateSalt();
      const hrHash = await hashPassword(hrPass, hrSalt);

      updateStatements.push(
        db
          .prepare(
            `INSERT INTO drive_credentials
             (id, drive_id, coordinator_username, coordinator_password_hash, coordinator_salt, hr_username, hr_password_hash, hr_salt, plain_coordinator_password, plain_hr_password)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(`cred_${driveId}`, driveId, coordUser, coordHash, coordSalt, hrUser, hrHash, hrSalt, coordPass, hrPass),
        db
          .prepare(
            `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .bind(`usr_${coordUser}`, coordUser, coordHash, coordSalt, 'COORDINATOR', driveId, companyName, `Coordinator (${companyName})`),
        db
          .prepare(
            `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .bind(`usr_${hrUser}`, hrUser, hrHash, hrSalt, 'HR', driveId, companyName, `HR (${companyName})`)
      );
    } else {
      if (coordUser) {
        updateStatements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            )
            .bind(
              `usr_${coordUser}`,
              coordUser,
              cred.coordinator_password_hash || '',
              cred.coordinator_salt || '',
              'COORDINATOR',
              driveId,
              companyName,
              `Coordinator (${companyName})`
            )
        );
      }
      if (hrUser) {
        updateStatements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, drive_id, company_name, full_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            )
            .bind(
              `usr_${hrUser}`,
              hrUser,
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
        db
          .prepare(
            `UPDATE users
             SET is_active = 0,
                 token_version = COALESCE(token_version, 1) + 1
             WHERE drive_id = ? AND role IN ('HR', 'COORDINATOR')`
          )
          .bind(driveId)
      );
    } else if (status === 'ONGOING' || status === 'UPCOMING') {
      updateStatements.push(
        db
          .prepare(
            `UPDATE users
             SET is_active = 1
             WHERE drive_id = ? AND role IN ('HR', 'COORDINATOR')`
          )
          .bind(driveId)
      );
    }

    if (existingDrive.status === 'DRAFT' && status !== 'DRAFT' && status !== 'CANCELLED' && status !== 'COMPLETED') {
      updateStatements.push(
        db.prepare(
          `INSERT OR IGNORE INTO notification_outbox
           (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
           VALUES (?, ?, NULL, 'DRIVE_NEW', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
        ).bind(
          `ntf_dn_${driveId}`,
          `drive_new:${driveId}`,
          NOTIFICATION_TEMPLATES.DRIVE_NEW.title,
          NOTIFICATION_TEMPLATES.DRIVE_NEW.message
        )
      );
    }

    const touchesPublic = status !== 'DRAFT' || existingDrive.status !== 'DRAFT';
    updateStatements.push(
      ...bumpScopeStatements(db, [SCOPE_TPO, driveScope(driveId), touchesPublic ? SCOPE_PUBLIC : null])
    );

    await db.batch(updateStatements);

    res.json({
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
      status,
      credentials: {
        coordinatorUsername: coordUser,
        coordinatorPassword: coordPass,
        hrUsername: hrUser,
        hrPassword: hrPass,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// ROUNDS ENDPOINTS
// -------------------------------------------------------------

// GET /api/rounds/drive/:driveId
apiRouter.get('/rounds/drive/:driveId', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const drive = await db.prepare('SELECT status FROM drives WHERE id = ?').bind(req.params.driveId).first<any>();
    const { results } = await db
      .prepare('SELECT * FROM rounds WHERE drive_id = ? ORDER BY round_number ASC')
      .bind(req.params.driveId)
      .all<any>();

    const mapped = results.map((r) => ({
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

    if (drive && drive.status !== 'DRAFT') {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    } else {
      res.setHeader('Cache-Control', 'private, no-cache');
    }
    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/rounds (TPO Only)
apiRouter.post('/rounds', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const r = req.body;

    const roundId = r.id || `rnd_${r.driveId}_${Date.now()}`;
    await db.batch([
      db
        .prepare(
          `INSERT OR REPLACE INTO rounds (id, drive_id, round_number, round_name, round_type, description, status, is_final_round, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
        )
        .bind(
          roundId,
          r.driveId,
          r.roundNumber || 1,
          r.roundName,
          r.roundType || 'Technical',
          r.description || '',
          r.status || 'UPCOMING',
          r.isFinalRound ? 1 : 0
        ),
      ...bumpScopeStatements(db, [driveScope(r.driveId), SCOPE_TPO, SCOPE_PUBLIC]),
    ]);

    res.status(201).json({ id: roundId, ...r });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/rounds/:id (TPO Only)
apiRouter.delete('/rounds/:id', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const round = await db.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(req.params.id).first<any>();
    const statements = [
      db.prepare('DELETE FROM rounds WHERE id = ?').bind(req.params.id),
      db.prepare('DELETE FROM batches WHERE round_id = ?').bind(req.params.id),
      db.prepare('DELETE FROM round_candidates WHERE round_id = ?').bind(req.params.id),
      ...bumpScopeStatements(db, [round?.drive_id ? driveScope(round.drive_id) : null, SCOPE_TPO, SCOPE_PUBLIC]),
    ];
    await db.batch(statements);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// APPLICATIONS ENDPOINTS
// -------------------------------------------------------------

// GET /api/applications/drive/:driveId
apiRouter.get('/applications/drive/:driveId', authMiddleware, roleMiddleware(['TPO', 'COORDINATOR', 'HR']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const driveId = req.params.driveId;
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== driveId) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const { results } = await db
      .prepare('SELECT * FROM applications WHERE drive_id = ? ORDER BY applied_at DESC')
      .bind(driveId)
      .all<any>();

    const mapped = results.map((a) => ({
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

    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/applications/apply (Student Zero-Login Application - Atomic & 1000-Concurrent-Safe)
apiRouter.post('/applications/apply', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { driveId, rollNumber, email, phone } = req.body;

    if (!driveId || !rollNumber) {
      return res.status(400).json({ error: 'Drive ID and Roll Number are required' });
    }

    const cleanRoll = rollNumber.trim().toUpperCase();

    // 1. Single consolidated read query with covering indexes
    const row = await db
      .prepare(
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
      )
      .bind(cleanRoll, driveId)
      .first<any>();

    if (!row || !row.drive_id) {
      return res.status(404).json({ error: 'Drive not found' });
    }

    if (row.drive_status === 'CANCELLED' || row.drive_status === 'COMPLETED') {
      return res.status(403).json({ error: `This drive is ${row.drive_status.toLowerCase()} and is no longer accepting applications.` });
    }

    // Strict cutoff deadline
    const deadline = new Date(row.application_deadline);
    if (new Date() >= deadline) {
      return res.status(403).json({ error: 'Applications are closed. Deadline was strictly 00:00 on the drive date.' });
    }

    if (!row.student_id) {
      return res.status(404).json({ error: `Roll number ${cleanRoll} is not found in Student Master DB. Contact TPO office.` });
    }

    if (row.existing_app_id) {
      return res.status(409).json({ error: `Student ${cleanRoll} has already applied to this drive. Duplicate applications prohibited.` });
    }

    // Check Eligibility criteria
    let branches: string[] = [];
    try {
      branches = JSON.parse(row.eligible_branches);
    } catch {
      branches = ['CSE', 'CSIT', 'ECE'];
    }

    const isBranchEligible = branches.some((b: string) => b.trim().toUpperCase() === (row.student_branch || '').trim().toUpperCase());
    const isCgpaEligible = Number(row.student_cgpa) >= Number(row.minimum_cgpa);
    const isBacklogEligible =
      row.backlog_rule === 'NOT_APPLICABLE' ||
      row.backlog_rule === 'Not applicable' ||
      row.backlog_rule === -1 ||
      row.backlog_rule === null ||
      row.backlog_rule === undefined ||
      Number(row.student_backlogs) <= Number(row.backlog_rule);

    const genderOk = isGenderEligible(row.eligible_gender, row.student_gender);
    const isEligible = isBranchEligible && isCgpaEligible && isBacklogEligible && genderOk;

    const appId = `app_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const appEmail = email || row.student_email || `${cleanRoll.toLowerCase()}@college.edu`;
    const appPhone = phone || row.student_phone || '';

    const insertApp = db
      .prepare(
        `INSERT INTO applications
         (id, drive_id, student_id, application_email, application_phone, eligibility_status, eligibility_override, applied_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'))`
      )
      .bind(
        appId,
        driveId,
        row.student_id,
        appEmail,
        appPhone,
        isEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE'
      );

    const batchStatements = [insertApp];

    // If eligible, automatically enroll into Round 1 Candidate Pool
    if (isEligible && row.round1_id) {
      const insertCand = db
        .prepare(
          `INSERT OR IGNORE INTO round_candidates (id, drive_id, round_id, student_id, application_id, entry_status, created_at)
           VALUES (?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))`
        )
        .bind(`cand_${row.round1_id}_${row.student_id}`, driveId, row.round1_id, row.student_id, appId);
      batchStatements.push(insertCand);
    }

    batchStatements.push(...bumpScopeStatements(db, [driveScope(driveId), SCOPE_TPO]));

    let batchSuccess = false;
    let lastBatchError: any = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await db.batch(batchStatements);
        batchSuccess = true;
        break;
      } catch (err: any) {
        lastBatchError = err;
        const msg = (err.message || '').toLowerCase();
        if (msg.includes('unique') || msg.includes('constraint') || msg.includes('applications.drive_id')) {
          return res.status(409).json({ error: `Student ${cleanRoll} has already applied to this drive.` });
        }
        if (attempt < 3 && (msg.includes('locked') || msg.includes('busy') || msg.includes('sqlite_busy') || msg.includes('timeout'))) {
          const jitterMs = 30 + Math.floor(Math.random() * 70) * attempt;
          await new Promise((resolve) => setTimeout(resolve, jitterMs));
          continue;
        }
        break;
      }
    }

    if (!batchSuccess) {
      return res.status(500).json({ error: lastBatchError?.message || 'Database busy. Please tap submit once more.' });
    }

    res.status(201).json({
      success: true,
      applicationId: appId,
      eligibilityStatus: isEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE',
      student: {
        id: row.student_id,
        rollNumber: row.roll_number,
        fullName: row.full_name,
      },
      reasons: !isEligible ? {
        branch: isBranchEligible,
        cgpa: isCgpaEligible,
        backlogs: isBacklogEligible,
      } : undefined,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/applications/:id/override (TPO Only)
apiRouter.post('/applications/:id/override', authMiddleware, roleMiddleware(['TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const appId = req.params.id;
    const cleanReason = String(req.body?.reason || '').trim();
    if (!cleanReason) {
      return res.status(400).json({ error: 'Reason is required for TPO eligibility override' });
    }

    const app = await db.prepare('SELECT * FROM applications WHERE id = ?').bind(appId).first<any>();
    if (!app) return res.status(404).json({ error: 'Application not found' });

    // Add to Round 1 candidate pool and bump scoped revisions atomically
    const round1 = await db
      .prepare('SELECT id FROM rounds WHERE drive_id = ? AND round_number = 1')
      .bind(app.drive_id)
      .first<any>();

    const overrideStatements = [
      db
        .prepare(
          `UPDATE applications
           SET eligibility_status = 'ELIGIBLE', eligibility_override = 1, override_reason = ?, override_by = ?, override_at = datetime('now')
           WHERE id = ?`
        )
        .bind(cleanReason, req.user?.username || 'TPO', appId),
    ];

    if (round1) {
      overrideStatements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO round_candidates (id, drive_id, round_id, student_id, application_id, entry_status, created_at)
             VALUES (?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))`
          )
          .bind(`cand_${round1.id}_${app.student_id}`, app.drive_id, round1.id, app.student_id, appId)
      );
    }
    overrideStatements.push(...bumpScopeStatements(db, [driveScope(app.drive_id), SCOPE_TPO]));

    await db.batch(overrideStatements);

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// BATCHES & CANDIDATES ENDPOINTS
// -------------------------------------------------------------

// GET /api/rounds/:roundId/candidates
apiRouter.get('/rounds/:roundId/candidates', authMiddleware, roleMiddleware(['TPO', 'COORDINATOR', 'HR']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const roundId = req.params.roundId;
    const round = await db.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
    if (!round) return res.status(404).json({ error: 'Round not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== round.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const { results } = await db
      .prepare('SELECT * FROM round_candidates WHERE round_id = ?')
      .bind(roundId)
      .all<any>();

    const mapped = results.map((rc) => ({
      id: rc.id,
      driveId: rc.drive_id,
      roundId: rc.round_id,
      studentId: rc.student_id,
      applicationId: rc.application_id,
      entryStatus: rc.entry_status,
      sourceRoundId: rc.source_round_id,
      createdAt: rc.created_at,
    }));

    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/batches/round/:roundId
apiRouter.get('/batches/round/:roundId', authMiddleware, roleMiddleware(['TPO', 'COORDINATOR', 'HR']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const roundId = req.params.roundId;
    const round = await db.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
    if (!round) return res.status(404).json({ error: 'Round not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== round.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const { results } = await db
      .prepare('SELECT * FROM batches WHERE round_id = ? ORDER BY created_at ASC')
      .bind(roundId)
      .all<any>();

    const mapped = results.map((b) => ({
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

    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/batches (Coordinator & TPO)
apiRouter.post('/batches', authMiddleware, roleMiddleware(['COORDINATOR', 'TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const { roundId, driveId, batchName, capacityType, capacity, id, status } = req.body;

    if (!roundId || !batchName) {
      return res.status(400).json({ error: 'Round ID and Batch Name are required' });
    }

    const round = await db.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(roundId).first<any>();
    if (!round) return res.status(404).json({ error: 'Round not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== round.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }
    const actualDriveId = round.drive_id || driveId;

    const batchId = id || `btch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    let targetStatus = (status === 'DRAFT' || status === 'ACTIVE' || status === 'OPEN') ? status : 'OPEN';

    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO batches (id, round_id, drive_id, batch_name, capacity_type, capacity, status, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .bind(
            batchId,
            roundId,
            actualDriveId,
            batchName,
            capacityType || 'LIMITED',
            capacityType === 'LIMITED' ? Number(capacity) || 30 : null,
            targetStatus,
            req.user?.username || 'Coordinator'
          ),
        ...bumpScopeStatements(db, [driveScope(actualDriveId), SCOPE_TPO]),
      ]);
    } catch (insertErr: any) {
      if (insertErr?.message?.includes('CHECK constraint failed') && targetStatus === 'OPEN') {
        targetStatus = 'ACTIVE';
        await db.batch([
          db
            .prepare(
              `INSERT INTO batches (id, round_id, drive_id, batch_name, capacity_type, capacity, status, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, datetime('now'))`
            )
            .bind(
              batchId,
              roundId,
              actualDriveId,
              batchName,
              capacityType || 'LIMITED',
              capacityType === 'LIMITED' ? Number(capacity) || 30 : null,
              req.user?.username || 'Coordinator'
            ),
          ...bumpScopeStatements(db, [driveScope(actualDriveId), SCOPE_TPO]),
        ]);
      } else {
        throw insertErr;
      }
    }

    res.status(201).json({ id: batchId, roundId, driveId: actualDriveId, batchName, capacityType, capacity, status: targetStatus });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/batches/:id (Coordinator & TPO)
apiRouter.delete('/batches/:id', authMiddleware, roleMiddleware(['COORDINATOR', 'TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const batch = await db.prepare('SELECT drive_id, status FROM batches WHERE id = ?').bind(req.params.id).first<any>();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }
    if (batch.status === 'SUBMITTED') {
      return res.status(403).json({ error: 'Rule 21: Cannot delete a frozen/submitted batch' });
    }

    await db.batch([
      db.prepare('DELETE FROM batch_students WHERE batch_id = ?').bind(req.params.id),
      db.prepare('DELETE FROM evaluations WHERE batch_id = ?').bind(req.params.id),
      db.prepare('DELETE FROM round_results WHERE batch_id = ?').bind(req.params.id),
      db.prepare('DELETE FROM batches WHERE id = ?').bind(req.params.id),
      ...bumpScopeStatements(db, [driveScope(batch.drive_id), SCOPE_TPO]),
    ]);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/batches/:id/students
apiRouter.get('/batches/:id/students', authMiddleware, roleMiddleware(['TPO', 'COORDINATOR', 'HR']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const batchId = req.params.id;
    const batch = await db.prepare('SELECT drive_id FROM batches WHERE id = ?').bind(batchId).first<any>();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const { results } = await db
      .prepare('SELECT * FROM batch_students WHERE batch_id = ?')
      .bind(batchId)
      .all<any>();

    const mapped = results.map((bs) => ({
      id: bs.id,
      batchId: bs.batch_id,
      roundId: bs.round_id,
      driveId: bs.drive_id,
      studentId: bs.student_id,
      assignedAt: bs.assigned_at,
    }));

    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/batches/:id/assign (Atomic SQL Capacity & Uniqueness Guard + Chunked D1 Queries)
apiRouter.post('/batches/:id/assign', authMiddleware, roleMiddleware(['COORDINATOR', 'TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const batchId = req.params.id;
    const rawStudentIds: string[] = Array.isArray(req.body?.studentIds) ? req.body.studentIds : [];
    const studentIds = Array.from(new Set(rawStudentIds.map((s) => String(s || '').trim()).filter(Boolean)));

    if (studentIds.length === 0) {
      return res.status(400).json({ error: 'studentIds array is required' });
    }

    const batch = await db.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }
    if (batch.status === 'SUBMITTED') {
      return res.status(403).json({ error: 'Batch is frozen and read-only' });
    }

    // Current count pre-check for friendly error message (real enforcement is atomic inside SQL below)
    const currentCountRow = await db
      .prepare('SELECT COUNT(*) as count FROM batch_students WHERE batch_id = ?')
      .bind(batchId)
      .first<{ count: number }>();
    const currentCount = currentCountRow ? Number(currentCountRow.count) : 0;

    if (batch.capacity_type === 'LIMITED' && batch.capacity !== null) {
      if (currentCount + studentIds.length > Number(batch.capacity)) {
        return res.status(400).json({
          error: `Capacity exceeded! Batch limit is ${batch.capacity}. Currently assigned: ${currentCount}. Attempting to add: ${studentIds.length}.`,
        });
      }
    }

    // Chunked pre-validation of candidates already assigned in this round (D1 max 100 params/query)
    const assignedSet = new Set<string>();
    for (const idChunk of chunkArray(studentIds)) {
      const placeholders = idChunk.map(() => '?').join(',');
      const existingRows = await db
        .prepare(`SELECT student_id FROM batch_students WHERE round_id = ? AND student_id IN (${placeholders})`)
        .bind(batch.round_id, ...idChunk)
        .all<{ student_id: string }>();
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
      const assignStatements = validStudentIds.map((sId: string) =>
        db.prepare(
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
          `bs_${batchId}_${sId}`,
          batchId,
          batch.round_id,
          batch.drive_id,
          sId,
          batchId,
          batchId,
          batchId,
          batchId,
          batch.round_id,
          sId
        )
      );

      for (const stmtChunk of chunkArray(assignStatements, 80)) {
        const results = await db.batch(stmtChunk);
        for (const r of results || []) {
          added += Number(r?.meta?.changes || 0);
        }
      }

      if (added > 0) {
        await db.batch(bumpScopeStatements(db, [driveScope(batch.drive_id), SCOPE_TPO]));
      }
      if (added < validStudentIds.length) {
        errors.push(`${validStudentIds.length - added} student(s) could not be added due to batch capacity or concurrent assignment.`);
      }
    }

    res.json({ success: true, added, errors });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/batches/:id/remove (Remove Student from Batch)
apiRouter.post('/batches/:id/remove', authMiddleware, roleMiddleware(['COORDINATOR', 'TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const batchId = req.params.id;
    const { studentId } = req.body;

    const batch = await db.prepare('SELECT drive_id, status FROM batches WHERE id = ?').bind(batchId).first<any>();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }
    if (batch.status === 'SUBMITTED') {
      return res.status(403).json({ error: 'Batch is frozen' });
    }

    await db.batch([
      db.prepare('DELETE FROM batch_students WHERE batch_id = ? AND student_id = ?').bind(batchId, studentId),
      ...bumpScopeStatements(db, [driveScope(batch.drive_id), SCOPE_TPO]),
    ]);

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// EVALUATIONS & HR BATCH SUBMISSION (RULE 17, 18, 21, 22)
// -------------------------------------------------------------

// GET /api/evaluations/batch/:batchId
apiRouter.get('/evaluations/batch/:batchId', authMiddleware, roleMiddleware(['TPO', 'HR']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const batch = await db.prepare('SELECT drive_id FROM batches WHERE id = ?').bind(req.params.batchId).first<any>();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const { results } = await db
      .prepare('SELECT * FROM evaluations WHERE batch_id = ?')
      .bind(req.params.batchId)
      .all<any>();

    const mapped = results.map((e) => ({
      id: e.id,
      batchId: e.batch_id,
      roundId: e.round_id,
      studentId: e.student_id,
      action: e.action,
      notes: e.notes,
      evaluatedAt: e.evaluated_at,
      evaluatedBy: e.evaluated_by,
    }));

    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/round-results/round/:roundId
apiRouter.get('/round-results/round/:roundId', authMiddleware, roleMiddleware(['TPO', 'COORDINATOR', 'HR']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const round = await db.prepare('SELECT drive_id FROM rounds WHERE id = ?').bind(req.params.roundId).first<any>();
    if (!round) return res.status(404).json({ error: 'Round not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== round.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const { results } = await db
      .prepare('SELECT * FROM round_results WHERE round_id = ?')
      .bind(req.params.roundId)
      .all<any>();

    const mapped = results.map((rr) => ({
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

    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/evaluations/bulk (HR In-flight Decisions)
apiRouter.post('/evaluations/bulk', authMiddleware, roleMiddleware(['HR', 'TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const batchId = String(req.body?.batchId || '');
    const decisions = Array.isArray(req.body?.decisions) ? req.body.decisions : [];
    if (!batchId || decisions.length === 0 || decisions.length > 500) {
      return res.status(400).json({ error: 'batchId and 1–500 decisions are required' });
    }

    const batch = await db.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }
    const round = await db.prepare('SELECT * FROM rounds WHERE id = ?').bind(batch.round_id).first<any>();
    if (!round) return res.status(404).json({ error: 'Round not found' });

    const latestByStudent = new Map<string, 'SELECT' | 'HOLD' | 'NONE'>();
    for (const item of decisions) {
      const studentId = String(item?.studentId || '');
      const action = item?.action;
      if (!studentId || !['SELECT', 'HOLD', 'NONE'].includes(action)) {
        return res.status(400).json({ error: 'Each decision requires a studentId and SELECT, HOLD, or NONE action' });
      }
      if (round.is_final_round && action === 'HOLD') {
        return res.status(400).json({ error: 'HOLD is not permitted in the Final Round' });
      }
      latestByStudent.set(studentId, action);
    }

    // Chunked membership verification (replaces N+1 per-student queries)
    const students = Array.from(latestByStudent.keys());
    const memberSet = new Set<string>();
    for (const studentChunk of chunkArray(students)) {
      const placeholders = studentChunk.map(() => '?').join(',');
      const { results } = await db
        .prepare(`SELECT student_id FROM batch_students WHERE batch_id = ? AND student_id IN (${placeholders})`)
        .bind(batchId, ...studentChunk)
        .all<{ student_id: string }>();
      for (const row of results || []) {
        memberSet.add(row.student_id);
      }
    }
    if (memberSet.size !== students.length) {
      return res.status(400).json({ error: 'Every student must belong to the specified batch' });
    }

    const statements = Array.from(latestByStudent.entries()).map(([studentId, action]) => {
      if (action === 'NONE') {
        return db.prepare('DELETE FROM evaluations WHERE batch_id = ? AND student_id = ?').bind(batchId, studentId);
      }
      return db.prepare(
        `INSERT OR REPLACE INTO evaluations (id, batch_id, round_id, student_id, action, notes, evaluated_at, evaluated_by)
         VALUES (?, ?, ?, ?, ?, '', datetime('now'), ?)`
      ).bind(`eval_${batchId}_${studentId}`, batchId, batch.round_id, studentId, action, req.user?.username || 'HR');
    });
    statements.push(...bumpScopeStatements(db, [driveScope(batch.drive_id), SCOPE_TPO]));
    await db.batch(statements);
    return res.json({ success: true, savedCount: latestByStudent.size });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/evaluations (HR In-flight Decision)
apiRouter.post('/evaluations', authMiddleware, roleMiddleware(['HR', 'TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const { batchId, roundId, studentId, action, notes } = req.body;

    const batch = await db.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
    if (!batch) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const membership = await db.prepare('SELECT id FROM batch_students WHERE batch_id = ? AND student_id = ?').bind(batchId, studentId).first<any>();
    if (!membership) {
      return res.status(400).json({ error: 'Student is not assigned to this batch' });
    }

    const effectiveRoundId = roundId || batch.round_id;
    const round = await db.prepare('SELECT is_final_round FROM rounds WHERE id = ?').bind(effectiveRoundId).first<any>();
    // Rule 22: HOLD is disabled in Final Round
    if (round?.is_final_round && action === 'HOLD') {
      return res.status(400).json({ error: 'Rule 22: HOLD is not permitted in the Final Round' });
    }

    if (!action || action === 'NONE') {
      await db.batch([
        db.prepare('DELETE FROM evaluations WHERE batch_id = ? AND student_id = ?').bind(batchId, studentId),
        ...bumpScopeStatements(db, [driveScope(batch.drive_id), SCOPE_TPO]),
      ]);
      return res.json({ success: true, action: 'NONE' });
    }

    await db.batch([
      db
        .prepare(
          `INSERT OR REPLACE INTO evaluations (id, batch_id, round_id, student_id, action, notes, evaluated_at, evaluated_by)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?)`
        )
        .bind(
          `eval_${batchId}_${studentId}`,
          batchId,
          effectiveRoundId,
          studentId,
          action,
          notes || '',
          req.user?.username || 'HR'
        ),
      ...bumpScopeStatements(db, [driveScope(batch.drive_id), SCOPE_TPO]),
    ]);

    res.json({ success: true, action });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/batches/:id/submit (HR Submit & Freeze Batch - Rules 17, 18, 21, 22, 23)
apiRouter.post('/batches/:id/submit', authMiddleware, roleMiddleware(['HR', 'TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const batchId = req.params.id;

    const batch = await db.prepare('SELECT * FROM batches WHERE id = ?').bind(batchId).first<any>();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    if (req.user?.role !== 'TPO' && req.user?.driveId && req.user.driveId !== batch.drive_id) {
      return res.status(403).json({ error: 'Forbidden: Cross-drive operations are prohibited' });
    }

    const round = await db.prepare('SELECT * FROM rounds WHERE id = ?').bind(batch.round_id).first<any>();
    const isFinal = Boolean(round?.is_final_round);

    // Get all students in this batch
    const { results: batchStudents } = await db
      .prepare('SELECT student_id FROM batch_students WHERE batch_id = ?')
      .bind(batchId)
      .all<{ student_id: string }>();

    // Get evaluations recorded by HR
    const { results: evals } = await db
      .prepare('SELECT * FROM evaluations WHERE batch_id = ?')
      .bind(batchId)
      .all<any>();

    const evalMap = new Map(evals.map((e) => [e.student_id, e]));

    // Find next round if not final — fetch ONLY applications for students in this batch
    let nextRound: any = null;
    let appMap = new Map<string, string>();
    if (!isFinal && round) {
      nextRound = await db
        .prepare('SELECT * FROM rounds WHERE drive_id = ? AND round_number = ?')
        .bind(batch.drive_id, round.round_number + 1)
        .first<any>();
      if (nextRound) {
        const { results: driveApps } = await db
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
    const { results: existingRoundResults } = await db
      .prepare('SELECT student_id, result FROM round_results WHERE round_id = ?')
      .bind(batch.round_id)
      .all<any>();
    const prevResultMap = new Map((existingRoundResults || []).map((r: any) => [r.student_id, String(r.result || '')]));

    // Parameterized chunked student lookup (eliminates string interpolation & respects D1 100-param limit)
    const studentMap = new Map<string, any>();
    if (batchStudents.length > 0) {
      const studentIds = batchStudents.map((b) => b.student_id);
      for (const idChunk of chunkArray(studentIds)) {
        const placeholders = idChunk.map(() => '?').join(',');
        const { results: studentsList } = await db
          .prepare(`SELECT id, roll_number, full_name, branch FROM students WHERE id IN (${placeholders})`)
          .bind(...idChunk)
          .all<any>();
        for (const s of studentsList || []) {
          studentMap.set(s.id, s);
        }
      }
    }

    const hrUser = req.user?.username || 'HR';
    const drive = await db.prepare('SELECT * FROM drives WHERE id = ?').bind(batch.drive_id).first<any>();

    let selectedCount = 0;
    let holdCount = 0;
    let rejectedCount = 0;
    let placedCount = 0;

    const atomicBatchStatements: any[] = [];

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

      // Persist application lifecycle state in the same atomic transaction as round results.
      const applicationStatus = isFinal
        ? (action === 'SELECT' ? 'PLACED' : 'REJECTED')
        : (action === 'SELECT' || (action === 'HOLD' && !isFinal) ? 'ACTIVE' : 'REJECTED');
      atomicBatchStatements.push(
        db.prepare('UPDATE applications SET status = ? WHERE drive_id = ? AND student_id = ?')
          .bind(applicationStatus, batch.drive_id, studentId)
      );

      atomicBatchStatements.push(
        db.prepare(
          `INSERT INTO round_results (id, round_id, drive_id, batch_id, student_id, result, notes, finalized_at, finalized_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
           ON CONFLICT(round_id, student_id) DO UPDATE SET
             batch_id = excluded.batch_id,
             result = excluded.result,
             notes = excluded.notes,
             finalized_at = datetime('now'),
             finalized_by = excluded.finalized_by`
        ).bind(resultId, batch.round_id, batch.drive_id, batchId, studentId, outcome, evaluation?.notes || '', hrUser)
      );

      if (action === 'SELECT' || (action === 'HOLD' && !isFinal)) {
        if (action === 'SELECT' && prevResultMap.get(studentId) !== 'SELECTED') {
          const studentForNotify = studentMap.get(studentId);
          if (studentForNotify?.roll_number) {
            const targetKey = isFinal ? 'final' : (nextRound?.id || batch.round_id);
            const eventKey = `round_adv:${batch.drive_id}:${targetKey}:${studentId}`;
            const roundCopy = formatRoundAdvancedNotification(round, nextRound);
            atomicBatchStatements.push(
              db.prepare(
                `INSERT OR IGNORE INTO notification_outbox
                 (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
                 VALUES (?, ?, ?, 'ROUND_ADVANCED', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
              ).bind(
                `ntf_ra_${batch.drive_id}_${targetKey}_${studentId}`,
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
            db.prepare(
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
              db.prepare(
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
        // If rejected / deselected
        if (isFinal) {
          atomicBatchStatements.push(
            db.prepare('DELETE FROM placements WHERE drive_id = ? AND student_id = ?').bind(batch.drive_id, studentId)
          );
        } else if (nextRound) {
          atomicBatchStatements.push(
            db.prepare('DELETE FROM round_candidates WHERE round_id = ? AND student_id = ?').bind(nextRound.id, studentId)
          );
        }
      }
    }

    // Freeze batch (Rule 21) and bump scoped revisions atomically
    atomicBatchStatements.push(
      db.prepare("UPDATE batches SET status = 'SUBMITTED', submitted_at = datetime('now'), submitted_by = ? WHERE id = ?")
        .bind(hrUser, batchId),
      ...bumpScopeStatements(db, [driveScope(batch.drive_id), SCOPE_TPO, isFinal ? SCOPE_PUBLIC : null])
    );

    // Execute entire submission atomically
    await db.batch(atomicBatchStatements);

    res.json({
      success: true,
      batchId,
      status: 'SUBMITTED',
      selectedCount,
      holdCount,
      rejectedCount,
      placedCount,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// PLACEMENTS ENDPOINTS
// -------------------------------------------------------------

// GET /api/placements (Public)
apiRouter.get('/placements', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const driveId = req.query.driveId ? String(req.query.driveId) : null;

    let sql = 'SELECT * FROM placements WHERE drive_id IN (SELECT id FROM drives)';
    const params: any[] = [];
    if (driveId) {
      sql += ' AND drive_id = ?';
      params.push(driveId);
    }
    sql += ' ORDER BY placed_at DESC';

    const { results } = await db.prepare(sql).bind(...params).all<any>();

    const mapped = results.map((p) => ({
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

    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    res.json(mapped);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// DATA RETENTION & ARCHIVES (RULE 30, 31, 32)
// -------------------------------------------------------------

// GET /api/archives
apiRouter.get('/archives', authMiddleware, roleMiddleware(['TPO']), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { results } = await db.prepare('SELECT * FROM drive_archives ORDER BY archived_at DESC').all<any>();
    res.json(results);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/drives/:id/purge (Permanent Drive Purge - Preserving Student Master DB)
apiRouter.delete('/drives/:id/purge', authMiddleware, roleMiddleware(['TPO']), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDatabase();
    const driveId = req.params.id;

    const drive = await db.prepare('SELECT * FROM drives WHERE id = ?').bind(driveId).first<any>();
    if (!drive) return res.status(404).json({ error: 'Drive not found' });

    // Record in archives table and purge all drive-scoped records atomically
    const archiveId = `arch_${Date.now()}`;
    const purgeStatements = [
      db.prepare(
        `INSERT INTO drive_archives (id, drive_id, company_name, drive_date, archive_filename, archived_at, archived_by, metadata_json)
         VALUES (?, ?, ?, ?, ?, datetime('now'), ?, ?)`
      ).bind(
        archiveId,
        driveId,
        drive.company_name,
        drive.drive_date,
        `IRON_ARCHIVE_${drive.company_name.replace(/[^a-zA-Z0-9]/g, '_')}_${drive.drive_date}.zip`,
        req.user?.username || 'TPO',
        JSON.stringify(drive)
      ),
      db.prepare('DELETE FROM placements WHERE drive_id = ? OR source_round_id IN (SELECT id FROM rounds WHERE drive_id = ?)').bind(driveId, driveId),
      db.prepare('DELETE FROM evaluations WHERE round_id IN (SELECT id FROM rounds WHERE drive_id = ?) OR batch_id IN (SELECT id FROM batches WHERE drive_id = ?)').bind(driveId, driveId),
      db.prepare('DELETE FROM round_results WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?) OR batch_id IN (SELECT id FROM batches WHERE drive_id = ?)').bind(driveId, driveId, driveId),
      db.prepare('DELETE FROM batch_students WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?) OR batch_id IN (SELECT id FROM batches WHERE drive_id = ?)').bind(driveId, driveId, driveId),
      db.prepare('DELETE FROM batches WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?)').bind(driveId, driveId),
      db.prepare('DELETE FROM round_candidates WHERE drive_id = ? OR round_id IN (SELECT id FROM rounds WHERE drive_id = ?)').bind(driveId, driveId),
      db.prepare('DELETE FROM applications WHERE drive_id = ?').bind(driveId),
      db.prepare('DELETE FROM rounds WHERE drive_id = ?').bind(driveId),
      db.prepare('DELETE FROM drive_credentials WHERE drive_id = ?').bind(driveId),
      db.prepare('DELETE FROM password_change_logs WHERE user_id IN (SELECT id FROM users WHERE drive_id = ?)').bind(driveId),
      db.prepare('DELETE FROM users WHERE drive_id = ?').bind(driveId),
      db.prepare('DELETE FROM drives WHERE id = ?').bind(driveId),
      ...bumpScopeStatements(db, [SCOPE_PUBLIC, SCOPE_TPO, driveScope(driveId)]),
    ];

    await db.batch(purgeStatements);

    res.json({ success: true, archiveId });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// STANDALONE PWA PUSH NOTIFICATIONS (PRIVACY-SAFE, ZERO STUDENT LOGIN)
// -------------------------------------------------------------

apiRouter.get('/notifications/config', (_req: Request, res: Response) => {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    pushEnabled: Boolean(publicKey),
    vapidPublicKey: publicKey || null,
  });
});

apiRouter.post('/notifications/lookup', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const cleanRoll = String(req.body?.rollNumber || '').trim().toUpperCase();
    if (!cleanRoll || cleanRoll.length > 32) {
      return res.status(400).json({ error: 'Valid roll number is required.' });
    }

    const clientIp = req.headers['cf-connecting-ip']?.toString() || req.ip || 'anon';
    const limitCheck = checkCampusLookupRateLimit(clientIp, cleanRoll);
    if (!limitCheck.allowed) {
      if (limitCheck.retryAfterSec) res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
      return res.status(429).json({ error: limitCheck.reason || 'Too many lookup requests. Please wait.' });
    }

    const student = await db
      .prepare('SELECT roll_number, full_name, branch FROM students WHERE UPPER(roll_number) = ?')
      .bind(cleanRoll)
      .first<any>();

    if (!student) {
      return res.status(404).json({ error: 'Roll number not found in Student Master DB.' });
    }

    res.json({
      rollNumber: String(student.roll_number).toUpperCase(),
      fullName: student.full_name,
      branch: student.branch,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/notifications/register', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const cleanRoll = String(req.body?.rollNumber || '').trim().toUpperCase();
    if (!cleanRoll || cleanRoll.length > 32) {
      return res.status(400).json({ error: 'Valid roll number is required.' });
    }

    const clientIp = req.headers['cf-connecting-ip']?.toString() || req.ip || 'anon';
    const limitCheck = checkCampusLookupRateLimit(clientIp, cleanRoll);
    if (!limitCheck.allowed) {
      if (limitCheck.retryAfterSec) res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
      return res.status(429).json({ error: limitCheck.reason || 'Too many requests. Please wait.' });
    }

    const validated = validatePushSubscriptionInput(req.body?.subscription);
    if (validated.ok === false) {
      return res.status(400).json({ error: validated.error });
    }
    const { endpoint, p256dh, auth: authKey } = validated.subscription;

    const student = await db
      .prepare('SELECT roll_number FROM students WHERE UPPER(roll_number) = ?')
      .bind(cleanRoll)
      .first<any>();
    if (!student) {
      return res.status(404).json({ error: 'Roll number not found in Student Master DB.' });
    }
    const canonicalRoll = String(student.roll_number).toUpperCase();

    const existingEndpointOwner = await db
      .prepare('SELECT student_roll_number FROM student_notification_subscriptions WHERE endpoint = ?')
      .bind(endpoint)
      .first<any>();
    if (existingEndpointOwner && String(existingEndpointOwner.student_roll_number).toUpperCase() !== canonicalRoll) {
      return res.status(409).json({
        error: 'This device is already registered under a different roll number. Disable alerts on this device first before registering another roll number.',
      });
    }

    const existingRoll = await db
      .prepare('SELECT endpoint FROM student_notification_subscriptions WHERE student_roll_number = ?')
      .bind(canonicalRoll)
      .first<any>();
    const replacedPreviousDevice = Boolean(existingRoll && existingRoll.endpoint !== endpoint);

    try {
      await db
        .prepare(
          `INSERT INTO student_notification_subscriptions
           (student_roll_number, endpoint, p256dh, auth, created_at, updated_at, is_active)
           VALUES (?, ?, ?, ?, datetime('now'), datetime('now'), 1)
           ON CONFLICT(student_roll_number) DO UPDATE SET
             endpoint = excluded.endpoint,
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             updated_at = datetime('now'),
             is_active = 1`
        )
        .bind(canonicalRoll, endpoint, p256dh, authKey)
        .run();
    } catch (dbErr: any) {
      if (String(dbErr?.message || '').toUpperCase().includes('UNIQUE')) {
        return res.status(409).json({ error: 'This device endpoint is already linked to another roll number.' });
      }
      throw dbErr;
    }

    res.json({
      success: true,
      rollNumber: canonicalRoll,
      replacedPreviousDevice,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/notifications/unregister', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const endpoint = String(req.body?.endpoint || '').trim();
    if (!endpoint || endpoint.length > 2048) {
      return res.status(400).json({ error: 'Valid endpoint is required.' });
    }
    await db.prepare('DELETE FROM student_notification_subscriptions WHERE endpoint = ?').bind(endpoint).run();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiRouter.get('/notifications/stats', authMiddleware, roleMiddleware(['TPO']), async (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const subCountRow = await db
      .prepare('SELECT COUNT(*) as cnt FROM student_notification_subscriptions WHERE is_active = 1')
      .first<any>();
    const outboxCountRow = await db
      .prepare("SELECT COUNT(*) as cnt FROM notification_outbox WHERE status IN ('PENDING', 'QUEUED', 'PROCESSING')")
      .first<any>();
    res.json({
      activeSubscriptions: Number(subCountRow?.cnt || 0),
      pendingOutbox: Number(outboxCountRow?.cnt || 0),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/notifications/maintenance', authMiddleware, roleMiddleware(['TPO']), async (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const minuteBucket = Math.floor(Date.now() / 60000);
    const eventKey = `sys_maint:${minuteBucket}`;
    const eventId = `ntf_sm_${minuteBucket}`;

    const inserted = await db
      .prepare(
        `INSERT OR IGNORE INTO notification_outbox
         (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
         VALUES (?, ?, NULL, 'SYSTEM_MAINTENANCE', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
      )
      .bind(
        eventId,
        eventKey,
        NOTIFICATION_TEMPLATES.SYSTEM_MAINTENANCE.title,
        NOTIFICATION_TEMPLATES.SYSTEM_MAINTENANCE.message
      )
      .run();

    const alreadySent = !inserted.meta?.changes;

    res.json({
      success: true,
      alreadySent,
      queued: false,
      eventId,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

