// Private Cloudflare Worker: IRON_NOTIFY
// Handles Web Push encryption & delivery via Service Binding, Cloudflare Queue, and scheduled recovery.
// NEVER logs push endpoints, p256dh, auth, VAPID private keys, or student PII.

import { sendWebPush } from './webpush';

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
}

interface QueueMessage<T = any> {
  body: T;
  ack(): void;
  retry(): void;
}

interface MessageBatch<T = any> {
  messages: QueueMessage<T>[];
}

interface QueueProducer<T = any> {
  send(message: T): Promise<void>;
}

export interface Env {
  DB: D1Database;
  NOTIFICATIONS_QUEUE: QueueProducer<{ eventId: string }>;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
}

interface OutboxRow {
  id: string;
  event_key: string;
  student_roll_number: string | null;
  notification_type: 'DRIVE_NEW' | 'DRIVE_UPCOMING' | 'ROUND_ADVANCED' | 'SYSTEM_MAINTENANCE';
  title: string;
  message: string;
  status: string;
  attempts: number;
}

interface SubscriptionRow {
  student_roll_number: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const ALLOWED_TYPES = new Set([
  'DRIVE_NEW',
  'DRIVE_UPCOMING',
  'ROUND_ADVANCED',
  'SYSTEM_MAINTENANCE',
]);

const SUB_BATCH_SIZE = 50;
const SEND_CONCURRENCY = 5;

function getTodayIstDate(): string {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return istNow.toISOString().slice(0, 10);
}

function getTomorrowIstDate(): string {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  istNow.setUTCDate(istNow.getUTCDate() + 1);
  return istNow.toISOString().slice(0, 10);
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await fn(current);
    }
  });
  await Promise.all(workers);
}

