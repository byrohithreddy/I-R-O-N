# I.R.O.N. — System Architecture (End-to-End)

> **Integrated Recruitment Operations Navigator**
> Institutional campus-placement platform · React 19 PWA · Cloudflare Pages Functions + D1 · Private Web Push Worker

| | |
|---|---|
| **Repository** | `byrohithreddy/I-R-O-N` |
| **Document scope** | Full system architecture: runtime, data, security, sync, notifications, deployment |
| **Source of truth** | `schema.sql`, `functions/api/[[route]].ts`, `src/server/*`, `src/services/*`, `workers/iron-notify/*` |
| **Stack at a glance** | React 19 · TypeScript · Vite · Tailwind 4 · Cloudflare Pages Functions · D1 (SQLite) · Queues · Web Push |

<a id="toc"></a>

## Table of Contents

| # | Section | Jump |
|---|---|---|
| 1 | Overview & design goals | [Go](#overview) |
| 2 | Architecture pillars | [Go](#pillars) |
| 3 | System context | [Go](#context) |
| 4 | Deployment topology | [Go](#topology) |
| 5 | Technology stack | [Go](#stack) |
| 6 | Request lifecycle | [Go](#request-lifecycle) |
| 7 | Authentication & sessions | [Go](#auth) |
| 8 | Roles & permissions | [Go](#roles) |
| 9 | Data architecture (17 tables) | [Go](#data) |
| 10 | Core domain workflows | [Go](#workflows) |
| 11 | Sync engine (ETag + revisions) | [Go](#sync) |
| 12 | Notifications & PWA | [Go](#notifications) |
| 13 | API reference | [Go](#api) |
| 14 | Security architecture | [Go](#security) |
| 15 | Performance & free-tier tuning | [Go](#performance) |
| 16 | Data retention & archival | [Go](#retention) |
| 17 | Local development runtime | [Go](#local) |
| 18 | Deployment pipeline | [Go](#deploy) |
| 19 | Repository map | [Go](#repo) |
| 20 | Concurrency & verification | [Go](#tests) |
| 21 | Design system | [Go](#design) |
| A | Anchor index | [Go](#anchors) |

---

<a id="overview"></a>

## 1. Overview & Design Goals

I.R.O.N. is a **campus recruitment management platform**. It runs the full placement lifecycle for an institute:

1. TPO admin imports a **permanent Student Master database**.
2. TPO creates a **recruitment drive** with eligibility rules and rounds.
3. Students (no account needed) **apply** with a roll number.
4. **Student Coordinators** split eligible candidates into **batches**.
5. **Company HR** evaluates each batch (`SELECT` / `HOLD`) and **submits** it.
6. Selected candidates are **promoted to the next round**; final-round selections become **permanent placement records**.
7. Drive data is retained for **6 months**, then archived and purged.

### Design goals

| Goal | How the architecture meets it |
|---|---|
| **Zero-cost, zero-server** | Cloudflare Pages + D1 + Queues; no VM, no container, no paid database |
| **High concurrency** | Atomic `db.batch()` writes, `UNIQUE` constraints as the concurrency guard, retry + jitter |
| **Public students without accounts** | Roll-number lookup against the Student Master DB; no signup, no password |
| **Role-scoped access** | JWT + `drive_id` scoping so a Coordinator/HR only ever sees one drive |
| **Free-tier friendly sync** | Scoped revision counters + `ETag` / `304 Not Modified` + jittered polling |
| **Offline-tolerant PWA** | Service worker app-shell cache, localStorage mirror, adaptive resync |
| **No PII in push payloads** | Four fixed notification types only; no names, roll numbers or scores in push |
| **Parity runtimes** | Same API contract on Cloudflare (edge) and Node/Express (local) |

---

<a id="pillars"></a>

## 2. Architecture Pillars

| Layer | Technology & entry point | Responsibility |
|---|---|---|
| **Frontend (Standalone PWA)** | React 19 · TypeScript · Vite · Tailwind 4 — `src/`, `public/sw.js`, `public/manifest.webmanifest` | Role-tailored dashboards, Global & Drive Analytics with funnel graphs, mobile card layouts, ETag sync, install prompt, offline banner, Web Push registration |
| **Edge API runtime** | Cloudflare Pages Functions — `functions/api/[[route]].ts` | `/api/*` REST API, D1 parameterised queries, atomic `db.batch()`, 24 h cookie sessions, non-blocking push dispatch |
| **Local API runtime** | Node.js · Express · `node:sqlite` — `server.ts`, `src/server/routes.ts` | Full API parity, WAL mode, PRAGMAs, PBKDF2/JWT, gzip for JSON > 1 KB |
| **Database** | Cloudflare D1 (SQLite) — `schema.sql` (17 tables) | Single authoritative relational schema: FKs, `CHECK`, `UNIQUE`, scoped revisions, outbox |
| **Async notification engine** | Private Worker `IRON_NOTIFY` — `workers/iron-notify/` · Cloudflare Queues + DLQ | RFC 8291 encryption, VAPID signing, queue consumption, dead-endpoint pruning, 5-min cron recovery |
| **Shared logic core** | Pure TypeScript — `src/utils/serverHelpers.ts` | D1 param chunking (≤ 85), NAT-safe rate limiting, gender normalisation, notification templates, round-aware push copy, ETag builder |

---

<a id="context"></a>

## 3. System Context

```text
+------------------------------+            +--------------------------------------------+
|           ACTORS             |            |              I.R.O.N. PLATFORM             |
|                              |            |                                            |
|  [Student / Public]          |  browse,   |  +--------------------------------------+  |
|   (no account needed)        |  apply,    |  |   React 19 PWA + Service Worker      |  |
|                              |--push----->|  |   (public/sw.js · localStorage)      |  |
|  [TPO Admin]                 |  opt-in    |  +------------------+-------------------+  |
|   drives, students,          |----------->|                     |                      |
|   global & drive analytics   |            |        HTTPS JSON /api/* (ETag + cookie)   |
|                              |            |                     v                      |
|  [Student Coordinator]       |  batches,  |  +--------------------------------------+  |
|   (drive-scoped)             |--assign--->|  |   Cloudflare Pages Function API      |  |
|                              |            |  |   functions/api/[[route]].ts         |  |
|  [Company HR]                |  evaluate, |  +---------+-----------------+----------+  |
|   (drive-scoped)             |--submit--->|            |                 :             |
+------------------------------+            |            | db.batch()      : Service     |
                                            |            v                 : Binding     |
                                            |  +------------------+  +-----v----------+  |
                                            |  | Cloudflare D1    |  | IRON_NOTIFY    |  |
                                            |  | (SQLite,         |  | Worker + Queue |  |
                                            |  |  17 tables)      |  +--------+-------+  |
                                            |  +------------------+           |          |
                                            +---------------------------------|----------+
                                                                              | Web Push
                                                                              | (VAPID)
                                                                              v
                                            +--------------------------------------------+
                                            | Browser Push Service (FCM / Mozilla / APNs)|
                                            +---------------------+----------------------+
                                                                  |
                                                                  | push event
                                                                  v
                                                      [ React PWA (sw.js) ]
```

<details>
<summary>View Mermaid source — System Context</summary>

```mermaid
flowchart LR
    subgraph Actors["Actors"]
        PUB["Student / Public<br/>(no account)"]
        TPO["TPO Admin"]
        COORD["Student Coordinator<br/>(drive-scoped)"]
        HR["Company HR<br/>(drive-scoped)"]
    end

    subgraph IRON["I.R.O.N. Platform"]
        PWA["React PWA<br/>+ Service Worker"]
        API["Pages Function API<br/>/api/*"]
        DB[("Cloudflare D1<br/>17 tables")]
        NOTIFY["IRON_NOTIFY Worker<br/>+ Queue"]
    end

    BROWSER["Browser Push Service<br/>(FCM / Mozilla / APNs)"]

    PUB -->|"browse, apply,<br/>roll lookup, push opt-in"| PWA
    TPO -->|"drives, students,<br/>analytics, archives"| PWA
    COORD -->|"batches, assign"| PWA
    HR -->|"evaluate, submit"| PWA

    PWA -->|"HTTPS JSON /api/*<br/>ETag + cookie session"| API
    API -->|"prepared statements<br/>db.batch()"| DB
    API -.->|"Service Binding<br/>/internal/dispatch"| NOTIFY
    NOTIFY -->|"Web Push (VAPID)"| BROWSER
    BROWSER -->|"push event"| PWA
```

</details>

---

<a id="topology"></a>

## 4. Deployment Topology

```text
[User Browser]
   |   |
   |   +--- HTTPS --------------> [Static assets: dist/ · manifest.webmanifest · sw.js]
   |                                            |
   +------- HTTPS /api/* ------> [Pages Function: functions/api/[[route]].ts]
                                  (Cloudflare Pages project: iron)
                                  Bindings: DB, IRON_NOTIFY, NOTIFICATIONS_QUEUE
                                    |                :                   |
                                    | D1 binding     : Service Binding   | Queue producer
                                    v                :                   v
                          +------------------+       :         +-------------------------+
                          | D1: iron-db      |       :         | Queue:                  |
                          | (binding: DB)    |       :         | iron-notifications      |
                          | 17 tables        |       :         +----+---------------+----+
                          +--------+---------+       :              |               :
                                   ^                 v              |               : max
                                   |     +-----------------------+  |               : retries
                                   |     | Private Worker:       |  |               v
                                   |     | iron-notify           |  |      +------------------+
                                   |     | (workers_dev = false) |  |      | DLQ:             |
                                   |     |                       |  |      | iron-notificati- |
                                   |     | - POST /internal/     |  |      | ons-dlq          |
                                   |     |   dispatch -----------+--+      +------------------+
                                   |     | - queue consumer <----+--+
                                   +-----+ - cron (every 5 min)  |
                               read/     +-----------------------+
                               prune/
                               recover

  [Local dev: Express + node:sqlite (server.ts · src/server/routes.ts)]
       - - - - - - - - same API contract - - - - - - - - - > [Pages Function API]
```

<details>
<summary>View Mermaid source — Deployment Topology</summary>

```mermaid
flowchart TB
    subgraph CF["Cloudflare account"]
        subgraph PAGES["Cloudflare Pages project: iron"]
            STATIC["Static assets<br/>dist/ · manifest · sw.js"]
            FN["Pages Function<br/>functions/api/[[route]].ts<br/>binding DB, IRON_NOTIFY,<br/>NOTIFICATIONS_QUEUE"]
        end

        D1[("D1 database<br/>binding: DB<br/>iron-db · 17 tables")]
        subgraph WK["Private Worker: iron-notify<br/>workers_dev = false"]
            DISP["fetch /internal/dispatch"]
            CONS["queue consumer"]
            CRON["scheduled cron (5 min)"]
        end
        Q["Queue: iron-notifications"]
        DLQ["DLQ: iron-notifications-dlq"]

        STATIC --- FN
        FN -->|"D1 binding"| D1
        FN -.->|"Service Binding"| DISP
        FN -.->|"Queue producer"| Q
        DISP --> Q
        Q --> CONS
        CONS -->|"read outbox,<br/>prune dead subs"| D1
        CONS -.->|"max retries"| DLQ
        CRON -->|"recover stale outbox,<br/>DRIVE_UPCOMING"| D1
    end

    DEV["Local dev: Express + node:sqlite<br/>server.ts · src/server/routes.ts"] -.->|"same API contract"| FN
    USER["Browser"] -->|"HTTPS"| STATIC
    USER -->|"HTTPS /api/*"| FN
```

</details>

**Key bindings**

| Binding | Type | Where | Purpose |
|---|---|---|---|
| `DB` | D1 database | Pages Function | All persistent state |
| `IRON_NOTIFY` | Service binding | Pages Function | Private dispatch endpoint |
| `NOTIFICATIONS_QUEUE` | Queue producer | Pages Function | Fallback dispatch path |
| `JWT_SECRET` | Encrypted secret | Pages Function | HS256 signing |
| `VAPID_PUBLIC_KEY` | Var | Pages + Worker | Push subscription |
| `VAPID_PRIVATE_KEY` | Encrypted secret | Worker only | VAPID ES256 signing |
| `VAPID_SUBJECT` | Var | Worker | Contact URI |

---

<a id="stack"></a>

## 5. Technology Stack

| Concern | Choice | Notes |
|---|---|---|
| UI framework | React 19 + TypeScript | Function components, hooks |
| Build | Vite 8 | `npm run build` → `dist/` |
| Styling | Tailwind CSS 4 | CSS variables for the 4-colour palette |
| Icons | lucide-react | — |
| Animation | motion | — |
| Export | `xlsx`, `jszip` | NAAC/NIRF workbooks, CSV ZIP archive |
| Edge runtime | Cloudflare Pages Functions | Web Crypto, `ctx.waitUntil` |
| Database | Cloudflare D1 (SQLite) | 17 tables, FKs on |
| Local runtime | Express 4 + `node:sqlite` | WAL, busy_timeout, gzip via `node:zlib` |
| Auth | PBKDF2-SHA256 (100k) + HS256 JWT | Web Crypto in both runtimes |
| Push | Web Push RFC 8291 + VAPID | `workers/iron-notify/webpush.ts` |
| Verification | `npm run lint`, `npm run build`, Worker `tsc` | Stress script removed after verification |

---

<a id="request-lifecycle"></a>

## 6. Request Lifecycle

Every `/api/*` call flows through one Pages Function router (`functions/api/[[route]].ts`).

```text
  Browser (React)        Pages Function               D1 (SQLite)             IRON_NOTIFY
        |                      |                           |                       |
   (1)  |--- /api/... -------->|                           |                       |
        |  (iron_session /     |                           |                       |
        |   Bearer token)      |-- OPTIONS? -> CORS        |                       |
        |                      |-- parse path + method     |                       |
        |                      |-- extract token           |                       |
        |                      |-- verify HS256 + exp      |                       |
   (2)  |                      |-- SELECT user ----------->|                       |
        |                      |   (is_active,             |                       |
        |                      |    token_version,         |                       |
        |                      |    role, drive_id)        |                       |
        |                      |<-- user row --------------|                       |
        |                      |                           |                       |
        |  [if revoked/inactive]                           |                       |
   (3a) |<-- 401 REVOKED ------|                           |                       |
        |                      |                           |                       |
        |  [if valid]          |                           |                       |
        |                      |-- requireAuth(roles,      |                       |
        |                      |     driveId)              |                       |
   (3b) |                      |-- prepared query / ------>|                       |
        |                      |   db.batch()              |                       |
   (4)  |                      |<-- rows / meta.changes ---|                       |
   (5)  |                      |-- bump sync_revisions --->| (same batch)          |
   (6)  |<-- 200 JSON + ETag --|                           |                       |
        |                      |                           |                       |
        |  [opt: push event]   |-- waitUntil(dispatch) ----+---------------------->|
        |                      |                                                   |
```

<details>
<summary>View Mermaid source — Request Lifecycle</summary>

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (React)
    participant F as Pages Function
    participant D as D1
    participant N as IRON_NOTIFY

    B->>F: fetch /api/... (cookie iron_session or Bearer)
    F->>F: OPTIONS? -> CORS preflight
    F->>F: parse path + method
    F->>F: extract token (Bearer > cookie)
    F->>F: verify HS256 signature + exp
    F->>D: SELECT user (is_active, token_version, role, drive_id)
    alt token revoked / user inactive
        F-->>B: 401 SESSION_REVOKED / ACCOUNT_DEACTIVATED
    else valid
        F->>F: requireAuth(roles, driveId)
        F->>D: prepared statement(s) / db.batch()
        D-->>F: rows / meta.changes
        F->>D: bump sync_revisions (same batch)
        F-->>B: 200 JSON + optional ETag
        opt notification event
            F--)N: waitUntil(dispatch eventId)
        end
    end
```

</details>

### Error / status conventions

| Status | Meaning |
|---|---|
| `200` / `201` | Success |
| `304` | Sync not modified (ETag match) |
| `400` | Validation error |
| `401` | Missing / expired / revoked session (`SESSION_EXPIRED`, `SESSION_REVOKED`, `ACCOUNT_DEACTIVATED`, `DRIVE_DEACTIVATED`) |
| `403` | Wrong role, cross-drive access, CSRF, deadline passed |
| `404` | Not found |
| `409` | Duplicate application, endpoint conflict |
| `429` | Rate limit (with `Retry-After`) |
| `500` | Unhandled error |

---

<a id="auth"></a>

## 7. Authentication & Sessions

### Credential storage

| Item | Detail |
|---|---|
| Password hash | PBKDF2-SHA256, 100,000 iterations, 32-byte derived key, hex |
| Salt | 16 random bytes (32 hex chars) |
| Users | `users` table (TPO, COORDINATOR, HR) |
| Drive credentials | `drive_credentials` (per-drive coordinator + HR username/hash/salt) |

### Session token

| Property | Value |
|---|---|
| Algorithm | HS256 (Web Crypto HMAC-SHA256) |
| Lifetime | 86,400 s (24 h), **non-sliding** |
| Claims | `sub`, `username`, `role`, `driveId`, `companyName`, `fullName`, `tokenVersion`, `iat`, `exp` |
| Transport | `Authorization: Bearer` **or** `iron_session` cookie |
| Cookie flags | `HttpOnly; Secure; SameSite=None; Partitioned` |
| Revocation | `users.token_version` — token invalid when `payload.tokenVersion < db.token_version` |

### Session validation order (`getAuthStatus`)

```text
  [Request arrives]
          |
          v
  <Token present? (Bearer or cookie)> -- no --> [401 Unauthorized]
          | yes
          v
  <3-part JWT + HS256 signature valid?> -- no --> [401 SESSION_EXPIRED]
          | yes
          v
  <exp not passed?> -- no --> [401 SESSION_EXPIRED]
          | yes
          v
  <users row exists?> -- no --> [401 ACCOUNT_DELETED]
          | yes
          v
  <is_active = 1?> -- no --> [401 ACCOUNT_DEACTIVATED]
          | yes
          v
  <tokenVersion >= db token_version?> -- no --> [401 SESSION_REVOKED]
          | yes
          v
  <HR/COORD: drive UPCOMING / ONGOING?> -- COMPLETED/CANCELLED --> [401 DRIVE_DEACTIVATED]
          | yes
          v
  [Authenticated user]
```

<details>
<summary>View Mermaid source — Session Validation</summary>

```mermaid
flowchart TD
    A["Request arrives"] --> B{"Token present?<br/>Bearer or cookie"}
    B -- no --> X1["401 Unauthorized"]
    B -- yes --> C{"3-part JWT +<br/>HS256 signature valid?"}
    C -- no --> X2["401 SESSION_EXPIRED"]
    C -- yes --> D{"exp not passed?"}
    D -- no --> X2
    D -- yes --> E{"users row exists?"}
    E -- no --> X3["401 ACCOUNT_DELETED"]
    E -- yes --> F{"is_active = 1?"}
    F -- no --> X4["401 ACCOUNT_DEACTIVATED"]
    F -- yes --> G{"tokenVersion >= db version?"}
    G -- no --> X5["401 SESSION_REVOKED"]
    G -- yes --> H{"HR/COORD: drive<br/>still UPCOMING/ONGOING?"}
    H -- "COMPLETED/CANCELLED" --> X6["401 DRIVE_DEACTIVATED"]
    H -- yes --> OK["Authenticated user"]
```

</details>

### CSRF protection

For cookie-sourced tokens on mutating methods (`POST/PUT/DELETE`):

- `X-Requested-With` header present → allow, **or**
- `Origin` host equals request host → allow
- Otherwise → `403 Cross-site request rejected`

### Session revocation triggers

| Trigger | Effect |
|---|---|
| Drive set to `COMPLETED` or `CANCELLED` | Drive's COORDINATOR/HR users: `is_active = 0`, `token_version + 1` → immediate 401 |
| Drive reopened to `UPCOMING`/`ONGOING` | Access restored |
| TPO changes password | `token_version + 1`, old cookie cleared, audit row in `password_change_logs` |
| Drive purge | Drive-scoped users deleted |
| Client 24 h timer | Logout + redirect to public view |

---

<a id="roles"></a>

## 8. Roles & Permissions

| Role | Auth | Scope | Can do |
|---|---|---|---|
| **Student / Public** | None | Public drives (`status != 'DRAFT'`) | Browse drives, preview eligibility, roll lookup, apply, push opt-in |
| **TPO Admin** | Username/password JWT | Whole institute | Drives, rounds, Student Master, overrides, Global & Drive Analytics, credentials, archives, security, password |
| **Student Coordinator** | Drive credentials | One drive | Create batches, assign/remove candidates, view frozen batches |
| **Company HR** | Drive credentials | One drive | Evaluate in assigned batches, submit/freeze batch, re-submit |

### Permission matrix (route-level)

| Capability | Public | Coordinator | HR | TPO |
|---|:--:|:--:|:--:|:--:|
| View public drives / sync | ✅ | ✅ | ✅ | ✅ |
| Apply to a drive | ✅ | — | — | — |
| Create / edit drive | — | — | — | ✅ |
| Student Master CRUD + import | — | — | — | ✅ |
| Create / delete rounds | — | — | — | ✅ |
| Create batch | — | ✅ | — | ✅ |
| Assign / remove candidates | — | ✅ | — | ✅ |
| Evaluate (`SELECT`/`HOLD`) | — | — | ✅ | ✅ |
| Submit batch | — | — | ✅ | ✅ |
| Override eligibility | — | — | — | ✅ |
| Purge drive / archives | — | — | — | ✅ |
| Notification stats / broadcast | — | — | — | ✅ |

> Cross-drive rule: a non-TPO user whose `driveId != targetDriveId` gets `403 Forbidden: Cross-drive operations are prohibited`.

---

<a id="data"></a>

## 9. Data Architecture — 17 Tables

The single consolidated `schema.sql` has no migrations folder. Tables fall into four groups.

### 9.1 Entity-relationship diagram

```text
+-----------------------+ 1     * +---------------------------+
|         USERS         |-------->|   PASSWORD_CHANGE_LOGS    |
| PK id                 | audits  | PK id                     |
| UK username           |         | FK user_id                |
|    password_hash,salt |         |    ip_address, status     |
|    role, drive_id     |         +---------------------------+
|    is_active          |
|    token_version      |         +---------------------------+
+-----------------------+         |      SYNC_REVISIONS       |
                                  | PK scope_key              |
+-----------------------+         |    revision               |
|    DRIVE_ARCHIVES     |         +---------------------------+
| PK id                 |
|    drive_id           |         +---------------------------+
|    archive_filename   |         | STUDENT_NOTIFICATION_SUBS |
|    archived_by        |         | PK student_roll_number    |
|    metadata_json      |         | UK endpoint               |
+-----------------------+         |    p256dh, auth,is_active |
                                  +---------------------------+
                                  +---------------------------+
                                  |   NOTIFICATION_OUTBOX     |
                                  | PK id                     |
                                  | UK event_key              |
                                  |    student_roll_number    |
                                  |    notification_type      |
                                  |    status, attempts       |
                                  +---------------------------+

+------------------------+ 1    1 +---------------------------+
|         DRIVES         |------->|     DRIVE_CREDENTIALS     |
| PK id                  |  has   | PK id                     |
|    company_name        |        | UK drive_id (FK)          |
|    job_role, package   |        |    coordinator_username   |
|    minimum_cgpa        |        |    hr_username            |
|    backlog_rule        |        +---------------------------+
|    eligible_branches   |
|    eligible_gender     | 1    * +---------------------------+
|    drive_date          |------->|       APPLICATIONS        |<----+
|    application_deadline| recvs  | PK id                     |     |
|    status              |        | FK drive_id, student_id   |     |
|    retention_expires_at|        |    eligibility_status     |     |
+-----------+------------+        |    eligibility_override   |     |
            | 1                   |    status                 |     |
            | has                 +---------------------------+     |
            v *                                                     | * submits
+-----------+------------+ 1    * +---------------------------+     |
|         ROUNDS         |------->|     ROUND_CANDIDATES      |<----+
| PK id                  | pools  | PK id                     |     | * is
| FK drive_id            |        | FK drive_id, round_id     |     |
|    round_number        |        | FK student_id             |     |
|    round_type, status  |        |    entry_status           |     |
|    is_final_round      |        |    source_round_id        |     |
+-----+-----------+------+        +---------------------------+     |
      | 1         | 1                                               |
      | split     | finalises                                       |
      v *         v *                                               |
+-----+------+  +-+---------------+        +--------------------+   |
|  BATCHES   |  |  ROUND_RESULTS  |<-------+      STUDENTS      |---+
| PK id      |  | PK id           | * gets | PK id              |
| FK round_id|  | FK round_id     |        | UK roll_number     |
| FK drive_id|  | FK drive_id     |        |    full_name       |
| batch_name |  | FK batch_id     |        |    branch, gender  |
| cap._type  |  | FK student_id   |        |    email, phone    |
| capacity   |  |    result       |        |    cgpa            |
| status     |  +-----------------+        |    active_backlogs |
+--+------+--+                             |    history_backlogs|
   | 1    | 1                              |    is_active       |
   |      | scored                         +----+----------+----+
   | has  v *                                   | 1        | 1
   |   +--+--------------+                      | assigned | placed
   |   |   EVALUATIONS   |                      v *        v *
   |   | PK id           |          +-----------+---+  +---+----------------+
   |   | FK batch_id     |          | BATCH_STUDENTS|< |     PLACEMENTS     |
   |   | FK round_id     |          | PK id         |  | PK id              |
   |   | FK student_id   |          | FK batch_id   |  |    drive_id        |
   +-->|    action       |          | FK round_id   |  | FK student_id      |
       |    evaluated_by |          | FK drive_id   |  |    roll_number     |
       +-----------------+          | FK student_id |  |    student_name    |
                                    +---------------+  |    company_name    |
                                                       |    package         |
                                                       |    source_round_id |
                                                       +--------------------+
```

<details>
<summary>View Mermaid source — Entity-Relationship Diagram (17 Tables)</summary>

```mermaid
erDiagram
    USERS {
        TEXT id PK
        TEXT username UK
        TEXT password_hash
        TEXT salt
        TEXT role "TPO|COORDINATOR|HR"
        TEXT drive_id
        INTEGER is_active
        INTEGER token_version
    }
    STUDENTS {
        TEXT id PK
        TEXT roll_number UK
        TEXT full_name
        TEXT branch
        TEXT email
        TEXT phone
        TEXT gender "MALE|FEMALE|OTHER"
        INTEGER active_backlogs
        REAL cgpa
        INTEGER history_of_backlogs
        INTEGER is_active
    }
    DRIVES {
        TEXT id PK
        TEXT company_name
        TEXT job_role
        TEXT package
        REAL minimum_cgpa
        TEXT backlog_rule
        TEXT eligible_branches "JSON array"
        TEXT eligible_gender "ALL|MALE|FEMALE"
        TEXT drive_date
        TEXT application_deadline
        TEXT status "DRAFT|UPCOMING|ONGOING|COMPLETED|CANCELLED"
        TEXT retention_expires_at
    }
    DRIVE_CREDENTIALS {
        TEXT id PK
        TEXT drive_id UK
        TEXT coordinator_username
        TEXT hr_username
    }
    ROUNDS {
        TEXT id PK
        TEXT drive_id FK
        INTEGER round_number
        TEXT round_type
        TEXT status
        INTEGER is_final_round
    }
    APPLICATIONS {
        TEXT id PK
        TEXT drive_id FK
        TEXT student_id FK
        TEXT eligibility_status
        INTEGER eligibility_override
        TEXT status "APPLIED|IN_PROGRESS|ACTIVE|REJECTED|FINAL_SELECTED|PLACED"
    }
    ROUND_CANDIDATES {
        TEXT id PK
        TEXT drive_id FK
        TEXT round_id FK
        TEXT student_id FK
        TEXT entry_status "ACTIVE|HOLD|PENDING_EVALUATION|DISCONTINUED|REJECTED"
        TEXT source_round_id
    }
    BATCHES {
        TEXT id PK
        TEXT round_id FK
        TEXT drive_id FK
        TEXT batch_name
        TEXT capacity_type "LIMITED|UNLIMITED"
        INTEGER capacity
        TEXT status "OPEN|DRAFT|ACTIVE|SUBMITTED"
    }
    BATCH_STUDENTS {
        TEXT id PK
        TEXT batch_id FK
        TEXT round_id FK
        TEXT drive_id FK
        TEXT student_id FK
    }
    EVALUATIONS {
        TEXT id PK
        TEXT batch_id FK
        TEXT round_id FK
        TEXT student_id FK
        TEXT action "SELECT|HOLD|REJECT"
        TEXT evaluated_by
    }
    ROUND_RESULTS {
        TEXT id PK
        TEXT round_id FK
        TEXT drive_id FK
        TEXT batch_id FK
        TEXT student_id FK
        TEXT result "SELECTED|HOLD|REJECTED"
    }
    PLACEMENTS {
        TEXT id PK
        TEXT drive_id
        TEXT student_id FK
        TEXT roll_number
        TEXT student_name
        TEXT company_name
        TEXT package
        TEXT source_round_id
    }
    DRIVE_ARCHIVES {
        TEXT id PK
        TEXT drive_id
        TEXT archive_filename
        TEXT archived_by
        TEXT metadata_json
    }
    PASSWORD_CHANGE_LOGS {
        TEXT id PK
        TEXT user_id FK
        TEXT ip_address
        TEXT status
    }
    SYNC_REVISIONS {
        TEXT scope_key PK
        INTEGER revision
    }
    STUDENT_NOTIFICATION_SUBSCRIPTIONS {
        TEXT student_roll_number PK
        TEXT endpoint UK
        TEXT p256dh
        TEXT auth
        INTEGER is_active
    }
    NOTIFICATION_OUTBOX {
        TEXT id PK
        TEXT event_key UK
        TEXT student_roll_number
        TEXT notification_type
        TEXT status
        INTEGER attempts
    }

    DRIVES ||--o| DRIVE_CREDENTIALS : "has"
    DRIVES ||--o{ ROUNDS : "has"
    DRIVES ||--o{ APPLICATIONS : "receives"
    STUDENTS ||--o{ APPLICATIONS : "submits"
    ROUNDS ||--o{ ROUND_CANDIDATES : "pools"
    STUDENTS ||--o{ ROUND_CANDIDATES : "is"
    ROUNDS ||--o{ BATCHES : "split into"
    BATCHES ||--o{ BATCH_STUDENTS : "contains"
    STUDENTS ||--o{ BATCH_STUDENTS : "assigned"
    BATCHES ||--o{ EVALUATIONS : "scored in"
    ROUNDS ||--o{ ROUND_RESULTS : "finalises"
    STUDENTS ||--o{ ROUND_RESULTS : "gets"
    STUDENTS ||--o{ PLACEMENTS : "placed"
    USERS ||--o{ PASSWORD_CHANGE_LOGS : "audits"
```

</details>

### 9.2 Table catalogue

#### Access control

| Table | PK | Key constraints | Purpose |
|---|---|---|---|
| `users` | `id` | `username UNIQUE`, `role CHECK(TPO,COORDINATOR,HR)`, `drive_id` | All staff accounts |
| `drive_credentials` | `id` | `drive_id UNIQUE`, FK → `drives` | Per-drive coordinator + HR usernames/hashes (also plain passwords for TPO sharing) |
| `password_change_logs` | `id` | FK → `users` | Audit trail of password changes |

#### Student master & drives

| Table | PK | Key constraints | Purpose |
|---|---|---|---|
| `students` | `id` | `roll_number UNIQUE`, `gender CHECK`, indexes on `UPPER(roll_number)`, `branch` | Permanent Student Master DB |
| `drives` | `id` | `status CHECK`, index `(status, drive_date DESC)` | Recruitment drives |
| `rounds` | `id` | `UNIQUE(drive_id, round_number)`, `round_type CHECK`, `is_final_round` | Drive rounds |

#### Recruitment pipeline

| Table | PK | Key constraints | Purpose |
|---|---|---|---|
| `applications` | `id` | `UNIQUE(drive_id, student_id)`, `eligibility_status CHECK`, `status CHECK` | One application per student per drive |
| `round_candidates` | `id` | `UNIQUE(round_id, student_id)`, `entry_status CHECK` | Candidate pool per round |
| `batches` | `id` | `capacity_type CHECK`, `status CHECK`, index `(drive_id, status)` | Evaluation batches |
| `batch_students` | `id` | `UNIQUE(round_id, student_id)` | Batch membership (no double-assignment) |
| `evaluations` | `id` | `UNIQUE(batch_id, student_id)`, `action CHECK(SELECT,HOLD,REJECT)` | In-flight HR decisions |
| `round_results` | `id` | `UNIQUE(round_id, student_id)`, `result CHECK` | Finalised per-round outcomes |
| `placements` | `id` | indexes on `student_id`, `drive_id` | Permanent placement records |

#### Governance, sync & notifications

| Table | PK | Key constraints | Purpose |
|---|---|---|---|
| `drive_archives` | `id` | — | Archive log after purge |
| `sync_revisions` | `scope_key` | seeded with `public`, `students`, `tpo` | Scoped sync counters |
| `student_notification_subscriptions` | `student_roll_number` | `endpoint UNIQUE` | One active push device per student |
| `notification_outbox` | `id` | `event_key UNIQUE`, `notification_type CHECK`, `status CHECK` | Transactional notification queue (completed rows kept as 30-day dedupe tombstones) |

### 9.3 Constraint & index highlights

| Rule | Enforced by |
|---|---|
| No duplicate application | `UNIQUE(drive_id, student_id)` |
| No double-batching | `UNIQUE(round_id, student_id)` |
| No double evaluation | `UNIQUE(batch_id, student_id)` |
| One result per round | `UNIQUE(round_id, student_id)` |
| One device per student | `student_notification_subscriptions` PK on roll number |
| Event deduplication | `notification_outbox.event_key UNIQUE` |
| Cascade cleanup | `ON DELETE CASCADE` on drive/round/batch/student FKs |
| Fast roll lookup | `idx_students_roll_upper` on `UPPER(roll_number)` |

---

<a id="workflows"></a>

## 10. Core Domain Workflows

### 10.1 Drive lifecycle

```text
  (*) --[TPO creates drive]--> [ DRAFT ]
                                  |   |
                       [publish]  |   +---[cancel]---> [ CANCELLED ] <---+
                                  v                       |     ^        |
                            [ UPCOMING ] ---[cancel]------+     |        |
                              |     ^                           |        |
                      [start] |     +--------[reopen]-----------+        |
                              v                                          |
                            [ ONGOING ] --[cancel]-----------------------+
                              |     ^
                     [finish] |     +--[reopen: restores staff access]-+
                              v                                        |
                          [ COMPLETED ] -------------------------------+
                              |
                   [purge after retention]
                              v
                             (*)
```

<details>
<summary>View Mermaid source — Drive Lifecycle</summary>

```mermaid
stateDiagram-v2
    [*] --> DRAFT: TPO creates drive
    DRAFT --> UPCOMING: publish
    DRAFT --> CANCELLED: cancel
    UPCOMING --> ONGOING: start
    ONGOING --> COMPLETED: finish
    UPCOMING --> CANCELLED: cancel
    ONGOING --> CANCELLED: cancel
    COMPLETED --> ONGOING: reopen (restores staff access)
    CANCELLED --> UPCOMING: reopen
    COMPLETED --> [*]: purge after retention
```

</details>

| Status | Public visibility | Coordinator / HR access |
|---|---|---|
| `DRAFT` | Hidden | No |
| `UPCOMING` | Visible | Yes |
| `ONGOING` | Visible | Yes |
| `COMPLETED` | Visible (read) | Deactivated |
| `CANCELLED` | Visible (read) | Deactivated |

### 10.2 Application & eligibility flow

```text
  [Student enters roll number + drive]
                 |
                 v
  [Single consolidated SELECT: drive + student + existing app + round 1]
                 |
                 v
  <Drive exists?> -- no --> [404 Not found]
                 | yes
                 v
  <Drive CANCELLED / COMPLETED?> -- yes --> [403 Closed]
                 | no
                 v
  <Deadline (00:00 IST on drive date) passed?> -- yes --> [403 Deadline passed]
                 | no
                 v
  <Student in Master DB?> -- no --> [404 Not found]
                 | yes
                 v
  <Already applied?> -- yes --> [409 Duplicate]
                 | no
                 v
  [Compute eligibility: branch AND cgpa AND backlogs AND gender]
                 |
                 v
  [INSERT applications (ELIGIBLE / NOT_ELIGIBLE)]
                 |
                 v
  <Eligible AND round 1 exists?>
     | yes                                 | no
     v                                     v
  [INSERT OR IGNORE round_candidates    [skip]
   entry_status = ACTIVE]                  |
     |                                     |
     +------------------+------------------+
                        v
            [db.batch() + bump revisions]
                        |
                        v
        [201 applicationId + eligibilityStatus]
```

<details>
<summary>View Mermaid source — Application &amp; Eligibility Flow</summary>

```mermaid
flowchart TD
    A["Student enters roll number + drive"] --> B["Single consolidated SELECT<br/>drive + student + existing app + round 1"]
    B --> C{"Drive exists?"}
    C -- no --> E404["404"]
    C -- yes --> D{"Drive CANCELLED / COMPLETED?"}
    D -- yes --> E403["403 closed"]
    D -- no --> F{"Deadline (00:00 IST on drive date) passed?"}
    F -- yes --> E403b["403 deadline passed"]
    F -- no --> G{"Student in Master DB?"}
    G -- no --> E404b["404 not found"]
    G -- yes --> H{"Already applied?"}
    H -- yes --> E409["409 duplicate"]
    H -- no --> I["Compute eligibility:<br/>branch AND cgpa AND backlogs AND gender"]
    I --> J["INSERT applications (ELIGIBLE / NOT_ELIGIBLE)"]
    J --> K{"Eligible AND round 1 exists?"}
    K -- yes --> L["INSERT OR IGNORE round_candidates<br/>entry_status = ACTIVE"]
    K -- no --> M["skip"]
    L --> N["db.batch + bump revisions"]
    M --> N
    N --> O["201 applicationId + eligibilityStatus"]
```

</details>

| Eligibility factor | Rule |
|---|---|
| Branch | student branch ∈ `eligible_branches` JSON array |
| CGPA | `student.cgpa >= drive.minimum_cgpa` |
| Backlogs | `backlog_rule` numeric, or `NOT_APPLICABLE` |
| Gender | `eligible_gender` = `ALL` / `MALE` / `FEMALE` |
| Deadline | `application_deadline` = 00:00 IST on drive date |

**Concurrency guard:** `db.batch()` is attempted up to **3 times**; a unique-constraint failure returns `409`; lock/busy/timeout errors retry with jitter (`30–100 ms × attempt`).

### 10.3 Batch → evaluation → promotion pipeline

```text
  [Round N candidates]     [Coordinator creates]     [Assign candidates]
   ACTIVE /                 batch (LIMITED or         atomic capacity check
   PENDING_EVALUATION  -->  UNLIMITED)           -->  INSERT ... WHERE NOT EXISTS
                                                                |
                                                                v
  [round_results]          [HR submits batch]        [HR evaluates students]
   SELECTED / HOLD /   <--  atomic db.batch()    <--  SELECT / HOLD / untouched
   REJECTED
         |
         +--> [applications.status updated]
         |
         +--> <Final round?>
                |-- no  + SELECTED --> [round_candidates next round: ACTIVE]
                |-- no  + HOLD     --> [next round: PENDING_EVALUATION]
                |-- no  + REJECTED --> [applications.status = REJECTED]
                |-- yes + SELECTED --> [placements INSERT · applications = PLACED]
                |-- yes + HOLD     --> [disallowed: rejected on final round]
```

<details>
<summary>View Mermaid source — Batch → Evaluation → Promotion Pipeline</summary>

```mermaid
flowchart LR
    R1["Round N candidates<br/>ACTIVE / PENDING_EVALUATION"] --> B["Coordinator creates batch<br/>LIMITED or UNLIMITED"]
    B --> A["Assign candidates<br/>atomic capacity check<br/>INSERT ... WHERE NOT EXISTS"]
    A --> EV["HR evaluates each student<br/>SELECT / HOLD / untouched"]
    EV --> SUB["HR submits batch<br/>db.batch()"]
    SUB --> RES["round_results written<br/>SELECTED / HOLD / REJECTED"]
    RES --> APP["applications.status updated"]
    RES --> NEXT{"Final round?"}
    NEXT -- "no + SELECTED" --> NR["round_candidates next round<br/>ACTIVE"]
    NEXT -- "no + HOLD" --> NH["next round<br/>PENDING_EVALUATION"]
    NEXT -- "no + REJECTED" --> NX["applications.status = REJECTED"]
    NEXT -- "yes + SELECTED" --> PL["placements INSERT<br/>applications = PLACED"]
    NEXT -- "yes + HOLD (disallowed)" --> NA["HOLD rejected on final round"]
```

</details>

| Rule | Behaviour |
|---|---|
| Untouched in a submitted batch | Auto-treated as `REJECT` |
| Non-final `HOLD` | Carries forward to next round as `PENDING_EVALUATION` |
| Final round `HOLD` | Not allowed (server rejects) |
| Final `SELECT` | Creates permanent `placements` row + application `PLACED` |
| Batch submit | Freezes batch for coordinator; HR may re-submit (authorised updates) |
| `ROUND_ADVANCED` push | Fires only on a genuine transition to `SELECTED` (includes round number & name) |

### 10.4 Batch lifecycle

```text
  (*) --[created]--> [ OPEN ] --[candidates assigned]--> [ ACTIVE ]
                        |                                    |
            [submitted] |                        [submitted] |
                        +-----------------+------------------+
                                          v
                                    [ SUBMITTED ] <--+
                                      |       |      | [HR re-submit]
                                      |       +------+
                                      v
                                     (*)
```

<details>
<summary>View Mermaid source — Batch Lifecycle</summary>

```mermaid
stateDiagram-v2
    [*] --> OPEN: created
    OPEN --> ACTIVE: candidates assigned
    OPEN --> SUBMITTED: submitted
    ACTIVE --> SUBMITTED: submitted
    SUBMITTED --> SUBMITTED: HR re-submit
    SUBMITTED --> [*]
```

</details>

| Transition | Effect |
|---|---|
| `→ SUBMITTED` | `submitted_at` (IST), `submitted_by`, evaluations frozen, results generated |
| Coordinator on `SUBMITTED` batch | Assign/remove rejected |
| HR on `SUBMITTED` batch | Authorised evaluation update allowed |

### 10.5 Candidate entry statuses

| `entry_status` | Meaning |
|---|---|
| `ACTIVE` | Eligible, in the round pool |
| `PENDING_EVALUATION` | Carried from a previous-round `HOLD` |
| `HOLD` | Held within a round |
| `DISCONTINUED` | Removed from further rounds |
| `REJECTED` | Rejected |

---

<a id="sync"></a>

## 11. Sync Engine — Scoped Revisions + ETag

Instead of one global revision counter, writes bump **only the affected scopes**.

### Scopes

| Scope key | Meaning |
|---|---|
| `public` | Public board (non-draft drives, rounds, placements) |
| `students` | Student Master |
| `tpo` | TPO-only aggregate view |
| `drive:<drive_id>` | One drive's coordinator/HR data |

### Write path

Every mutating handler appends the relevant bump statements **into the same `db.batch()`** as the data write:

```sql
INSERT INTO sync_revisions (scope_key, revision, updated_at)
VALUES (?, 1, datetime('now'))
ON CONFLICT(scope_key) DO UPDATE
SET revision = revision + 1, updated_at = datetime('now');
```

### Read path — `GET /api/sync`

```text
  Client (ironStorage)        GET /api/sync               D1 (SQLite)
          |                         |                          |
          |-- If-None-Match: ------>|                          |
          |   W/"sync_<role>_<sc>"  |-- SELECT revision ------>|
          |                         |   WHERE scope_key IN(..) |
          |                         |<-- revision vector ------|
          |                         |-- build ETag             |
          |                         |                          |
          |  [ETag matches]         |                          |
          |<-- 304 Not Modified ----| (empty body)             |
          |                         |                          |
          |  [ETag changed]         |                          |
          |                         |-- parallel snapshot ---->|
          |                         |   (10 tables via         |
          |                         |    Promise.all)          |
          |                         |<-- full snapshot rows ---|
          |<-- 200 JSON + ETag -----|                          |
          |    + X-Iron-Revisions   |                          |
```

<details>
<summary>View Mermaid source — Sync Engine Read Path</summary>

```mermaid
sequenceDiagram
    participant C as Client (ironStorage)
    participant S as GET /api/sync
    participant D as D1

    C->>S: If-None-Match: W/"sync_<role>_<scopes>"
    S->>D: SELECT revision FROM sync_revisions WHERE scope_key IN (...)
    S->>S: build ETag from scope revisions
    alt ETag matches
        S-->>C: 304 Not Modified (no body)
    else changed
        S->>D: parallel snapshot queries
        D-->>S: students, drives, rounds, apps, candidates,<br/>batches, batchStudents, evaluations,<br/>roundResults, placements
        S-->>C: 200 snapshot + ETag + X-Iron-Revisions
    end
```

</details>

### What each caller sees

| Caller | Scopes watched | Data returned |
|---|---|---|
| Public visitor | `public` | Non-draft drives, rounds, placements |
| Coordinator / HR | `public` + `drive:<id>` | Own drive's full pipeline + students who applied |
| TPO | `tpo` | Everything (can pass `?includeStudents=0` to skip the Master DB) |

### Client sync behaviour (`src/services/storage.ts`)

| Mechanism | Detail |
|---|---|
| Local cache | `localStorage` keys `iron_*_v1` + in-memory `Map` |
| ETag | `api.sync` sends `If-None-Match`; `304` = no work |
| Polling | Jittered **180–300 s** while tab is visible |
| Error backoff | 5 s → 10 s → 20 s → 40 s (capped) |
| Focus throttle | Resync at most once per 15 s on tab focus |
| Visibility | Paused while `document.hidden` |
| Optimistic writes | Pending evaluation edits (30 s) and drive updates (15 s) are preserved over stale snapshots |
| Dedup | In-flight request guard (`isSyncing`) |

---

<a id="notifications"></a>

## 12. Notifications & PWA

### 12.1 Pipeline

```text
  [Trigger: drive published / round advanced / maintenance / cron reminder]
                              |
                              v
  [INSERT OR IGNORE notification_outbox · event_key UNIQUE · status = PENDING]
                              |
                              v
  [dispatchNotificationEvents(eventIds) via ctx.waitUntil (non-blocking)]
                              |
                              v
  [Service Binding IRON_NOTIFY -> POST /internal/dispatch]
                              |
                              v
  [Atomic UPDATE status = QUEUED WHERE status IN (PENDING, FAILED)]
                              |
                              v
  [Cloudflare Queue: iron-notifications]
                              |
                              v
  [IRON_NOTIFY queue consumer]
                              |
                              v
  [Atomic claim: UPDATE status = PROCESSING, attempts = attempts + 1]
                              |
                              v
  [Web Push: RFC 8291 (aes128gcm) + ES256 VAPID]
        |                     |                     |
        | 2xx delivered       | 404 / 410           | 429 / 5xx
        v                     v                     v
  [Browser Push Service]  [DELETE dead sub]   [status = FAILED -> retry
        |                                      (up to 4 attempts)]
        v
  [public/sw.js (v2) -> OS notification]
        |
        v
  [status = COMPLETED (retained 30 days as dedupe tombstone)]
```

<details>
<summary>View Mermaid source — Notification Pipeline</summary>

```mermaid
flowchart TD
    T["Trigger: drive published /<br/>round advanced / maintenance / cron"] --> OB["INSERT OR IGNORE notification_outbox<br/>event_key UNIQUE · status PENDING"]
    OB --> DISP["dispatchNotificationEvents(eventIds)<br/>ctx.waitUntil (non-blocking)"]
    DISP --> SB["Service Binding IRON_NOTIFY<br/>POST /internal/dispatch"]
    SB --> UPD["Atomic UPDATE status = QUEUED<br/>WHERE status IN (PENDING, FAILED)"]
    UPD --> Q["Cloudflare Queue<br/>iron-notifications"]
    Q --> CONS["Worker queue consumer"]
    CONS --> CLAIM["Atomic claim: UPDATE status = PROCESSING,<br/>attempts + 1"]
    CLAIM --> SEND["Web Push<br/>RFC 8291 aes128gcm + VAPID ES256"]
    SEND --> PUSH["Browser Push Service"]
    PUSH --> SW["public/sw.js (v2) → OS notification"]
    SEND -->|"404 / 410"| PRUNE["DELETE dead subscription"]
    SEND -->|"429 / 5xx"| RETRY["status FAILED → queue retry<br/>(up to 4 attempts)"]
    CONS --> DONE["status COMPLETED<br/>(retained 30 days as dedupe tombstone)"]
```

</details>

### 12.2 Notification types (fixed templates)

| Type | Title | Message | Audience |
|---|---|---|---|
| `DRIVE_NEW` | IRON Placement Update | A new placement drive has been published on IRON. | Broadcast (once per drive) |
| `DRIVE_UPCOMING` (day before) | IRON Drive Tomorrow | A placement drive is scheduled for tomorrow. Check IRON for details. | Broadcast (cron, once per drive) |
| `DRIVE_UPCOMING` (drive date) | IRON Drive Today | A placement drive is ongoing today. Check IRON for details. | Broadcast (cron, once per drive) |
| `ROUND_ADVANCED` | IRON Round N Update | Congratulations! You cleared Round N and have been selected for Round N+1. | Targeted (one roll, round-aware) |
| `SYSTEM_MAINTENANCE` | IRON System Notice | IRON is undergoing scheduled maintenance. | Broadcast (manual TPO trigger only) |

> No student name, roll number, CGPA, score or HR note ever enters a push payload or log line.

### 12.3 Outbox state machine

```text
  (*) --[inserted]--> [ PENDING ]
                           |
                    [dispatch claim]
                           v
                      [ QUEUED ] <------------------+
                           |                        |
                   [consumer claim]                 |
                           v                        |
                    [ PROCESSING ] <----+           |
                      |    |    |       |           |
   [all sends done]   |    |    +-------+           |
                      |    |   [stale > 10 min      |
                      |    |    reclaimed]          |
                      |    |                        |
                      |    +--[retryable fail]---> [ FAILED ] --[retry]--+
                      |                                |
                      |                       [attempts >= 4]
                      v                                |
                 [ COMPLETED ] <-----------------------+
                      |
             [cleaned after 30 days]
                      v
                     (*)
```

<details>
<summary>View Mermaid source — Outbox State Machine</summary>

```mermaid
stateDiagram-v2
    [*] --> PENDING: inserted
    PENDING --> QUEUED: dispatch claim
    QUEUED --> PROCESSING: consumer claim
    PROCESSING --> COMPLETED: all sends handled
    PROCESSING --> FAILED: retryable failure
    FAILED --> QUEUED: retry
    FAILED --> COMPLETED: attempts >= 4
    PROCESSING --> PROCESSING: stale > 10 min reclaimed
    COMPLETED --> [*]: hourly cleanup (> 30 days)
```

</details>

| Field | Purpose |
|---|---|
| `event_key UNIQUE` | Exactly-once semantics across retries, cron runs, and re-submits |
| `attempts` | Retry ceiling (4) |
| `status` | `PENDING` → `QUEUED` → `PROCESSING` → `COMPLETED` / `FAILED` |
| `student_roll_number` | Set only for targeted (`ROUND_ADVANCED`) events |
| Completed rows | Retained for **30 days** as **tombstones** for persistent dedupe (cleaned hourly) |

### 12.4 Subscription rules

| Rule | Behaviour |
|---|---|
| One active device per student | `student_roll_number` is the PK; `UPSERT` replaces the old device |
| Endpoint reuse across rolls | `409 Conflict` |
| Roll must exist | Checked against `students` (404 otherwise) |
| Endpoint validation | Public `https://` only; loopback/private ranges blocked |
| Dead endpoint | Pruned automatically on `404` / `410` |
| Rate limit | Same NAT-safe limiter as roll lookup |

### 12.5 PWA

| Feature | Detail |
|---|---|
| Manifest | `display: standalone`, `theme_color #395144`, icons 192/512/maskable |
| Service worker | `public/sw.js` (`iron-shell-v2`) — app-shell precache, network-first navigation, SWR static assets, **never caches `/api/*`** |
| Push display | Reads both `data.body` and `data.message`, dedupes with `tag: <type>-<eventId>`, opens `/` on click |
| Install | Chromium install prompt + iOS "Add to Home Screen" guide |
| Offline | `OfflineIndicator` banner, localStorage mirror serves last snapshot |

### 12.6 Cron recovery (every 5 minutes)

| Task | Detail |
|---|---|
| Recover stale outbox | Re-queues rows stuck in `PENDING`/`FAILED` (> 2 min) or `PROCESSING` (> 10 min) |
| Tombstone cleanup | Runs **hourly** (only when UTC minute < 5): removes `COMPLETED` > 30 days and non-completed > 48 h |
| Drive reminders | Single combined query (`drive_date IN (today, tomorrow)`) inserts once-only `DRIVE_UPCOMING` alerts and immediately enqueues them |

---

<a id="api"></a>

## 13. API Reference

All routes are served by the single Pages Function at `/api/*` (and the Express router locally).

### Health & sync

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | Liveness check |
| GET | `/api/sync` | Public / any role | Full snapshot + ETag + revisions |

### Auth & security

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | Public | Issue JWT + session cookie |
| POST | `/api/auth/logout` | Any | Clear cookie |
| GET | `/api/auth/me` | Any role | Restore session |
| POST | `/api/auth/change-password` | TPO | Rotate password, revoke sessions |
| GET | `/api/security/logs` | TPO | Password-change audit log |

### Drives

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/drives` | Public / role | List drives |
| POST | `/api/drives` | TPO | Create drive (+ credentials, round 1) |
| GET | `/api/drives/:id` | Public / role | Drive detail (public cacheable) |
| PUT | `/api/drives/:id` | TPO | Edit drive, status transitions, revoke staff |
| DELETE | `/api/drives/:id/purge` | TPO | Archive log + atomic wipe |
| GET | `/api/drives/:id/credentials` | TPO | Coordinator/HR credentials |
| GET | `/api/archives` | TPO | Archive log |

### Students & placements

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/students` | TPO | List (`?paginated=1`) |
| POST | `/api/students` | TPO | Add student |
| GET | `/api/students/by-roll/:roll` | Public (rate-limited) | Roll lookup |
| PUT | `/api/students/:id` | TPO | Edit student |
| DELETE | `/api/students/:id` | TPO | Delete student |
| POST | `/api/students/bulk-import` | TPO | Bulk import (Excel/CSV/TSV) |
| GET | `/api/placements` | Public / role | Placement records |

### Rounds

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/rounds/drive/:driveId` | Public / role | Rounds for a drive |
| POST | `/api/rounds` | TPO | Create round |
| DELETE | `/api/rounds/:id` | TPO | Delete round |
| GET | `/api/rounds/:id/candidates` | Staff | Round candidate pool |

### Applications

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/applications/drive/:driveId` | Staff | Applications for a drive |
| POST | `/api/applications/apply` | Public | Apply (atomic) |
| POST | `/api/applications/:id/override` | TPO | Override eligibility |

### Batches

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/batches/round/:roundId` | Staff | Batches for a round |
| POST | `/api/batches` | Coordinator / TPO | Create batch |
| DELETE | `/api/batches/:id` | Coordinator / TPO | Delete batch |
| GET | `/api/batches/:id/students` | Staff | Batch students |
| POST | `/api/batches/:id/assign` | Coordinator / TPO | Assign candidates (atomic capacity) |
| POST | `/api/batches/:id/remove` | Coordinator / TPO | Remove candidate |
| POST | `/api/batches/:id/submit` | HR / TPO | Freeze batch + promote |

### Evaluations & results

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/evaluations/batch/:batchId` | HR / TPO | Evaluations for a batch |
| POST | `/api/evaluations` | HR / TPO | Save one evaluation |
| POST | `/api/evaluations/bulk` | HR / TPO | Save many evaluations |
| GET | `/api/round-results/round/:roundId` | Staff | Finalised round results |

### Notifications

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/notifications/config` | Public | VAPID public key |
| POST | `/api/notifications/lookup` | Public (rate-limited) | Roll lookup for push signup |
| POST | `/api/notifications/register` | Public (rate-limited) | Register push subscription |
| POST | `/api/notifications/unregister` | Public | Remove subscription |
| GET | `/api/notifications/stats` | TPO | Active devices + pending outbox |
| POST | `/api/notifications/maintenance` | TPO | Manual broadcast maintenance notice |

**Total: ~44 route handlers** (23 fixed paths + 18 parameterised patterns; some paths handle two methods).

---

<a id="security"></a>

## 14. Security Architecture

| Control | Implementation |
|---|---|
| Password hashing | PBKDF2-SHA256, 100,000 iterations, per-user 16-byte salt |
| Token signing | HS256 JWT via Web Crypto HMAC-SHA256 |
| Session transport | `HttpOnly; Secure; SameSite=None; Partitioned` cookie |
| Session lifetime | 24 h, non-sliding, enforced server-side and client-side |
| Revocation | `token_version` bump on password change and drive completion |
| CSRF | Origin / `X-Requested-With` check on cookie-authenticated mutations |
| CORS | Same-origin only, credentials allowed only for matching origin |
| Fail closed | Missing `JWT_SECRET` → 500 on auth |
| SQL injection | 100% prepared statements; dynamic `IN` uses chunked bound params (≤ 85) |
| Rate limiting | 120 req/min per IP + 8 req/min per (IP, roll), bounded to 5,000 keys |
| SSRF guard | Push endpoint must be public `https://`; loopback/private blocked |
| Secret hygiene | `.gitignore` excludes `.env*`, `wrangler.toml`, `d1-seed.local.sql`, `*.sqlite` |
| Audit | `password_change_logs` (IP, user agent, status) |
| Push privacy | Fixed templates only; no PII in payloads or logs |

### Rate limiter design

```text
  [Public lookup / register request]
                  |
                  v
  <IP bucket >= 120 / min?> -- yes --> [429 Retry-After: 30]
                  | no
                  v
  <(IP + roll) bucket >= 8 / min?> -- yes --> [429 Retry-After: 60]
                  | no
                  v
  [Allowed -> increment both buckets]
                  |
                  v
  [Lazy prune every 250 ops · cap at 5,000 keys]
```

<details>
<summary>View Mermaid source — Rate Limiter Design</summary>

```mermaid
flowchart TD
    R["Public lookup / register request"] --> IP{"IP bucket<br/>>= 120 / min?"}
    IP -- yes --> L1["429 Retry-After 30"]
    IP -- no --> RK{"(IP + roll) bucket<br/>>= 8 / min?"}
    RK -- yes --> L2["429 Retry-After 60"]
    RK -- no --> OK["Allowed → increment buckets"]
    OK --> PRUNE["Lazy prune every 250 ops<br/>+ max 5,000 keys"]
```

</details>

---

<a id="performance"></a>

## 15. Performance & Free-Tier Tuning

| Optimisation | Detail |
|---|---|
| Scoped sync + ETag | Writes bump only affected scopes; unchanged callers get `304` |
| Adaptive jittered polling | 180–300 s while visible, pauses when hidden, error backoff |
| Atomic capacity check | `INSERT ... SELECT ... WHERE NOT EXISTS` inside one statement |
| Param chunking | `chunkArray(items, 85)` for D1's 100-bound-parameter limit |
| Edge caching | Public GETs: `Cache-Control: public, max-age=15, stale-while-revalidate=30` |
| Gzip (local runtime) | `/api` JSON > 1 KB compressed with `node:zlib` |
| Lightweight queries | `?paginated=1&page=&limit=` on students; `?includeStudents=0` on sync |
| Parallel snapshot | `/api/sync` fires all 10 reads with `Promise.all` |
| Non-blocking push | Dispatch runs in `ctx.waitUntil`; single atomic `UPDATE` removes redundant `SELECT` |
| Cron read reduction | Combined `today`/`tomorrow` drive query + hourly tombstone cleanup |

---

<a id="retention"></a>

## 16. Data Retention & Archival

| Step | Behaviour |
|---|---|
| Retention window | `retention_expires_at` = `drive_date` + 6 calendar months (IST) |
| Export first | TPO downloads a multi-CSV ZIP archive (verified before purge) |
| Purge (`DELETE /api/drives/:id/purge`) | One atomic `db.batch()`: log archive row, delete placements, evaluations, round_results, batch_students, batches, round_candidates, applications, rounds, drive_credentials, drive-scoped users, drive, then bump scopes |
| Student Master | **Never deleted** — survives every purge |
| Archive log | `drive_archives` row with filename, timestamp, actor, metadata JSON |

```text
  [Drive COMPLETED]
          |
          v
  [Retention clock (+6 months IST)]
          |
          v
  [TPO exports multi-CSV ZIP archive]
          |
          v
  [DELETE /api/drives/:id/purge]
          |
          v
  [Atomic db.batch(): wipe drive-scoped data]
          |
          +--> [drive_archives log row recorded]
          |
          +--> [Student Master DB remains intact]
```

<details>
<summary>View Mermaid source — Data Retention &amp; Archival</summary>

```mermaid
flowchart LR
    A["Drive COMPLETED"] --> B["Retention clock<br/>+6 months"]
    B --> C["TPO exports ZIP archive"]
    C --> D["DELETE /api/drives/:id/purge"]
    D --> E["Atomic db.batch()<br/>wipe drive-scoped data"]
    E --> F["drive_archives log row"]
    F --> G["Student Master DB intact"]
```

</details>

---

<a id="local"></a>

## 17. Local Development Runtime

The Express runtime mirrors the edge API so development works offline.

| File | Role |
|---|---|
| `server.ts` | Express app, gzip middleware, mounts `apiRouter` at `/api`, Vite dev middleware, SPA fallback in prod |
| `src/server/routes.ts` | All API handlers (parity with the Pages Function) |
| `src/server/db.ts` | `LocalSqliteDatabase` adapter over `node:sqlite`, `PRAGMA foreign_keys/WAL/busy_timeout`, `batch()` = BEGIN/COMMIT/ROLLBACK |
| `src/server/crypto.ts` | PBKDF2 hash/verify, JWT sign/verify |
| `schema.sql` | Same schema, applied on boot |
| `.env` | `JWT_SECRET`, `TPO_INITIAL_PASSWORD`, `PORT` |

| Command | Purpose |
|---|---|
| `npm run dev` | `tsx server.ts` — Express + Vite HMR |
| `npm run build` | `vite build` → `dist/` |
| `npm run lint` | `tsc --noEmit` |

On boot the local runtime runs `schema.sql` and seeds a TPO admin from `TPO_INITIAL_PASSWORD` if no `Tpo_admin` exists.

---

<a id="deploy"></a>

## 18. Deployment Pipeline

```text
  [One-time Infra Setup]
    wrangler d1 create iron-db
    wrangler queues create iron-notifications
    wrangler queues create iron-notifications-dlq
          |
          v
  [Apply schema.sql + d1-seed.local.sql]

  [One-time Secrets Setup]
    wrangler secret put JWT_SECRET (Pages)
    wrangler secret put VAPID_PRIVATE_KEY (Worker)
          |
          +----------------------------------------+
                                                   v
  [Git push to main]                        [Deploy Pages Function]
          |                                 functions/api/[[route]].ts
          v                                 Bindings: DB · IRON_NOTIFY · NOTIFICATIONS_QUEUE
  [Cloudflare Pages build]                         ^
   npm install · npm run build                     |
          |                                        |
          +---> [Deploy static dist/]              |
          |                                        |
          +---> [Deploy Pages Function] -----------+

  [Deploy private Worker]
    wrangler deploy --config workers/iron-notify/wrangler.toml
    (workers_dev = false) -------- Service Binding -------> [Pages Function]
```

<details>
<summary>View Mermaid source — Deployment Pipeline</summary>

```mermaid
flowchart TD
    A["Git push to main"] --> B["Cloudflare Pages build<br/>npm install · npm run build"]
    B --> C["Deploy static dist/"]
    B --> D["Deploy Pages Function<br/>functions/api/[[route]].ts"]
    D --> E["Bindings:<br/>DB · IRON_NOTIFY · NOTIFICATIONS_QUEUE"]
    F["One-time setup:<br/>wrangler d1 create iron-db<br/>wrangler queues create iron-notifications<br/>wrangler queues create iron-notifications-dlq"] --> G["Apply schema.sql + d1-seed.local.sql"]
    H["One-time setup:<br/>wrangler secret put JWT_SECRET<br/>wrangler secret put VAPID_PRIVATE_KEY (worker)"] --> D
    I["wrangler deploy workers/iron-notify<br/>workers_dev = false"] --> E
```

</details>

### One-time checklist

| Step | Command / action |
|---|---|
| Create D1 | `wrangler d1 create iron-db` |
| Create queues | `wrangler queues create iron-notifications` + `...-dlq` |
| Apply schema | `wrangler d1 execute iron-db --remote --file=./schema.sql` |
| Seed TPO | generate PBKDF2 hash → `d1-seed.local.sql` → execute |
| VAPID keys | generate P-256 keypair; public in vars, private as worker secret |
| Deploy worker | `wrangler deploy --config workers/iron-notify/wrangler.toml` |
| Deploy pages | `wrangler pages deploy dist --project-name=iron` |
| Set secrets | `JWT_SECRET` (Pages), `VAPID_PRIVATE_KEY` (Worker) |

### Secret placement

| Secret | Pages Function | IRON_NOTIFY Worker |
|---|:--:|:--:|
| `JWT_SECRET` | ✅ encrypted | — |
| `VAPID_PUBLIC_KEY` | ✅ var | ✅ var |
| `VAPID_PRIVATE_KEY` | ❌ | ✅ encrypted |
| `VAPID_SUBJECT` | ❌ | ✅ var |

---

<a id="repo"></a>

## 19. Repository Map

```text
I-R-O-N/
├─ functions/api/[[route]].ts   # Edge API router (Pages Function) — ~2.9k lines
├─ server.ts                     # Local Express runtime entry
├─ src/
│  ├─ App.tsx                    # Root: session restore, view routing, sync loop
│  ├─ main.tsx
│  ├─ types/index.ts             # Shared domain types
│  ├─ services/
│  │  ├─ api.ts                  # Typed fetch client for /api/*
│  │  ├─ storage.ts              # Client state store + ETag sync engine (~1.9k lines)
│  │  └─ excelExport.ts          # NAAC/NIRF workbook export
│  ├─ server/                    # Local API parity (routes, db, crypto)
│  ├─ components/
│  │  ├─ analytics/              # ConversionFunnel (reusable tapered SVG funnel)
│  │  ├─ public/                 # PublicHome, DriveCard, StudentApplyModal, AboutIron
│  │  ├─ auth/                   # LoginModal
│  │  ├─ tpo/                    # Dashboard, Drives, StudentMaster, Placements,
│  │  │                          # GlobalAnalytics, DriveAnalytics, DataExpiry, Security
│  │  ├─ coordinator/            # CoordinatorView
│  │  ├─ hr/                     # HrEvaluationView
│  │  ├─ layout/                 # Header, TpoSidebar
│  │  └─ common/                 # Modal, ConfirmDialog, StatusBadge, OfflineIndicator
│  ├─ hooks/                     # useOnlineStatus, usePWAInstall
│  └─ utils/                     # date (IST), csv, credentials, pwa, serverHelpers
├─ workers/iron-notify/
│  ├─ index.ts                   # Dispatch + queue consumer + cron
│  └─ webpush.ts                 # RFC 8291 encryption + VAPID signing
├─ public/                       # sw.js, manifest.webmanifest, icons, architecture PNG
├─ schema.sql                    # 17-table consolidated schema
├─ d1-seed.sql                   # TPO bootstrap template
├─ wrangler.example.toml         # D1 + service + queue bindings
├─ IRON_System_Architecture.md   # Full end-to-end architecture document (this file)
├─ CLOUDFLARE_DEPLOY.md
├─ DESIGN.md · PRODUCT.md · README.md
└─ package.json · vite.config.ts · tsconfig.json
```

---

<a id="tests"></a>

## 20. Concurrency & Verification

Historical local stress verification simulated **1,000–1,500 distinct students applying to one drive simultaneously**, plus duplicate submissions and ineligible candidates *(the temporary stress script was subsequently removed from the repo after verification)*.

| Scenario | Expected invariant |
|---|---|
| 1,000 distinct concurrent applies | Exactly 1,000 application rows |
| Same student submits at the same millisecond | 0 duplicates accepted (409) |
| Ineligible candidates apply | Stored `NOT_ELIGIBLE`, never enter round 1 pool |
| Round 1 candidates | No unenrolled eligible candidates |

### Recorded local-runtime results

| Run | Concurrency | Duration | Throughput | Outcome |
|---|---|---|---|---|
| 1 | 1,000 | 1.70 s | 601.9 req/s | Duplicates blocked, knee ≈ 1,000 writes (single-process `node:sqlite`) |
| 2 | 1,500 | 4.16 s | 366.7 req/s | Degraded throughput past the knee |

> These are **local-runtime** results, not production capacity claims. On the edge the same guarantees come from `UNIQUE` constraints, `db.batch()`, and retry + jitter.

### Verification gates

| Check | Command |
|---|---|
| Type check (app + API) | `npm run lint` |
| Push worker type check | `npx tsc -p workers/iron-notify/tsconfig.json --noEmit` |
| Production build | `npm run build` |
| Schema table count | `wrangler d1 execute ... --command "SELECT name FROM sqlite_master..."` |

---

<a id="design"></a>

## 21. Design System

| Token | Hex | Use |
|---|---|---|
| Deep Forest | `#395144` | Brand, active nav, headings, primary CTA |
| Muted Green | `#4E6C50` | Hover, icons, focus rings |
| Warm Bronze | `#AA8B56` | Accents (darkened `#765B30` for text) |
| Warm Ivory | `#F0EBCE` | Soft panels, highlights |

Typography: IBM Plex Sans + IBM Plex Mono (tabular numerals). WCAG AA contrast, 40 px+ touch targets, stacked mobile cards, safe-area insets.

---

<a id="anchors"></a>

## Appendix A — Anchor Index

Use these HTML anchors to deep-link into this document.

| Anchor | Link target |
|---|---|
| Overview | `#overview` |
| Pillars | `#pillars` |
| Context | `#context` |
| Topology | `#topology` |
| Stack | `#stack` |
| Request lifecycle | `#request-lifecycle` |
| Auth | `#auth` |
| Roles | `#roles` |
| Data | `#data` |
| Workflows | `#workflows` |
| Sync | `#sync` |
| Notifications | `#notifications` |
| API | `#api` |
| Security | `#security` |
| Performance | `#performance` |
| Retention | `#retention` |
| Local runtime | `#local` |
| Deployment | `#deploy` |
| Repository map | `#repo` |
| Tests | `#tests` |
| Design | `#design` |
| Back to top | `#toc` |

---

*Generated from the repository source of truth: `schema.sql`, `functions/api/[[route]].ts`, `src/server/*`, `src/services/*`, `workers/iron-notify/*`, `README.md`, `PRODUCT.md`, `DESIGN.md`, `CLOUDFLARE_DEPLOY.md`.*
