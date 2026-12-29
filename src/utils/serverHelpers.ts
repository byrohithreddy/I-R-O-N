// Shared pure server helpers for Express (local/Node) and Cloudflare Pages Functions (Edge/D1)

export const D1_SAFE_PARAM_CHUNK_SIZE = 85; // D1 allows max 100 bound params per SQL statement

export function chunkArray<T>(items: T[], size = D1_SAFE_PARAM_CHUNK_SIZE): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

// Campus-NAT-safe sliding-window rate limiter for public student roll lookup:
// - Generous per-IP cap (120 req/min) so students sharing college Wi-Fi / lab NAT aren't blocked
// - Strict per-(IP + roll) cap (8 req/min) to block automated scraping of a single student
// - Lazy cleanup + max map size guard to prevent unbounded memory growth
const IP_WINDOW_MS = 60 * 1000;
const IP_MAX_REQUESTS = 120;
const ROLL_MAX_REQUESTS = 8;
const MAX_TRACKED_KEYS = 5000;

const ipBuckets = new Map<string, number[]>();
const ipRollBuckets = new Map<string, number[]>();
let lookupOpsCount = 0;

function pruneMap(map: Map<string, number[]>, now: number): void {
  for (const [key, timestamps] of map.entries()) {
    const active = timestamps.filter((t) => now - t < IP_WINDOW_MS);
    if (active.length === 0) {
      map.delete(key);
    } else if (active.length !== timestamps.length) {
      map.set(key, active);
    }
  }
  if (map.size > MAX_TRACKED_KEYS) {
    const excess = map.size - MAX_TRACKED_KEYS;
    let removed = 0;
    for (const key of map.keys()) {
      map.delete(key);
      if (++removed >= excess) break;
    }
  }
}

export function checkCampusLookupRateLimit(ip: string, rollNumber?: string): { allowed: boolean; retryAfterSec?: number; reason?: string } {
  const now = Date.now();
  if (++lookupOpsCount % 250 === 0 || ipBuckets.size > MAX_TRACKED_KEYS || ipRollBuckets.size > MAX_TRACKED_KEYS) {
    pruneMap(ipBuckets, now);
    pruneMap(ipRollBuckets, now);
  }

  const safeIp = (ip || 'anon').slice(0, 64);
  const ipTimes = (ipBuckets.get(safeIp) || []).filter((t) => now - t < IP_WINDOW_MS);
  if (ipTimes.length >= IP_MAX_REQUESTS) {
    ipBuckets.set(safeIp, ipTimes);
    return { allowed: false, retryAfterSec: 30, reason: 'Network lookup limit reached. Please wait a moment and try again.' };
  }

  if (rollNumber) {
    const cleanRoll = rollNumber.trim().toUpperCase().slice(0, 32);
    const pairKey = `${safeIp}::${cleanRoll}`;
    const pairTimes = (ipRollBuckets.get(pairKey) || []).filter((t) => now - t < IP_WINDOW_MS);
    if (pairTimes.length >= ROLL_MAX_REQUESTS) {
      ipRollBuckets.set(pairKey, pairTimes);
      return { allowed: false, retryAfterSec: 60, reason: 'Too many lookups for this roll number. Please wait a minute and try again.' };
    }
    pairTimes.push(now);
    ipRollBuckets.set(pairKey, pairTimes);
  }

  ipTimes.push(now);
  ipBuckets.set(safeIp, ipTimes);
  return { allowed: true };
}

// Scoped revision helpers — replaces the global row-level trigger counter
export const SCOPE_PUBLIC = 'public';
export const SCOPE_STUDENTS = 'students';
export const SCOPE_TPO = 'tpo';
export const driveScope = (driveId: string) => `drive:${driveId}`;

export const BUMP_SCOPE_SQL = `INSERT INTO sync_revisions (scope_key, revision, updated_at)
VALUES (?, 1, datetime('now'))
ON CONFLICT(scope_key) DO UPDATE SET revision = revision + 1, updated_at = datetime('now')`;

export function uniqueScopes(scopes: Array<string | null | undefined>): string[] {
  return Array.from(new Set(scopes.filter((s): s is string => Boolean(s))));
}

export function buildScopedEtag(roleKey: string, revisions: Record<string, number>, scopeKeys: string[]): string {
  const parts = scopeKeys.map((k) => `${k}=${revisions[k] ?? 1}`).join(',');
  return `W/"sync_${roleKey}_${parts}"`;
}

// Gender normalization & eligibility helpers shared by Express & Cloudflare D1
export type NormalizedStudentGender = 'MALE' | 'FEMALE' | 'OTHER';
export type NormalizedEligibleGender = 'ALL' | 'MALE' | 'FEMALE';

export function normalizeGender(raw: unknown): NormalizedStudentGender {
  const clean = String(raw ?? '').trim().toUpperCase();
  if (clean === 'MALE' || clean === 'M' || clean === 'BOY' || clean === 'BOYS' || clean === 'MAN' || clean === 'MEN') {
    return 'MALE';
  }
  if (clean === 'FEMALE' || clean === 'F' || clean === 'GIRL' || clean === 'GIRLS' || clean === 'WOMAN' || clean === 'WOMEN') {
    return 'FEMALE';
  }
  return 'OTHER';
}

