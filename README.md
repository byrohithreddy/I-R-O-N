# I.R.O.N. — Integrated Recruitment Operations Navigator

<div align="center">

**Campus Placement Operations & Edge-Accelerated Recruitment Workflow Engine**

[![React](https://img.shields.io/badge/React-19.0-395144?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-4E6C50?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Cloudflare D1](https://img.shields.io/badge/Database-Cloudflare%20D1%20SQLite-AA8B56?style=flat-square&logo=cloudflare)](https://developers.cloudflare.com/d1/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-4.0-395144?style=flat-square&logo=tailwindcss)](https://tailwindcss.com/)
[![License](https://img.shields.io/badge/License-Proprietary%20%2F%20All%20Rights%20Reserved-765B30?style=flat-square)](#license--intellectual-property)

[Overview](#overview) • [System Architecture](#system-architecture) • [Navigation & UX](#navigation--role-tailored-ux) • [Fresh Database Schema](#fresh-database-schema) • [Cloudflare Deployment](#cloudflare-deployment) • [Security](#security--credential-lifecycle) • [Optimizations](#performance--free-tier-optimizations) • [Test Report](#verification--test-report) • [License](#license--intellectual-property)

</div>

---

## Overview

**I.R.O.N. (Integrated Recruitment Operations Navigator)** is a proprietary campus placement management platform built for Training & Placement Officers (TPO), Student Coordinators, Company HR panels, and Students.

It runs on a **100% free-tier Cloudflare Pages + D1 SQLite architecture** with full parity on a local **Node.js + Express + SQLite** runtime. Every institutional rule—academic and gender eligibility screening, strict IST deadlines, duplicate prevention, atomic batch capacity, final-round selection handling, credential revocation on drive completion/cancellation, and 6-month retention archival—is enforced authoritatively at the database and API layer.

---

## System Architecture

[![Architecture diagram of byrohithreddy/i-r-o-n](https://gitdiagram.com/byrohithreddy/i-r-o-n/diagram.png)](https://gitdiagram.com/byrohithreddy/i-r-o-n?utm_source=readme&utm_medium=picture)

```
                     +------------------------------------------+
                     |        I.R.O.N. Standalone PWA           |
                     |    React 19 · TypeScript · Tailwind v4   |
                     |  sw.js · Web Push · Adaptive ETag Sync   |
                     +------------------------------------------+
                                          |
                               HTTPS / REST / Gzip
                                          |
                        +-----------------+-----------------+
                        |                                   |
          [ Cloudflare Pages Functions ]          [ Node.js / Express ]
           functions/api/[[route]].ts              src/server/routes.ts
                        |                                   |
                        v                                   v
            [ Cloudflare D1 SQLite ]               [ Local node:sqlite ]
            schema.sql (17 tables)                 WAL · PRAGMAs · Sync
                        |
          Service Binding (private)
                        v
            [ IRON_NOTIFY Worker ]  --->  [ Cloudflare Queue + DLQ ]
            workers/iron-notify/          iron-notifications
           Web Crypto RFC 8291 VAPID      5-min recovery & reminders
```

### Dual-Runtime Parity & Notification Isolation
- **Edge Runtime (`functions/api/[[route]].ts`)**: Serverless Cloudflare Pages Functions executing parameterized D1 statements and atomic `db.batch()` transactions with CORS exposing `ETag`, `X-Iron-Revisions`, and `Retry-After`.
- **Private Push Worker (`workers/iron-notify/`)**: Isolated Worker (`workers_dev = false`) reached only via private Service Binding, Cloudflare Queue (`iron-notifications` + DLQ), and a 5-minute cron trigger for stale outbox recovery and `DRIVE_UPCOMING` reminders. Encrypts Web Push payloads natively using Web Crypto RFC 8291 (`aes128gcm`) and ES256 VAPID JWTs.
- **Local Runtime (`server.ts` & `src/server/routes.ts`)**: Express server with identical API contracts, SQL constraints, PBKDF2/JWT verification, and zero-dependency `node:zlib` gzip compression for `/api` JSON payloads over 1 KB.
- **Shared Helpers (`src/utils/serverHelpers.ts`)**: Centralizes D1 parameter chunking (`<= 85` bound params per query), campus-NAT dual-key rate limiting, gender eligibility checks, notification template enforcement, push subscription URL validation, and scoped revision/ETag formatting.

---

## Navigation & Role-Tailored UX

Navigation is matched to each role's actual number of views rather than using one heavy bar everywhere:

- **Landing Page & Coordinator (2 views each)**: Slim floating white top bar containing a compact inline segmented switcher (`Drives | About` or `Assigned drive | Batch management`) with a floating thumb-zone bottom bar on mobile.
- **Company HR (1 primary view)**: Minimal single top bar (`Evaluation console` + `About` + `Sign out`) with no empty secondary navigation rail or unnecessary mobile bottom dock.
- **TPO Admin (6 core views + Analytics + About)**: Dedicated, detached collapsible left sidebar (`TpoSidebar.tsx`) organized into *Workspace*, *Directory & Records*, and *System* groups on desktop—plus a 4-tab bottom dock and slide-up "More" drawer on mobile.

---

## Fresh Database Schema

All legacy patch migrations have been removed. The entire database lives in a **single fresh 17-table schema** (`schema.sql`) plus one minimal bootstrap seed (`d1-seed.sql`):

- **`schema.sql`** — Authoritative fresh DDL for all 17 tables, foreign keys, `CHECK` constraints, `UNIQUE` indexes, and seeded `sync_revisions` scopes (`public`, `students`, `tpo`).
- **`d1-seed.sql`** — Clean placeholder template for creating the initial `Tpo_admin` account via `INSERT OR IGNORE` (copy to gitignored `d1-seed.local.sql` with a freshly generated salted PBKDF2 hash).

### Key Tables

| Table | Purpose |
| --- | --- |
| `users` | Staff accounts (`TPO`, `COORDINATOR`, `HR`) with `is_active`, `token_version`, and salted PBKDF2 hashes. |
| `students` | Permanent Student Master DB matching TPO import sheets (`ROLLNO`, `STUDENT NAME`, `BRANCH`, `EMAILID`, `PHONENO`, `GENDER`, `BACKLOGS`, `B.TECH CGPA`) with `CHECK(gender IN ('MALE','FEMALE','OTHER'))`. |
| `drives` | Recruitment drives with `backlog_rule TEXT`, `eligible_gender TEXT` (`ALL`, `MALE`, `FEMALE`), IST cutoff, and 6-month retention timestamp. |
| `drive_credentials` | Per-drive Coordinator and HR login credentials linked to `drives(id)`. |
| `rounds` | Ordered multi-round pipelines with exactly one designated Final Round. |
| `applications` | Student submissions enforcing `UNIQUE(drive_id, student_id)` and storing eligibility status. |
| `round_candidates` | Per-round candidate pool supporting `ACTIVE`, `HOLD`, and carry-forward evaluation states. |
| `batches` / `batch_students` | Fixed-capacity or unlimited coordinator batches enforcing `UNIQUE(round_id, student_id)` and atomic SQL capacity checks. |
| `evaluations` / `round_results` | HR scoring records and frozen round outcomes. |
| `placements` | Permanent verified placement records generated automatically on Final Round selection. |
| `drive_archives` | Audit metadata for purged drives after ZIP export. |
| `password_change_logs` | Security audit log for TPO password changes. |
| `sync_revisions` | Scoped monotonic revision table (`scope_key`, `revision`, `updated_at`) for fine-grained cache invalidation. |
| `student_notification_subscriptions` | Standalone PWA Web Push subscriptions enforcing **1 active device per student** (`student_roll_number` PK + unique `endpoint`). |
| `notification_outbox` | Temporary transactional outbox written inside `db.batch()` for guaranteed push dispatch (`event_key` UNIQUE); rows are deleted after delivery (not a history log). |

---

## Cloudflare Deployment

A complete step-by-step guide covering the all-in-one fresh setup (**Frontend: Cloudflare Pages**, **Backend: Cloudflare Workers / Pages Functions**, **Database: Cloudflare D1** from `schema.sql` + `d1-seed.sql`), `JWT_SECRET` setup, local testing, and post-deploy verification is available in:

**[Read the Cloudflare Deployment Guide (`CLOUDFLARE_DEPLOY.md`)](./CLOUDFLARE_DEPLOY.md)**

---

## Security & Credential Lifecycle

- **Strict 24-Hour Persistent Cookie Sessions**: Authenticated sessions issue a non-sliding 24-hour (`86400s`) `HttpOnly; Secure; SameSite=None; Partitioned` cookie (`iron_session`) bound to `users.token_version`, paired with CSRF origin/header checks. Changing passwords, marking drives `COMPLETED`/`CANCELLED`, or deleting a drive archive revokes access immediately.
- **Standalone PWA Push Privacy**: Push registration operates strictly inside the installed standalone PWA with zero student accounts and one active device per roll number (atomic UPSERT + `409 Conflict` cross-roll endpoint guard). Outbound push payloads use only fixed generic templates (`DRIVE_NEW`, `DRIVE_UPCOMING`, `ROUND_ADVANCED`, `SYSTEM_MAINTENANCE`) with zero student names, roll numbers, scores, or HR comments, and completed outbox rows are deleted automatically.
- **Drive-Status Credential Control**: When a TPO updates a drive's status inside the full **Edit Drive** modal:
  - Marking a drive **`COMPLETED`** or **`CANCELLED`** atomically deactivates the drive's Coordinator and HR credentials (`is_active = 0`) and bumps `token_version`, immediately terminating active sessions on their next request and returning a status-specific login error.
  - Returning a drive to **`UPCOMING`** or **`ONGOING`** reactivates those credentials (`is_active = 1`) so staff can log back in.
  - A full-width warning banner inside the Edit Drive modal confirms access revocation or restoration before saving.
- **Credential Sharing Preserved**: TPO retains direct view/copy access to Coordinator and HR credentials for seamless drive-day distribution.
- **Parameterized SQL**: All dynamic `IN` queries and batch evaluation/submission endpoints use chunked bound parameters with zero string interpolation.
- **Campus NAT Rate Limiting**: Roll-number lookups allow **120 req/min per IP** (accommodating shared campus Wi-Fi NAT) while throttling repeated lookups of the same `(IP, roll)` pair to **8 req/min**, with lazy map pruning capped at 5,000 keys.

---

## Performance & Free-Tier Optimizations

1. **Scoped `sync_revisions` & Conditional `ETag` (`304 Not Modified`)**: Reads check only relevant revision scopes (`public`, `drive:<id>`, `tpo`). Applications to Drive A do not invalidate `public` caches or Drive B's ETag.
2. **Adaptive Jittered Client Polling**: Jittered `setTimeout` loop (180–300s when healthy), pauses while `document.hidden` is true, applies exponential backoff on errors (5s → 10s → 20s → 40s), throttles focus refreshes to 15s, deduplicates in-flight GETs, and honors `Retry-After` headers.
3. **Atomic Capacity & Chunked D1 Queries**: `POST /api/batches/:id/assign` enforces capacity atomically in SQL (`INSERT ... SELECT ... WHERE ... NOT EXISTS`) and returns actual `meta.changes`. Bulk operations chunk `IN` clauses to `<= 85` parameters (safely under D1's 100-parameter limit).
4. **Edge Caching & Gzip**: Public GET routes emit `Cache-Control: public, max-age=15, stale-while-revalidate=30`, and local Express serves gzip-compressed JSON for `/api` responses over 1 KB.
5. **Lightweight Pagination & Mobile Optimization**: Supports optional `?paginated=1&page=&limit=` on `/api/students`, `?includeStudents=0` on `/api/sync`, responsive mobile card layouts, bottom-sheet modals, safe-area insets, and iOS input auto-zoom prevention.

---

## Placement Governance Rules

| Area | Rules Enforced |
| --- | --- |
| **Eligibility** | Minimum CGPA, active backlog rules (`0`, numeric limit, or `NOT_APPLICABLE`), allowed branches, and gender eligibility (`ALL`, `MALE`, `FEMALE`) verified server-side against Student Master DB. |
| **Deadlines (IST)** | Applications close strictly at `00:00 IST` on the drive date (`Asia/Kolkata`). |
| **Uniqueness** | `UNIQUE(drive_id, student_id)` blocks duplicate applications; `UNIQUE(round_id, student_id)` prevents double batching. |
| **HOLD Carry-Forward** | In non-final rounds, `HOLD` is non-rejection and moves candidates to the next round as pending evaluation. |
| **Final Round** | `HOLD` is disabled; `SELECT` automatically creates a permanent placement record. |
| **Batch Freezing** | Submitted batches freeze to read-only for coordinators with IST submission timestamps; HR can update via authorized re-submission. |
| **6-Month Retention** | Drive operational records expire 6 months after drive date (IST). Verified ZIP backup downloads precede safe drive purge; Student Master DB remains untouched. |

---

## Verification & Test Report

All verified suites and build checks pass cleanly:

| Category | Check | Result |
| --- | --- | --- |
| **Type Check** | `npm run lint` (`tsc --noEmit`) | **PASS** — 0 TypeScript errors |
| **Production Build** | `npm run build` (`vite build`) | **PASS** — Clean production bundle in `dist/` |
| **Student Master Import** | Excel (`.xlsx`/`.xls`), `.csv`, `.tsv`, wrapped headers, and Excel/Sheets paste (`ROLLNO`, `STUDENT NAME`, `BRANCH`, `EMAILID`, `PHONENO`, `GENDER`, `BACKLOGS`, `B.TECH CGPA`) | **PASS** |
| **Gender Eligibility** | Drive criteria enforcement for `ALL`, `MALE`, and `FEMALE` across client validation and both API runtimes | **PASS** |
| **Credential Lifecycle** | Marking drive `COMPLETED` / `CANCELLED` invalidates active Coordinator & HR sessions (`401`) and login (`403`); reopening to `UPCOMING` / `ONGOING` restores access | **PASS** |
| **Edge Sync & Caching** | Scoped `sync_revisions` vector responses and conditional `ETag` `304 Not Modified` validation | **PASS** |
| **D1 Safety & Capacity** | Chunked parameterized `IN` queries (`<= 85` params), atomic SQL batch capacity guard, and campus NAT dual-key rate limiting | **PASS** |
| **Compression & Parity** | Gzip compression active on Express `/api` JSON > 1 KB; identical API contract across Cloudflare Pages Functions and Express | **PASS** |
| **Role-Tailored Navigation** | Collapsible desktop sidebar + mobile 4-tab bar & More drawer for TPO; compact single-bar inline switcher for Landing, Coordinator, and HR | **PASS** |
| **Standalone PWA & Push** | Installable manifest, `public/sw.js` (strict `/api/*` bypass), mobile card layouts for all TPO views (`Placed Students`, `Data Retention`, `Dashboard`, `Drives`, `Students`), `IRON_NOTIFY` RFC 8291 Web Push Worker + Queue + DLQ | **PASS** |
| **Database Schema** | Single clean 17-table fresh schema (`schema.sql`) and minimal `d1-seed.sql` bootstrap with zero migrations folder | **PASS** |

---

## Design System

IRON uses a restrained, WCAG AA-compliant **4-color institutional palette** paired with **IBM Plex Sans** and **IBM Plex Mono** (tabular numerals):

- **Deep Forest `#395144`** — Primary brand, active navigation indicators, headings, primary CTAs.
- **Muted Green `#4E6C50`** — Secondary hover states, icons, active borders, visible keyboard focus rings.
- **Warm Bronze `#AA8B56`** — Restrained accents and active markers (with darkened `#765B30` for readable light-background text).
- **Warm Ivory `#F0EBCE`** — Subtle warm panels, highlights, and soft emphasis surfaces.

See [`DESIGN.md`](./DESIGN.md) for full derived tokens and contrast guidelines, and [`PRODUCT.md`](./PRODUCT.md) for role workflows.

---

## Project Structure

```
.
├── functions/api/[[route]].ts     # Cloudflare Workers backend (Pages Functions + D1 API)
├── public/
│   ├── icons/                     # Standalone PWA icons (192, 512, maskable-512)
│   ├── manifest.webmanifest       # Standalone PWA Web App Manifest
│   └── sw.js                      # App-shell cache & Web Push service worker (no /api caching)
├── workers/iron-notify/
│   ├── index.ts                   # Private push Worker (Service Binding, Queue consumer, cron)
│   ├── webpush.ts                 # Native Web Crypto RFC 8291 + ES256 VAPID signer
│   ├── tsconfig.json              # Isolated Worker TS config
│   └── wrangler.example.toml      # Worker Queue, D1 & Cron template (copy to wrangler.toml)
├── scripts/
│   └── test-concurrency.ts        # Concurrency & high-load simulation script
├── src/
│   ├── components/
│   │   ├── auth/                  # LoginModal
│   │   ├── common/                # Modal, ConfirmDialog, StatusBadge, PWAInstallButton, OfflineIndicator
│   │   ├── coordinator/           # CoordinatorView (batches & assignments)
│   │   ├── hr/                    # HrEvaluationView (scoring & batch freeze)
│   │   ├── layout/                # Floating Header & collapsible TpoSidebar
│   │   ├── public/                # PublicHome, NotificationRegistrationCard, DriveCard, Modals, AboutIron
│   │   ├── reactbits/             # Motion primitives (reduced-motion aware)
│   │   └── tpo/                   # Dashboard, Drives, Students, Placements, Analytics, Expiry, Security
│   ├── hooks/                     # usePWAInstall, useOnlineStatus
│   ├── server/
│   │   ├── crypto.ts              # PBKDF2 hashing & HMAC-SHA256 JWT utilities
│   │   ├── db.ts                  # Local node:sqlite WAL bootstrap & PRAGMAs
│   │   └── routes.ts              # Express REST API (parity with Edge Functions)
│   ├── services/
│   │   ├── api.ts                 # Typed HTTP client with dedup, 24h cookies & notifications API
│   │   ├── excelExport.ts         # NAAC/NIRF Excel export generator
│   │   └── storage.ts             # Scoped revision sync engine & client store
│   ├── types/                     # Domain TypeScript interfaces
│   ├── utils/
│   │   ├── csv.ts                 # RFC 4180 CSV parser & spreadsheet normalizer
│   │   ├── date.ts                # Asia/Kolkata IST utilities
│   │   ├── pwa.ts                 # Standalone mode & Web Push capability helpers
│   │   └── serverHelpers.ts       # Chunking, rate limiting, gender, templates & push validation
│   ├── App.tsx                    # Role shell, 24h session guard & adaptive sync scheduler
│   ├── index.css                  # Tailwind v4 theme & 4-color CSS variables
│   └── main.tsx                   # React 19 entrypoint & service worker registration
├── CLOUDFLARE_DEPLOY.md           # Step-by-step Pages + D1 + IRON_NOTIFY + GitHub auto-deploy guide
├── d1-seed.sql                    # Bootstrap TPO seed template (no committed hashes)
├── schema.sql                     # Authoritative fresh 17-table relational schema
├── server.ts                      # Express server entrypoint with gzip middleware
├── wrangler.example.toml          # Cloudflare Pages, D1 & Service Binding template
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
