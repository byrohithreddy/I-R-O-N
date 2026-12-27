# I.R.O.N. — Integrated Recruitment Operations Navigator

<div align="center">

**Campus Placement Operations & Edge-Accelerated Recruitment Workflow Engine**

[![React](https://img.shields.io/badge/React-19.0-395144?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-4E6C50?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Cloudflare D1](https://img.shields.io/badge/Database-Cloudflare%20D1%20SQLite-AA8B56?style=flat-square&logo=cloudflare)](https://developers.cloudflare.com/d1/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-4.0-395144?style=flat-square&logo=tailwindcss)](https://tailwindcss.com/)
[![License](https://img.shields.io/badge/License-Proprietary%20%2F%20All%20Rights%20Reserved-765B30?style=flat-square)](#license--intellectual-property)

[Overview](#overview) • [System Architecture](#system-architecture) • [Fresh Database Schema](#fresh-database-schema) • [Security & Credential Lifecycle](#security--credential-lifecycle) • [Performance & Free-Tier Optimizations](#performance--free-tier-optimizations) • [Placement Governance Rules](#placement-governance-rules) • [Design System](#design-system) • [Project Structure](#project-structure) • [License](#license--intellectual-property)

</div>

---

## Overview

**I.R.O.N. (Integrated Recruitment Operations Navigator)** is a proprietary campus placement management platform built for Training & Placement Officers (TPO), Student Coordinators, Company HR panels, and Students.

It runs on a **100% free-tier Cloudflare Pages + D1 SQLite architecture** with full parity on a local **Node.js + Express + SQLite** runtime. Every institutional rule—academic eligibility screening, strict IST deadlines, duplicate prevention, atomic batch capacity, final-round selection handling, credential revocation on drive completion/cancellation, and 6-month retention archival—is enforced authoritatively at the database and API layer.

---

## System Architecture

```
                     +------------------------------------------+
                     |             I.R.O.N. Web SPA             |
                     |    React 19 · TypeScript · Tailwind v4   |
                     |   Adaptive Sync · Scoped ETag Caching    |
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
            schema.sql / 0001_initial              WAL · PRAGMAs · Sync
                        |                                   |
                        +-----------------+-----------------+
                                          |
                            [ sync_revisions table ]
                       Scoped keys: public · students · tpo
                                 drive:<driveId>
```

### Dual-Runtime Parity
- **Edge Runtime (`functions/api/[[route]].ts`)**: Serverless Cloudflare Pages Functions executing parameterized D1 statements and atomic `db.batch()` transactions with CORS exposing `ETag`, `X-Iron-Revisions`, and `Retry-After`.
- **Local Runtime (`server.ts` & `src/server/routes.ts`)**: Express server with identical API contracts, SQL constraints, PBKDF2/JWT verification, and zero-dependency `node:zlib` gzip compression for `/api` JSON payloads over 1 KB.
- **Shared Helpers (`src/utils/serverHelpers.ts`)**: Centralizes D1 parameter chunking (`<= 85` bound params per query), campus-NAT dual-key rate limiting, and scoped revision/ETag formatting.

---

## Fresh Database Schema

All legacy patch migrations have been consolidated into a **single authoritative fresh schema**. Apply either `schema.sql` or `migrations/0001_initial_schema.sql` followed by `d1-seed.sql` on a fresh database:

- **`schema.sql`** — Canonical fresh DDL for all tables, foreign keys, `CHECK` constraints, `UNIQUE` indexes, and seeded `sync_revisions` scopes (`public`, `students`, `tpo`).
- **`migrations/0001_initial_schema.sql`** — Identical consolidated baseline migration for Cloudflare D1 (`wrangler d1 migrations apply`).
- **`d1-seed.sql`** — Minimal bootstrap seed inserting the initial `Tpo_admin` account via `INSERT OR IGNORE` (no duplicate DDL).

### Key Tables

| Table | Purpose |
| --- | --- |
| `users` | Staff accounts (`TPO`, `COORDINATOR`, `HR`) with `is_active`, `token_version`, and salted PBKDF2 hashes. |
| `students` | Permanent institutional Student Master DB (`roll_number`, `college`, `branch`, `department`, `academic_year`, `cgpa`, `active_backlogs`, `is_active`). |
| `drives` | Recruitment drives with `backlog_rule TEXT` (supports numeric limit or `NOT_APPLICABLE`), IST cutoff, and 6-month retention timestamp. |
| `rounds` | Ordered multi-round pipelines with exactly one designated Final Round. |
| `applications` | Student submissions enforcing `UNIQUE(drive_id, student_id)` and storing eligibility status. |
| `round_candidates` | Per-round candidate pool supporting `ACTIVE` and `HOLD` carry-forward states. |
| `batches` / `batch_students` | Fixed-capacity or unlimited coordinator batches enforcing `UNIQUE(round_id, student_id)` and atomic SQL capacity checks. |
| `evaluations` / `round_results` | HR scoring records and frozen round outcomes. |
| `placements` | Permanent verified placement records generated automatically on Final Round selection. |
| `drive_archives` | Audit metadata for purged drives after ZIP export. |
| `password_change_logs` | Security audit log for TPO password changes. |
| `sync_revisions` | Scoped monotonic revision table (`scope_key`, `revision`, `updated_at`) for fine-grained cache invalidation. |

---

## Security & Credential Lifecycle

- **Password Hashing & Session Revocation**: Salted PBKDF2-SHA256 verification and HMAC-SHA256 JWT tokens bound to `users.token_version`. Changing the TPO password increments `token_version`, invalidating all active sessions immediately and recording an entry in `password_change_logs`.
- **Drive-Status Credential Control**: When a TPO updates a drive's status inside the full **Edit Drive** modal:
  - Marking a drive **`COMPLETED`** or **`CANCELLED`** atomically deactivates the drive's Coordinator and HR credentials (`is_active = 0`) and bumps `token_version`, immediately terminating active sessions on their next request and displaying a clear status-specific login error.
  - Returning a drive to **`UPCOMING`** or **`ONGOING`** reactivates those credentials (`is_active = 1`) so staff can log back in.
  - A full-width warning banner inside the Edit Drive modal confirms access revocation or restoration before saving.
- **Credential Sharing Preserved**: TPO retains direct view/copy access to generated Coordinator and HR credentials for seamless drive-day distribution.
- **Parameterized SQL**: All dynamic `IN` queries and batch evaluation/submission endpoints use chunked bound parameters with zero string interpolation.
- **Campus NAT Rate Limiting**: Roll-number lookups allow **120 req/min per IP** (accommodating shared campus Wi-Fi NAT) while throttling repeated lookups of the same `(IP, roll)` pair to **8 req/min**, with lazy map pruning capped at 5,000 keys.

---

## Performance & Free-Tier Optimizations

1. **Scoped `sync_revisions` & Conditional `ETag` (`304 Not Modified`)**:
   - Reads check only the revision scopes relevant to the caller: `public` for unauthenticated visitors, `public` + `drive:<id>` for Coordinator/HR staff, and `tpo` for TPO admins.
   - An application submitted to Drive A does not invalidate `public` caches or Drive B's staff ETag.
2. **Adaptive Jittered Client Polling**:
   - Replaces fixed 25-second polling with a jittered `setTimeout` loop (180–300s when healthy), pauses completely while `document.hidden` is true, applies exponential backoff on errors (5s → 10s → 20s → 40s), throttles focus/visibility refreshes to a 15-second minimum, deduplicates in-flight GETs, and respects `Retry-After` headers on `429`.
3. **Lightweight Sync Comparison**:
   - Client storage validates updates using the compact server `revisions` vector instead of recursive `JSON.stringify` fingerprinting across full payloads.
4. **Atomic Capacity & Chunked D1 Queries**:
   - `POST /api/batches/:id/assign` enforces capacity atomically inside SQL (`INSERT ... SELECT ... WHERE ... NOT EXISTS`) and returns actual `meta.changes`.
   - Bulk student imports, batch assignments, bulk evaluations, and batch submissions chunk `IN` lookups to `<= 85` parameters (safely below D1's 100-parameter limit) and eliminate N+1 query loops.
   - `POST /api/batches/:id/submit` scopes application updates using `INNER JOIN batch_students` rather than scanning the full drive.
5. **Edge & Payload Efficiency**:
   - Public GET routes (`drives`, `placements`, non-draft `rounds`) emit `Cache-Control: public, max-age=15, stale-while-revalidate=30`.
   - `GET /api/students` supports optional `?paginated=1&page=&limit=` while keeping the default array contract backward-compatible.
   - `GET /api/sync` supports `?includeStudents=0` and removes silent `LIMIT 3000` truncation for TPO syncs.
   - Local Express runtime serves gzip-compressed JSON responses for `/api` payloads > 1 KB.

---

## Placement Governance Rules

| Area | Rules Enforced |
| --- | --- |
| **Eligibility** | Minimum CGPA, active backlog rules (`0`, numeric limit, or `NOT_APPLICABLE`), and allowed branches verified server-side against Student Master DB. |
| **Deadlines (IST)** | Applications close strictly at `00:00 IST` on the drive date (`Asia/Kolkata`). |
| **Uniqueness** | `UNIQUE(drive_id, student_id)` blocks duplicate applications; `UNIQUE(round_id, student_id)` prevents double batching. |
| **HOLD Carry-Forward** | In non-final rounds, `HOLD` is non-rejection and moves candidates to the next round as pending. |
| **Final Round** | `HOLD` is disabled; `SELECT` automatically creates a permanent placement record. |
| **Batch Freezing** | Submitted batches freeze to read-only for coordinators with IST submission timestamps; HR can update via authorized re-submission. |
| **6-Month Retention** | Drive operational records expire 6 months after drive date (IST). Verified ZIP backup downloads precede safe drive purge; Student Master DB remains untouched. |

---

## Design System

IRON uses a restrained, WCAG AA-compliant **4-color institutional palette** paired with **IBM Plex Sans** and **IBM Plex Mono** (tabular numerals):

- **Deep Forest `#395144`** — Primary brand, navigation chrome, hero surface, headings, primary CTAs.
- **Muted Green `#4E6C50`** — Secondary hover states, icons, active borders, visible keyboard focus rings.
- **Warm Bronze `#AA8B56`** — Restrained accents and active indicators (with darkened `#765B30` for readable light-background text).
- **Warm Ivory `#F0EBCE`** — Subtle warm panels, hero primary CTA fill, and high-contrast highlights on dark forest surfaces.

See [`DESIGN.md`](./DESIGN.md) for full derived tokens and contrast guidelines, and [`PRODUCT.md`](./PRODUCT.md) for role workflows.

---

## Project Structure

```
.
├── functions/api/[[route]].ts     # Cloudflare Pages Functions (D1 Edge API)
├── migrations/
│   └── 0001_initial_schema.sql    # Consolidated fresh D1 baseline migration
├── src/
│   ├── components/
│   │   ├── auth/                  # LoginModal
│   │   ├── common/                # Modal, ConfirmDialog, StatusBadge
│   │   ├── coordinator/           # CoordinatorView (batches & assignments)
│   │   ├── hr/                    # HrEvaluationView (scoring & batch freeze)
│   │   ├── layout/                # Two-tier institutional Header
│   │   ├── public/                # PublicHome, DriveCard, Apply & Details modals
│   │   ├── reactbits/             # Motion primitives (reduced-motion aware)
│   │   └── tpo/                   # Dashboard, Drives, Students, Placements, Analytics, Expiry, Security
│   ├── server/
│   │   ├── crypto.ts              # PBKDF2 hashing & HMAC-SHA256 JWT utilities
│   │   ├── db.ts                  # Local node:sqlite WAL bootstrap & PRAGMAs
│   │   └── routes.ts              # Express REST API (parity with Edge Functions)
│   ├── services/
│   │   ├── api.ts                 # Typed HTTP client with dedup & Retry-After
│   │   ├── excelExport.ts         # NAAC/NIRF Excel export generator
│   │   └── storage.ts             # Scoped revision sync engine & client store
│   ├── types/                     # Domain TypeScript interfaces
│   ├── utils/
│   │   ├── csv.ts                 # RFC 4180 CSV parser & escaper
│   │   ├── date.ts                # Asia/Kolkata IST utilities
│   │   └── serverHelpers.ts       # Shared chunking, rate limiting & revision helpers
│   ├── App.tsx                    # Role shell & adaptive jittered sync scheduler
│   ├── index.css                  # Tailwind v4 theme & 4-color CSS variables
│   └── main.tsx                   # React 19 entrypoint
├── d1-seed.sql                    # Clean bootstrap TPO seed (INSERT OR IGNORE)
├── schema.sql                     # Authoritative fresh relational schema
├── server.ts                      # Express server entrypoint with gzip middleware
├── wrangler.toml                  # Cloudflare Pages & D1 bindings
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
