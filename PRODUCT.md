# IRON — Product Specification

**Integrated Recruitment Operations Navigator** is a campus placement management platform built for universities operating high-concurrency recruitment drives on a zero-cost Cloudflare Pages + D1 SQLite architecture (with a local Express + SQLite parity runtime).

## Roles & Access Model

| Role | Authentication | Scope | Primary Responsibilities |
| --- | --- | --- | --- |
| **Student / Public** | None (roll-number lookup only) | Public drives (`status != 'DRAFT'`) | Browse drives, review criteria, verify academic record against Student Master DB, submit single application per drive. |
| **TPO Admin** | Username/password JWT + `token_version` | Full institution | Manage drives & rounds, maintain permanent Student Master DB, override eligibility, view/share drive credentials, monitor analytics, export NAAC/NIRF workbooks, manage 6-month retention archives, rotate TPO password. |
| **Student Coordinator** | Drive-scoped credentials | Single assigned drive | Create round batches (limited or unlimited capacity), assign eligible/held candidates across rounds without double-assignment, monitor frozen batch outcomes. |
| **Company HR** | Drive-scoped credentials | Single assigned drive | Evaluate candidates in assigned batches (`SELECT`, `HOLD`, or untouched → auto-rejected), submit & freeze batches, update submitted evaluations when authorized, automatically generate permanent placements on Final Round selection. |

## Core Workflows

1. **Drive Provisioning & Credential Lifecycle**
   - TPO configures job role, package, CGPA/backlog rules, eligible branches, IST schedule, and multi-round pipeline with exactly one designated Final Round.
   - Each drive generates dedicated Coordinator and HR credentials viewable and copyable by TPO for direct sharing.
   - Marking a drive `COMPLETED` or `CANCELLED` in the full **Edit Drive** modal immediately deactivates both drive accounts and increments `users.token_version`, terminating active sessions on their next request. Switching status back to `UPCOMING` or `ONGOING` reactivates those credentials.

2. **Zero-Login Student Applications**
   - Students look up their college roll number against the authoritative Student Master DB (no self-reported academic scores).
   - Eligibility is verified server-side against CGPA, active backlogs, and branch rules before the strict `00:00 IST` cutoff on the drive date.
   - Ineligible submissions are recorded as `NOT_ELIGIBLE` for optional TPO administrative override.
   - Duplicate submissions per drive are blocked at the database layer (`UNIQUE(drive_id, student_id)`).

3. **Coordinator Batching & Concurrency Safety**
   - Coordinators organize round candidates into fixed-capacity or unlimited batches.
   - `UNIQUE(round_id, student_id)` prevents double-assignment across concurrent coordinators.
   - Atomic SQL capacity checks ensure concurrent requests cannot exceed a batch's fixed limit.

4. **HR Evaluation, Batch Freezing & Placement Generation**
   - Non-final rounds permit `SELECT` (promote to next round), `HOLD` (non-rejection carry-forward), or no action (auto-reject on submit).
   - Final Round disables `HOLD`; `SELECT` creates permanent placement records.
   - Submitted batches freeze for coordinators while remaining auditable and HR-editable via server recomputation.

5. **Data Separation & 6-Month Retention**
   - **Student Master DB** is permanent institutional data.
   - **Drive operational records** (applications, rounds, batches, evaluations, results) expire 6 months after drive date (IST calendar arithmetic). TPO downloads a verified multi-CSV ZIP archive before purging a drive; Master DB records remain untouched.

## Governance Rules Summary

- **Strict IST Timezone (`Asia/Kolkata`)**: Cutoff at `00:00 IST`, IST timestamps for batch submission, retention countdowns, and export filenames.
- **Database-Authoritative Constraints**: Foreign keys, `CHECK` constraints, and composite `UNIQUE` indexes enforce integrity independently of client validation.
- **Free-Tier Efficiency**: Scoped `sync_revisions` counters, conditional `ETag` / `304 Not Modified` caching, adaptive jittered polling with tab-visibility pause, chunked SQL (`<= 85` bound parameters per query), and dual campus-NAT rate limiting.
