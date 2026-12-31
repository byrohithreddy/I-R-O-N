# I.R.O.N. — Integrated Recruitment Operations Navigator

<div align="center">

**Institutional Campus Placement Platform · Standalone PWA · Edge-Native Serverless Architecture**

[![React](https://img.shields.io/badge/React-19.0-395144?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-4E6C50?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-4E6C50?style=flat-square&logo=vite)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-4.3-395144?style=flat-square&logo=tailwindcss)](https://tailwindcss.com/)
[![Recharts](https://img.shields.io/badge/Recharts-3.11-AA8B56?style=flat-square)](https://recharts.org/)
[![Cloudflare D1](https://img.shields.io/badge/Cloudflare-Pages%20%7C%20Workers%20%7C%20D1%20%7C%20Queues-AA8B56?style=flat-square&logo=cloudflare)](https://developers.cloudflare.com/)
[![PWA Ready](https://img.shields.io/badge/PWA-Standalone%20%26%20Web%20Push-395144?style=flat-square)](https://web.dev/progressive-web-apps/)
[![Architecture diagram](https://gitdiagram.com/diagram-badge.svg)](https://gitdiagram.com/byrohithreddy/i-r-o-n?utm_source=readme&utm_medium=badge)
[![License](https://img.shields.io/badge/License-Proprietary%20%2F%20All%20Rights%20Reserved-765B30?style=flat-square)](#license--intellectual-property)

[Highlights](#why-iron-stands-out) • [System Architecture](#system-architecture) • [Full Architecture Spec](./IRON_System_Architecture.md) • [PWA & Push Notifications](#standalone-pwa--push-notification-system) • [Database Schema](#fresh-database-schema-17-tables) • [Security](#security--24-hour-session-lifecycle) • [Governance Rules](#placement-governance-rules) • [Test Report](#verification--test-report) • [Deploy](#cloudflare-deployment) • [License](#license--intellectual-property)

</div>

---

## Why I.R.O.N. Stands Out

**I.R.O.N. (Integrated Recruitment Operations Navigator)** replaces fragmented spreadsheets, paper attendance sheets, and manual coordinator hand-offs with a single authoritative, mobile-first placement platform engineered for **Training & Placement Officers (TPO)**, **Student Coordinators**, **Company HR panels**, and **Students**.

- **Zero-Cost Edge Architecture with Full Local Parity** — Runs natively on **Cloudflare Pages + Workers (Pages Functions) + D1 SQLite + Queues**, paired with an identical local **Node.js + Express + `node:sqlite`** runtime sharing pure business-logic helpers.
- **Installable Standalone PWA + Privacy-Safe Web Push** — Students install IRON on Android or iOS and receive instant encrypted Web Push notifications via a private **`IRON_NOTIFY`** Worker using pure Web Crypto **RFC 8291 (`aes128gcm`)** and **ES256 VAPID** signing—with **zero student accounts** and **zero exposed PII** in notification payloads.
- **Database-Enforced Campus Rules** — Academic/gender eligibility screening, strict `00:00 IST` cutoff windows, duplicate prevention, atomic SQL batch capacity checks, `HOLD` carry-forward logic, Final-Round placement generation, and 6-month ZIP-backed retention archival are enforced server-side and in SQLite constraints.
- **Role-Tailored Workspace UX** — Every role gets the exact navigation footprint it needs across desktop and mobile: clean inline switchers for Public, Coordinator, and HR; a collapsible sidebar + mobile 4-tab bar + slide-up drawer for TPO; and dedicated stacked card views across every data-dense admin screen.
- **Single-Piece Fresh Database & Zero-Secret GitOps** — One consolidated **17-table `schema.sql`** (zero migration folders), clean placeholder templates (`wrangler.example.toml`, `d1-seed.sql`, `.env.example`), and automated GitHub → Cloudflare Pages deployments with zero secrets stored in Git.

---

## System Architecture

<div align="center">

![I.R.O.N. System Architecture](./public/system-architecture.png)

</div>

> **Deep-Dive Documentation:** Read the complete end-to-end architecture—diagrams, ER schema, request lifecycle, API reference, sync protocol, security, and deployment topology—in **[`IRON_System_Architecture.md`](./IRON_System_Architecture.md)** ([System Context](./IRON_System_Architecture.md#context) · [Deployment Topology](./IRON_System_Architecture.md#topology) · [Request Lifecycle](./IRON_System_Architecture.md#request-lifecycle) · [API Reference](./IRON_System_Architecture.md#api)).

### Architecture Pillars

| Layer | Technology & Entry Point | Responsibility |
| --- | --- | --- |
| **Frontend (Standalone PWA)** | React 19 · TypeScript 7 · Vite 8 · Tailwind CSS 4 · Recharts 3 (`src/`, `public/sw.js`, `public/manifest.webmanifest`) | Role-tailored dashboards, interactive global & drive analytics (Recharts + custom SVG funnel/heatmap), mobile card layouts, adaptive ETag sync, install prompts, offline awareness, and Web Push registration. |
| **Edge API Runtime** | Cloudflare Pages Functions (`functions/api/[[route]].ts`) | Serverless REST API at `/api/*` using parameterized D1 queries, atomic `db.batch()` transactions, 24h `HttpOnly` cookie sessions, and non-blocking push dispatch. |
| **Local API Runtime** | Node.js · Express · `node:sqlite` (`server.ts`, `src/server/routes.ts`) | Full API parity with WAL mode, PRAGMAs, PBKDF2/JWT auth, and zero-dependency `node:zlib` gzip compression for JSON > 1 KB. |
| **Database** | Cloudflare D1 / SQLite (`schema.sql` — **17 tables**) | Single authoritative relational schema enforcing foreign keys, `CHECK` constraints, `UNIQUE` indexes, scoped sync revisions, and transactional notification outbox. |
| **Async Notification Engine** | Private Worker `IRON_NOTIFY` (`workers/iron-notify/`) · Cloudflare Queues + DLQ | Isolated (`workers_dev = false`) Service-Binding worker handling RFC 8291 encryption, VAPID signing, queue consumption, dead-endpoint pruning, and 5-minute cron recovery. |
| **Shared Logic Core** | Pure TypeScript (`src/utils/serverHelpers.ts`) | Shared D1 parameter chunking (`<= 85` params), campus-NAT dual-key rate limiting, gender normalization, fixed notification templates, HTTPS push URL validation, and ETag builders. |

---

## Standalone PWA & Push Notification System

IRON delivers native-like mobile placement alerts without forcing students to create accounts, remember passwords, or expose sensitive academic records.

```
[ Drive Published / Round Advanced / Maintenance Trigger ]
                         │
            (Atomic SQLite / D1 db.batch())
                         ▼
             [ notification_outbox ]  (event_key UNIQUE)
                         │
        Non-blocking Service Binding (ctx.waitUntil)
                         ▼
       [ IRON_NOTIFY Worker (workers_dev = false) ]
                         │
                         ▼
        [ Cloudflare Queue: iron-notifications ]
           (DLQ: iron-notifications-dlq · 5 retries)
                         │
     Native Web Crypto RFC 8291 (aes128gcm) + ES256 VAPID
                         ▼
    [ Browser Push Service (FCM / Mozilla / Apple APNs) ]
                         │
                         ▼
        [ public/sw.js (v2) → Generic Safe Alert ]
         (Completed outbox row deleted immediately)
```

### Notification & PWA Guarantees

| Capability | Design & Safeguard |
| --- | --- |
| **Installable Standalone App** | `public/manifest.webmanifest` (`display: "standalone"`, `theme_color: "#395144"`, standard + maskable icons), iOS Safari *Add to Home Screen* modal guide, Chromium install prompt, and auto-hide once installed. |
| **Service Worker (`public/sw.js` `v2`)** | App-shell precaching + network-first navigation + stale-while-revalidate static assets. **Never caches `/api/*` requests.** Reads both `data.body` and `data.message` for resilient push display, deduplicates with `tag: <type>-<eventId>`, and always opens `/` on click. |
| **Strict One Device per Student** | Push registration runs inside standalone mode using roll-number lookup + name/branch confirmation + explicit consent checkbox. Atomic `UPSERT` replaces the previous device; attempting to register an already-linked device under a different roll number returns **`409 Conflict`**. |
| **Zero-PII Generic Payloads** | Only four fixed server-enforced templates are allowed: `DRIVE_NEW`, `DRIVE_UPCOMING`, `ROUND_ADVANCED`, and `SYSTEM_MAINTENANCE`. Student names, roll numbers, CGPA, scores, and HR comments **never** enter push payloads or logs. |
| **Exactly-Once Event Semantics** | `event_key` uniqueness prevents duplicates across retries, HR comment edits, or unchanged batch re-submissions. `ROUND_ADVANCED` fires **only** when a student genuinely transitions to `SELECTED`. |
| **Self-Healing & Zero History Bloat** | Dead push endpoints (`404`/`410`) are pruned automatically; transient failures (`429`/`5xx`) retry via Queue backoff; a 5-minute cron recovers stale rows and schedules `DRIVE_UPCOMING` alerts for tomorrow's IST drives. Completed outbox rows are **deleted** (not stored as logs). |
| **TPO Maintenance Console** | **TPO → Security → System Push Notifications** displays live active device & pending outbox counts with a confirmation-guarded broadcast button for the fixed `SYSTEM_MAINTENANCE` alert. |
| **Failure-Isolated Dispatch** | Push errors never block drive creation, round submission, or placement generation; safe status-only logs record counts (`sent`/`deleted`/`failed`) and HTTP codes without leaking endpoints or secrets. |

*Full pipeline diagram, outbox state machine, subscription rules, and cron recovery: [`IRON_System_Architecture.md` → Notifications & PWA](./IRON_System_Architecture.md#notifications).*

---

## Navigation & Role-Tailored UX

Every role receives an uncluttered workspace optimized for both desktop and standalone mobile screens (40px+ touch targets, safe-area insets, inline error banners, and zero native `alert()` calls in updated admin flows):

- **Public Students (2 views)**: Slim floating top bar (`Drives | About`), standalone PWA install card (browser) or push registration flow (installed app), live eligibility preview, and bottom thumb-zone dock on mobile.
- **Student Coordinators (2 views)**: Focused inline switcher (`Assigned drive | Batch management`) with atomic batch creation and capacity tracking.
- **Company HR (1 primary view)**: Minimal top bar (`Evaluation console | About | Sign out`) with distraction-free scoring, `HOLD` enforcement, and batch freeze submission.
- **TPO Admin (6 core views + Analytics + About)**: Detached collapsible desktop sidebar (`TpoSidebar.tsx`) grouped into *Workspace*, *Directory & Records*, and *System*—paired with a 4-tab mobile dock and slide-up sheet drawer. **Stacked mobile card views** power *Dashboard*, *Drives*, *Student Master*, *Placed Students*, and *6-Month Data Retention*.

---

## Fresh Database Schema (17 Tables)

No migration folders exist—the entire database initializes cleanly from a single consolidated **`schema.sql`** plus a placeholder **`d1-seed.sql`** bootstrap template. See the full entity-relationship diagram and index catalogue in **[`IRON_System_Architecture.md` → Data Architecture](./IRON_System_Architecture.md#data)**.

### Core & Access Control
| Table | Purpose & Key Constraints |
| --- | --- |
| `users` | Staff accounts (`TPO`, `COORDINATOR`, `HR`) with `username UNIQUE`, `is_active`, `token_version`, and salted PBKDF2-SHA256 hashes. |
| `students` | Permanent Student Master DB (`ROLLNO`, `STUDENT NAME`, `BRANCH`, `EMAILID`, `PHONENO`, `GENDER`, `BACKLOGS`, `B.TECH CGPA`); `roll_number UNIQUE`, `CHECK(gender IN ('MALE','FEMALE','OTHER'))`, case-insensitive roll index. |
| `drive_credentials` | Per-drive Coordinator & HR credentials (`drive_id UNIQUE`, `ON DELETE CASCADE`) supporting authorized TPO viewing/copying. |

### Recruitment Pipeline
| Table | Purpose & Key Constraints |
| --- | --- |
| `drives` | Drives with `minimum_cgpa`, `backlog_rule`, JSON `eligible_branches`, `eligible_gender` (`ALL`/`MALE`/`FEMALE`), IST `drive_date` & `application_deadline`, status lifecycle (`DRAFT`/`UPCOMING`/`ONGOING`/`COMPLETED`/`CANCELLED`), and 6-month `retention_expires_at`. |
| `rounds` | Ordered multi-round pipelines (`UNIQUE(drive_id, round_number)`) with round type validation and `is_final_round` flag. |
| `applications` | Student drive applications enforcing `UNIQUE(drive_id, student_id)`, server-verified `eligibility_status`, and audited TPO overrides. |
| `round_candidates` | Per-round candidate pool (`UNIQUE(round_id, student_id)`) tracking `ACTIVE`, `HOLD`, `PENDING_EVALUATION`, `DISCONTINUED`, and `REJECTED` carry-forward states. |
| `batches` | Fixed-capacity (`LIMITED`) or `UNLIMITED` coordinator batches with `OPEN`/`DRAFT`/`ACTIVE`/`SUBMITTED` status and freeze timestamps. |
| `batch_students` | Atomic batch membership enforcing `UNIQUE(round_id, student_id)` so no student can enter two batches in the same round. |
| `evaluations` | In-flight HR decisions (`SELECT`/`HOLD`/`REJECT`) enforcing `UNIQUE(batch_id, student_id)`. |
| `round_results` | Finalized frozen outcomes per round (`UNIQUE(round_id, student_id)`), audited by timestamp and evaluator. |
| `placements` | Permanent verified placement records auto-generated on Final-Round `SELECT` (supports multiple offers per student). |

### Governance, Security & Edge Sync
| Table | Purpose & Key Constraints |
| --- | --- |
| `drive_archives` | Audit metadata recorded after verified multi-CSV ZIP download and permanent drive purge (Master DB remains untouched). |
| `password_change_logs` | Security audit trail of TPO password rotations with timestamp, IP, user-agent, and status. |
| `sync_revisions` | Scoped monotonic revision vector (`public`, `students`, `tpo`, `drive:<id>`) replacing global triggers for minimal D1 writes and fast `ETag` invalidation. |

### Standalone PWA Notifications
| Table | Purpose & Key Constraints |
| --- | --- |
| `student_notification_subscriptions` | Web Push subscriptions keyed by `student_roll_number PRIMARY KEY` with `endpoint UNIQUE` (enforces 1 active device per student), `p256dh`, `auth`, and `is_active`. |
| `notification_outbox` | Ephemeral transactional outbox (`event_key UNIQUE`, `CHECK` on 4 allowed types and 5 status states, indexed on `(status, created_at)`). Deleted automatically upon delivery or 48h expiry—never a permanent notification history table. |

---

## Security & 24-Hour Session Lifecycle

- **Strict 24-Hour Persistent Cookie Sessions**: Authenticated sessions issue a non-sliding 24-hour (`86400s`) `HttpOnly; Secure; SameSite=None; Partitioned` cookie (`iron_session`) bound to `users.token_version`, eliminating repeated logins while strictly enforcing expiry on both server and client.
- **CSRF & CORS Hardening**: Mutating requests require matching origin / `X-Requested-With: IRON` header verification, and CORS only reflects the exact same origin with credentials.
- **Instant Revocation on Drive & Password Events**:
  - Marking a drive `COMPLETED` or `CANCELLED` atomically disables that drive's Coordinator & HR accounts (`is_active = 0`) and increments `token_version`—immediately terminating active sessions (`401`/`403`). Reopening to `UPCOMING`/`ONGOING` restores access.
  - Deleting a drive archive removes its drive-scoped users and records cleanly while keeping the Student Master DB intact.
  - Changing the TPO password immediately revokes all existing sessions and writes an audit record to `password_change_logs`.
- **Zero-Secret Git Hygiene**: `.gitignore` excludes `.env*`, `.dev.vars*`, `wrangler.toml` (root & Worker), `d1-seed.local.sql`, SQLite files, keys, and uploaded assets. All production secrets (`JWT_SECRET`, `VAPID_PRIVATE_KEY`) live strictly in Cloudflare encrypted secrets.
- **Parameterized SQL & SSRF Protection**: Every dynamic `IN` query uses chunked bound parameters (`<= 85` per statement). Push subscription validation enforces public `https://` URLs, blocks loopback/private IPv4 ranges, and validates encryption key lengths.
- **Campus NAT-Safe Rate Limiting**: Dual-key sliding-window limiter allows **120 req/min per IP** (college Wi-Fi friendly) while capping repeated `(IP, roll)` lookups at **8 req/min**, with bounded memory pruning (5,000 keys max).

*Detailed token validation flow, CSRF rules, and rate-limiter diagram: [`IRON_System_Architecture.md` → Authentication](./IRON_System_Architecture.md#auth) · [Security Architecture](./IRON_System_Architecture.md#security).*

---

## Performance & Free-Tier Edge Optimizations

1. **Scoped `sync_revisions` + Conditional `ETag` (`304 Not Modified`)**: Writes bump only affected scopes (`public`, `tpo`, `drive:<id>`), so activity in Drive A never busts Drive B's or the public board's cache.
2. **Adaptive Jittered Polling**: 180–300s jittered `setTimeout` interval while visible, pauses when `document.hidden`, applies exponential error backoff (5s → 10s → 20s → 40s), throttles tab-focus syncs to 15s, deduplicates in-flight requests, and honors `Retry-After`.
3. **Atomic SQL Batch Capacity**: `POST /api/batches/:id/assign` checks capacity atomically inside SQLite (`INSERT ... SELECT ... WHERE ... NOT EXISTS`) and returns actual `meta.changes`.
4. **Edge Caching & Gzip**: Public GET routes return `Cache-Control: public, max-age=15, stale-while-revalidate=30`; Express compresses `/api` JSON payloads over 1 KB with native `node:zlib`.
5. **Lightweight Queries**: Supports `?paginated=1&page=&limit=` on `/api/students` and `?includeStudents=0` on `/api/sync`.

*Sequence diagram and scope rules: [`IRON_System_Architecture.md` → Sync Engine](./IRON_System_Architecture.md#sync) · [Performance & Free-Tier Tuning](./IRON_System_Architecture.md#performance).*

---

## Placement Governance Rules

| Area | Rules Enforced |
| --- | --- |
| **Eligibility** | Minimum CGPA, active backlogs (`0`, numeric limit, or `NOT_APPLICABLE`), eligible branches, and gender (`ALL`, `MALE`, `FEMALE`) verified server-side against Master DB. |
| **Deadlines (IST)** | Applications close strictly at `00:00 IST` (`Asia/Kolkata`) on the drive date. |
| **Uniqueness** | `UNIQUE(drive_id, student_id)` prevents duplicate applications; `UNIQUE(round_id, student_id)` prevents double batching. |
| **HOLD Carry-Forward** | Non-final-round `HOLD` is non-rejection and forwards candidates to the next round as `PENDING_EVALUATION`. |
| **Final Round** | `HOLD` is disabled; `SELECT` atomically generates a permanent `placements` record. |
| **Batch Freezing** | Submitted batches freeze to read-only for coordinators with IST submission timestamps; HR retains authorized re-submission updates. |
| **6-Month Retention** | Temporary drive records expire 6 months post-drive (IST). Verified ZIP export precedes permanent purge; Student Master DB is never deleted. |

*Lifecycle state diagrams and promotion flow: [`IRON_System_Architecture.md` → Core Domain Workflows](./IRON_System_Architecture.md#workflows) · [Data Retention & Archival](./IRON_System_Architecture.md#retention).*

---

## Verification & Test Report

All verified build, type-safety, security, and architecture checks pass:

| Category | Verification Check | Result |
| --- | --- | --- |
| **Frontend & API Types** | `npm run lint` (`tsc --noEmit`) | **PASS** — 0 TypeScript errors |
| **Push Worker Types** | `npx tsc -p workers/iron-notify/tsconfig.json --noEmit` | **PASS** — 0 TypeScript errors |
| **Production Build** | `npm run build` (`vite build`) | **PASS** — Clean production bundle in `dist/` |
| **Secret & Hygiene Audit** | Grep scan for hardcoded passwords, private VAPID keys, `JWT_SECRET`, committed `wrangler.toml`, and `migrations/` | **PASS** — Clean repository, 0 leaked secrets, no `migrations/` folder |
| **Standalone PWA & `sw.js` v2** | Manifest icons (`192`, `512`, `maskable-512`), offline banner, `/api/*` cache bypass, `body`/`message` payload parity fix | **PASS** |
| **Push Pipeline & Isolation** | Private `IRON_NOTIFY` (`workers_dev = false`), RFC 8291 AES-128-GCM + ES256 VAPID Web Crypto signing, per-device crypto error isolation, privacy-safe status counts | **PASS** |
| **24h Session & Revocation** | Non-sliding 24h `HttpOnly` cookie session, CSRF validation, immediate invalidation on `COMPLETED`/`CANCELLED`, password change, and archive delete | **PASS** |
| **Database Schema** | Single consolidated 17-table `schema.sql` with FK, `CHECK`, `UNIQUE`, and outbox indexes + clean `d1-seed.sql` | **PASS** |
| **Mobile & TPO UX** | Stacked mobile cards across *Dashboard*, *Drives*, *Student Master*, *Placed Students*, and *Data Retention*; inline error banners; 40px+ touch targets | **PASS** |
| **Edge Sync & D1 Safety** | Scoped `sync_revisions` + `ETag` `304`, chunked `IN` queries (`<= 85` params), atomic capacity guard, campus NAT rate limiting | **PASS** |
| **Import, Eligibility & Exports** | Excel/CSV/TSV wrapped-header import, gender eligibility (`ALL`/`MALE`/`FEMALE`), multi-CSV ZIP archive export, NAAC/NIRF Excel export | **PASS** |

*Historical local concurrency benchmark results and verification gates: [`IRON_System_Architecture.md` → Concurrency & Verification](./IRON_System_Architecture.md#tests).*

---

## Cloudflare Deployment

Deploy the full stack—**Frontend (Pages)**, **API (Pages Functions)**, **Database (D1 — 17 tables)**, **Queues + DLQ**, and the **private `IRON_NOTIFY` Worker**—with automated **GitHub → Cloudflare Pages** builds and zero secrets in Git:

**[Read the Complete Cloudflare Deployment Guide (`CLOUDFLARE_DEPLOY.md`)](./CLOUDFLARE_DEPLOY.md)** · **[Deployment Pipeline & Topology (`IRON_System_Architecture.md`)](./IRON_System_Architecture.md#deploy)**

Quick command checklist:
```bash
npm install
npm run lint && npm run build
npx tsc -p workers/iron-notify/tsconfig.json --noEmit
```

---

## Design System

IRON uses a restrained, WCAG AA-compliant **4-color institutional palette** paired with **IBM Plex Sans** and **IBM Plex Mono** (tabular numerals):

- **Deep Forest `#395144`** — Primary brand, active navigation indicators, headings, primary CTAs.
- **Muted Green `#4E6C50`** — Secondary hover states, icons, active borders, visible keyboard focus rings.
- **Warm Bronze `#AA8B56`** — Restrained accents and active markers (with darkened `#765B30` for readable light-background text).
- **Warm Ivory `#F0EBCE`** — Subtle warm panels, highlights, and soft emphasis surfaces.

See [`DESIGN.md`](./DESIGN.md) for derived tokens, [`PRODUCT.md`](./PRODUCT.md) for full institutional workflows, and [`IRON_System_Architecture.md`](./IRON_System_Architecture.md#design) for the architecture summary.

---

## Project Structure

```
.
├── functions/api/[[route]].ts     # Cloudflare Pages Functions API (D1 + 24h cookies + push dispatch)
├── public/
│   ├── icons/                     # Standalone PWA icons (192, 512, maskable-512)
│   ├── icon.svg                   # Vector brand mark
│   ├── manifest.webmanifest       # Standalone PWA Web App Manifest
│   ├── sw.js                      # Service worker v2 (app-shell cache, no /api cache, Web Push)
│   └── system-architecture.png    # System architecture diagram
├── workers/iron-notify/
│   ├── index.ts                   # Private push Worker (Service Binding, Queue consumer, 5-min cron)
│   ├── webpush.ts                 # Pure Web Crypto RFC 8291 (aes128gcm) + ES256 VAPID signer
│   ├── tsconfig.json              # Isolated Worker TypeScript config
│   └── wrangler.example.toml      # Queue, DLQ, D1 & Cron template (copy to gitignored wrangler.toml)
├── src/
│   ├── components/
│   │   ├── analytics/             # ConversionFunnel, HeroMetricCard & analyticsTheme (Recharts charts + SVG funnel/heatmap)
│   │   ├── auth/                  # LoginModal
│   │   ├── common/                # Modal, ConfirmDialog, StatusBadge, PWAInstallButton, OfflineIndicator
│   │   ├── coordinator/           # CoordinatorView (batches & assignments)
│   │   ├── hr/                    # HrEvaluationView (scoring, HOLD & batch freeze)
│   │   ├── layout/                # Floating Header & collapsible TpoSidebar
│   │   ├── public/                # PublicHome, NotificationRegistrationCard, DriveCard, Modals, AboutIron
│   │   ├── reactbits/             # Reduced-motion-aware motion primitives
│   │   └── tpo/                   # Dashboard, Drives, Students, Placements, GlobalAnalytics, DriveAnalytics, Expiry, Security
│   ├── hooks/                     # usePWAInstall, useOnlineStatus
│   ├── server/
│   │   ├── crypto.ts              # PBKDF2 hashing & HMAC-SHA256 JWT helpers
│   │   ├── db.ts                  # Local node:sqlite WAL bootstrap & PRAGMAs
│   │   └── routes.ts              # Express REST API (parity with Cloudflare Edge Functions)
│   ├── services/
│   │   ├── api.ts                 # Typed HTTP client (24h cookies, dedup, Retry-After, notifications)
│   │   ├── excelExport.ts         # NAAC/NIRF Excel export generator
│   │   └── storage.ts             # Scoped revision sync engine & client store
│   ├── types/                     # Domain TypeScript interfaces
│   ├── utils/
│   │   ├── csv.ts                 # RFC 4180 CSV parser & spreadsheet normalizer
│   │   ├── date.ts                # Asia/Kolkata IST utilities
│   │   ├── pwa.ts                 # Standalone mode & Web Push capability helpers
│   │   └── serverHelpers.ts       # Chunking, rate limiting, gender, templates & push validation
│   ├── App.tsx                    # Role shell, 24h session guard, OfflineIndicator & adaptive sync
│   ├── index.css                  # Tailwind v4 theme & 4-color CSS variables
│   └── main.tsx                   # React 19 entrypoint & service worker registration
├── .env.example                   # Environment variable template (no secrets)
├── IRON_System_Architecture.md    # End-to-end architecture doc (ASCII diagrams, ER, API, security)
├── CLOUDFLARE_DEPLOY.md           # Full Pages + D1 + Queues + IRON_NOTIFY + GitHub auto-deploy guide
├── d1-seed.sql                    # Placeholder TPO bootstrap seed template
├── schema.sql                     # Authoritative fresh 17-table relational schema
├── server.ts                      # Express server entrypoint with gzip middleware
├── wrangler.example.toml          # Pages, D1, Queue & Service Binding template
├── PRODUCT.md                     # Roles, workflows & governance rules
├── DESIGN.md                      # 4-color palette & UI system tokens
└── README.md                      # Project documentation
```

---

## 🔒 License & Intellectual Property

**Copyright © 2026 Mushke Rohith Reddy. All Rights Reserved.**

### PROPRIETARY AND CONFIDENTIAL

This software, including all source code, documentation, designs, database schemas, interfaces, and intellectual property associated with **I.R.O.N. (Institutional Recruitment & Operations Network)**, is strictly proprietary and the exclusive property of **Mushke Rohith Reddy**.

#### Terms & Usage Restrictions:
1. **No Unauthorized Use**: You may **NOT** copy, modify, distribute, reproduce, sublicense, publish, sell, host, mirror, or commercially exploit this software or any portion of its code without explicit, prior written authorization and licensing from the copyright holder.
2. **No Free or Public Distribution**: This project is **NOT** open-source software and is **NOT** provided under MIT, Apache, GPL, or any other public/copyleft license. No individual or entity is permitted to deploy, fork, or use this application without a verified license agreement.
3. **No Reverse Engineering**: Reverse engineering, decompiling, extracting, or repurposing proprietary business logic, scoring mechanisms, and rule engines from this project is strictly prohibited.

For licensing inquiries, institutional deployments, or commercial partnerships, please contact:
📧 **rohith2005hyd@gmail.com**

---

<div align="center">
  <sub>Designed & Architected by <b>Mushke Rohith Reddy</b></sub>
</div>