export default {
  // Private internal dispatch endpoint (reachable ONLY via Service Binding; workers_dev = false)
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/internal/dispatch') {
      return new Response('Not found', { status: 404 });
    }

    let body: { eventId?: string };
    try {
      body = (await request.json()) as { eventId?: string };
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const eventId = String(body.eventId || '').trim();
    if (!eventId || eventId.length > 128) {
      return Response.json({ error: 'Invalid eventId' }, { status: 400 });
    }

    // Single atomic conditional update (saves a D1 read per dispatch)
    const updated = await env.DB.prepare(
      `UPDATE notification_outbox
       SET status = 'QUEUED', updated_at = datetime('now')
       WHERE id = ? AND status IN ('PENDING', 'FAILED')`
    )
      .bind(eventId)
      .run();

    if (updated.meta?.changes) {
      await env.NOTIFICATIONS_QUEUE.send({ eventId });
    }

    return Response.json({ accepted: Boolean(updated.meta?.changes) }, { status: 202 });
  },

  // Queue consumer — processes outbox events safely, prunes dead endpoints, deletes completed outbox rows
  async queue(batch: MessageBatch<{ eventId: string }>, env: Env): Promise<void> {
    const hasVapid = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
    if (!hasVapid) {
      console.error('[IRON_NOTIFY] Missing VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, or VAPID_SUBJECT');
      for (const msg of batch.messages) {
        msg.retry();
      }
      return;
    }

    const vapid = {
      publicKey: env.VAPID_PUBLIC_KEY.trim(),
      privateKey: env.VAPID_PRIVATE_KEY.trim(),
      subject: env.VAPID_SUBJECT.trim(),
    };

    for (const msg of batch.messages) {
      const eventId = String(msg.body?.eventId || '').trim();
      if (!eventId) {
        msg.ack();
        continue;
      }

      const event = await env.DB.prepare(
        `SELECT id, event_key, student_roll_number, notification_type, title, message, status, attempts
         FROM notification_outbox WHERE id = ?`
      )
        .bind(eventId)
        .first<OutboxRow>();

      if (!event || event.status === 'COMPLETED') {
        // Already processed and retained as a deduplication tombstone
        msg.ack();
        continue;
      }

      if (!ALLOWED_TYPES.has(event.notification_type)) {
        await env.DB.prepare('DELETE FROM notification_outbox WHERE id = ?').bind(eventId).run();
        msg.ack();
        continue;
      }

      const claim = await env.DB.prepare(
        `UPDATE notification_outbox
         SET status = 'PROCESSING', attempts = attempts + 1, updated_at = datetime('now')
         WHERE id = ?
           AND (status IN ('PENDING', 'QUEUED', 'FAILED')
             OR (status = 'PROCESSING' AND updated_at < datetime('now', '-10 minutes')))`
      )
        .bind(eventId)
        .run();

      if (!claim.meta?.changes) {
        // Already claimed by another worker or completed concurrently
        msg.ack();
        continue;
      }

      const payloadJson = JSON.stringify({
        eventId: event.id,
        type: event.notification_type,
        title: event.title,
        body: event.message,
        message: event.message,
      });

      let sawRetryableFailure = false;
      let sentCount = 0;
      let deletedCount = 0;
      let failedCount = 0;

      const handlePushResult = async (
        sub: SubscriptionRow,
        res: Awaited<ReturnType<typeof sendWebPush>>
      ) => {
        if (res.ok) {
          sentCount++;
        } else if (res.shouldDelete) {
          deletedCount++;
          await env.DB.prepare(
            'DELETE FROM student_notification_subscriptions WHERE student_roll_number = ? AND endpoint = ?'
          )
            .bind(sub.student_roll_number, sub.endpoint)
            .run();
        } else {
          failedCount++;
          if (res.shouldRetry) {
            sawRetryableFailure = true;
          }
          console.warn(
            `[IRON_NOTIFY] push failed type=${event.notification_type} code=${res.errorCode || res.status}`
          );
        }
      };

      if (event.notification_type === 'ROUND_ADVANCED') {
        if (event.student_roll_number) {
          const sub = await env.DB.prepare(
            `SELECT student_roll_number, endpoint, p256dh, auth
             FROM student_notification_subscriptions
             WHERE student_roll_number = ? AND is_active = 1`
          )
            .bind(event.student_roll_number.toUpperCase())
            .first<SubscriptionRow>();

          if (sub) {
            const res = await sendWebPush(sub, payloadJson, vapid);
            await handlePushResult(sub, res);
          }
        }
      } else {
        // Broadcast in bounded batches ordered by PK cursor
        let lastRoll = '';
        while (true) {
          const { results: subs } = await env.DB.prepare(
            `SELECT student_roll_number, endpoint, p256dh, auth
             FROM student_notification_subscriptions
             WHERE is_active = 1 AND student_roll_number > ?
             ORDER BY student_roll_number ASC
             LIMIT ?`
          )
            .bind(lastRoll, SUB_BATCH_SIZE)
            .all<SubscriptionRow>();

          if (!subs || subs.length === 0) break;

          await runWithConcurrency(subs, SEND_CONCURRENCY, async (sub) => {
            const res = await sendWebPush(sub, payloadJson, vapid);
            await handlePushResult(sub, res);
          });

          lastRoll = subs[subs.length - 1].student_roll_number;
          if (subs.length < SUB_BATCH_SIZE) break;
        }
      }

      console.log(
        `[IRON_NOTIFY] processed type=${event.notification_type} sent=${sentCount} deleted=${deletedCount} failed=${failedCount}`
      );

      if (sawRetryableFailure && event.attempts < 4) {
        await env.DB.prepare(
          "UPDATE notification_outbox SET status = 'FAILED', updated_at = datetime('now') WHERE id = ?"
        )
          .bind(eventId)
          .run();
        msg.retry();
      } else {
        // Retain processed row as a COMPLETED tombstone so event_key deduplication persists across cron runs
        await env.DB.prepare(
          "UPDATE notification_outbox SET status = 'COMPLETED', updated_at = datetime('now') WHERE id = ?"
        )
          .bind(eventId)
          .run();
        msg.ack();
      }
    }
  },

  // Scheduled recovery & once-only drive reminders (runs every 5 minutes)
  async scheduled(_controller: any, env: Env): Promise<void> {
    // 1. Run tombstone cleanup once per hour instead of every 5 minutes to minimize D1 writes/scans
    if (new Date().getUTCMinutes() < 5) {
      await env.DB.prepare(
        `DELETE FROM notification_outbox
         WHERE (status = 'COMPLETED' AND updated_at < datetime('now', '-30 days'))
            OR (status != 'COMPLETED' AND created_at < datetime('now', '-48 hours'))`
      ).run();
    }

    // 2. Single combined drive query for both tomorrow ("tomorrow") and today ("today") reminders
    // Uses existing DRIVE_UPCOMING notification_type to remain compatible with deployed D1 CHECK constraint.
    const todayIst = getTodayIstDate();
    const tomorrowIst = getTomorrowIstDate();

    const { results: activeDrives } = await env.DB.prepare(
      `SELECT id, drive_date FROM drives
       WHERE drive_date IN (?, ?) AND status IN ('UPCOMING', 'ONGOING')`
    )
      .bind(todayIst, tomorrowIst)
      .all<{ id: string; drive_date: string }>();

    for (const drv of activeDrives || []) {
      const isToday = drv.drive_date === todayIst;
      const spec = isToday
        ? {
            idPrefix: 'ntf_td_',
            keyPrefix: 'drive_today:',
            title: 'IRON Drive Today',
            message: 'A placement drive is ongoing today. Check IRON for details.',
          }
        : {
            idPrefix: 'ntf_up_',
            keyPrefix: 'drive_up:',
            title: 'IRON Drive Tomorrow',
            message: 'A placement drive is scheduled for tomorrow. Check IRON for details.',
          };

      const eventId = `${spec.idPrefix}${drv.id}_${drv.drive_date}`;
      const eventKey = `${spec.keyPrefix}${drv.id}:${drv.drive_date}`;
      const inserted = await env.DB.prepare(
        `INSERT OR IGNORE INTO notification_outbox
         (id, event_key, student_roll_number, notification_type, title, message, status, attempts, created_at, updated_at)
         VALUES (?, ?, NULL, 'DRIVE_UPCOMING', ?, ?, 'PENDING', 0, datetime('now'), datetime('now'))`
      )
        .bind(eventId, eventKey, spec.title, spec.message)
        .run();

      if (inserted.meta?.changes) {
        await env.DB.prepare(
          "UPDATE notification_outbox SET status = 'QUEUED', updated_at = datetime('now') WHERE id = ? AND status = 'PENDING'"
        )
          .bind(eventId)
          .run();
        await env.NOTIFICATIONS_QUEUE.send({ eventId });
      }
    }

    // 3. Re-enqueue stale PENDING / FAILED rows (>2 min) or stuck PROCESSING rows (>10 min)
    const { results: staleRows } = await env.DB.prepare(
      `SELECT id FROM notification_outbox
       WHERE (status IN ('PENDING', 'FAILED') AND updated_at < datetime('now', '-2 minutes'))
          OR (status = 'PROCESSING' AND updated_at < datetime('now', '-10 minutes'))
       LIMIT 25`
    ).all<{ id: string }>();

    for (const row of staleRows || []) {
      await env.DB.prepare(
        "UPDATE notification_outbox SET status = 'QUEUED', updated_at = datetime('now') WHERE id = ?"
      )
        .bind(row.id)
        .run();
      await env.NOTIFICATIONS_QUEUE.send({ eventId: row.id });
    }
  },
};