export function normalizeEligibleGender(raw: unknown): NormalizedEligibleGender {
  const clean = String(raw ?? 'ALL').trim().toUpperCase();
  if (clean === 'MALE' || clean === 'M' || clean === 'BOYS' || clean === 'MEN') {
    return 'MALE';
  }
  if (clean === 'FEMALE' || clean === 'F' || clean === 'GIRLS' || clean === 'WOMEN') {
    return 'FEMALE';
  }
  return 'ALL';
}

export function isGenderEligible(eligibleGenderRaw: unknown, studentGenderRaw: unknown): boolean {
  const required = normalizeEligibleGender(eligibleGenderRaw);
  if (required === 'ALL') return true;
  return normalizeGender(studentGenderRaw) === required;
}

// ---------------------------------------------------------------------------
// Push Notification Policy Helpers (Shared by Express & Cloudflare D1)
// ---------------------------------------------------------------------------
export type NotificationEventType =
  | 'DRIVE_NEW'
  | 'DRIVE_UPCOMING'
  | 'ROUND_ADVANCED'
  | 'SYSTEM_MAINTENANCE';

export const ALLOWED_NOTIFICATION_TYPES: ReadonlySet<string> = new Set<NotificationEventType>([
  'DRIVE_NEW',
  'DRIVE_UPCOMING',
  'ROUND_ADVANCED',
  'SYSTEM_MAINTENANCE',
]);

export const NOTIFICATION_TEMPLATES: Record<NotificationEventType, { title: string; message: string }> = {
  DRIVE_NEW: {
    title: 'IRON Placement Update',
    message: 'A new placement drive has been published on IRON.',
  },
  DRIVE_UPCOMING: {
    title: 'IRON Drive Tomorrow',
    message: 'A placement drive is scheduled for tomorrow. Check IRON for details.',
  },
  ROUND_ADVANCED: {
    title: 'IRON Recruitment Update',
    message: 'Congratulations! You have been selected for the next round.',
  },
  SYSTEM_MAINTENANCE: {
    title: 'IRON System Notice',
    message: 'IRON is undergoing scheduled maintenance.',
  },
};

export function formatRoundAdvancedNotification(
  round?: {
    round_number?: number | string | null;
    round_name?: string | null;
    is_final_round?: number | boolean | null;
  } | null,
  nextRound?: {
    round_number?: number | string | null;
    round_name?: string | null;
  } | null
): { title: string; message: string } {
  const isFinal = Boolean(round?.is_final_round);
  const currentNum = round?.round_number != null ? Number(round.round_number) : null;
  const rawCurrentName = String(round?.round_name || '').trim();
  const currentLabel =
    currentNum && rawCurrentName
      ? rawCurrentName.toLowerCase().startsWith('round')
        ? rawCurrentName
        : `Round ${currentNum}: ${rawCurrentName}`
      : currentNum
      ? `Round ${currentNum}`
      : rawCurrentName;

  if (isFinal) {
    return {
      title: currentNum ? `IRON Round ${currentNum} Final Update` : 'IRON Final Round Update',
      message: currentLabel
        ? `Congratulations! You have been selected in ${currentLabel}. Open IRON for details.`
        : 'Congratulations! You have been selected in the final round. Open IRON for details.',
    };
  }

  const nextNum = nextRound?.round_number != null ? Number(nextRound.round_number) : null;
  const rawNextName = String(nextRound?.round_name || '').trim();
  const nextLabel =
    nextNum && rawNextName
      ? rawNextName.toLowerCase().startsWith('round')
        ? rawNextName
        : `Round ${nextNum}: ${rawNextName}`
      : nextNum
      ? `Round ${nextNum}`
      : rawNextName;

  const title = currentNum ? `IRON Round ${currentNum} Update` : 'IRON Recruitment Update';

  if (currentLabel && nextLabel) {
    return {
      title,
      message: `Congratulations! You cleared ${currentLabel} and have been selected for ${nextLabel}.`,
    };
  }
  if (currentLabel) {
    return {
      title,
      message: `Congratulations! You have been selected in ${currentLabel} for the next round.`,
    };
  }
  if (nextLabel) {
    return {
      title: 'IRON Recruitment Update',
      message: `Congratulations! You have been selected for ${nextLabel}.`,
    };
  }
  return NOTIFICATION_TEMPLATES.ROUND_ADVANCED;
}

export interface ValidatedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) {
      return true;
    }
  }
  return false;
}

export function validatePushSubscriptionInput(
  raw: unknown
): { ok: true; subscription: ValidatedPushSubscription } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Push subscription object is required.' };
  }
  const sub = raw as any;
  const endpoint = String(sub.endpoint || '').trim();
  const p256dh = String(sub.keys?.p256dh || '').trim();
  const auth = String(sub.keys?.auth || '').trim();

  if (!endpoint || endpoint.length > 2048) {
    return { ok: false, error: 'Invalid push subscription endpoint.' };
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpoint);
  } catch {
    return { ok: false, error: 'Push subscription endpoint must be a valid HTTPS URL.' };
  }
  if (parsedUrl.protocol !== 'https:' || isPrivateOrLoopbackHost(parsedUrl.hostname)) {
    return { ok: false, error: 'Push subscription endpoint must be a public HTTPS push service URL.' };
  }
  if (!p256dh || p256dh.length < 40 || p256dh.length > 200) {
    return { ok: false, error: 'Invalid push encryption key.' };
  }
  if (!auth || auth.length < 16 || auth.length > 100) {
    return { ok: false, error: 'Invalid push authentication key.' };
  }
  return { ok: true, subscription: { endpoint, p256dh, auth } };
}


