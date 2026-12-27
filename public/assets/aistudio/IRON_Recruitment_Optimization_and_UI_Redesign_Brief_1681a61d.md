# IRON Recruitment — Engineering Optimization & Complete UI Redesign Brief

> **Purpose:** Use this document as the implementation specification for the IRON Recruitment codebase. It combines the supplied Cloudflare performance report and repository audit, excludes the coordinator/HR password direct-sharing report as requested, and adds a complete application-wide UI redesign brief.

## Non-negotiable implementation rules

1. **Do not break existing application behaviour.** Treat the current application as production software, not a greenfield rebuild.
2. **Inspect before editing.** Read the repository structure, package scripts, current routes, components, state management, API contracts, database schema, migrations, and existing tests before changing anything.
3. **Preserve product functionality.** Keep all existing roles, permissions, workflows, business rules, data relationships, validations, and integrations working. Do not remove features just because they are inconvenient to redesign.
4. **No speculative rewrites.** Make focused, incremental changes. Do not replace the framework, routing, state management, database, authentication, or hosting architecture unless the existing code proves that a change is necessary and the user explicitly approves it.
5. **Use a separate Git branch.** Never work directly on `main`. Check the working tree first and preserve any pre-existing user changes. Do not overwrite or discard uncommitted work.
6. **Keep database changes backward-safe.** Use additive, reversible migrations where possible. Never delete/rename columns, tables, or data until every read/write path and migration sequence has been verified. Back up or use a staging database for migration testing.
7. **Keep production and development implementations aligned.** The Cloudflare Pages Functions implementation is production-critical; do not update only the local Express implementation.
8. **Do not weaken security to improve performance.** Preserve authentication, authorization, input validation, session handling, and role/drive-level access checks.
9. **Do not deploy to production automatically.** Build and test locally or in staging. Stop before production deployment and request approval.
10. **Do not claim tests passed unless they were actually run.** Record exact commands, results, warnings, and any tests that could not be run.

## Required workflow and completion gate

### Before implementation
- Create a baseline inventory of every route, role, screen, major interaction, API endpoint, and database entity.
- Run the existing install/build/test/lint/type-check commands and record the baseline. If a baseline command already fails, identify it before making changes.
- Capture screenshots of the current UI at desktop, tablet, and mobile sizes for the major role dashboards and critical flows.
- Map each screen to the data and permissions it uses.
- Identify shared components and design tokens before changing styling.
- Create a task checklist and implement in small, reviewable milestones.

### During implementation
- Make one coherent change at a time.
- After each milestone, run the narrowest relevant tests and inspect the diff.
- Keep API request/response contracts compatible unless a coordinated frontend/backend migration is implemented.
- Add or update tests for changed behaviour.
- Preserve loading, empty, error, success, disabled, permission-denied, and offline states.
- Avoid broad search-and-replace edits across business logic.
- Do not use mock data as a substitute for real application data in production paths.
- Do not leave TODOs, placeholder controls, dead buttons, fake interactions, or incomplete screens.

### Before declaring completion
The work is complete only when all applicable checks below have been run and reported:
- Dependency installation succeeds from the lockfile.
- Production build succeeds.
- TypeScript/type checks succeed.
- Lint succeeds, or pre-existing failures are clearly separated.
- Unit/integration tests pass.
- Critical end-to-end workflows pass for every role.
- Responsive layouts are checked at desktop, tablet, and mobile breakpoints.
- Browser console has no new uncaught errors.
- Network requests show no new failing API calls.
- Authentication, authorization, data persistence, and refresh/reload behaviour are verified.
- Database migrations are tested against a staging copy.
- Performance tests are run against staging, not the live placement database.
- Final diff is reviewed for accidental deletions, secrets, debug code, and unrelated changes.
- Provide a concise report listing changed files, implemented work, commands run, test results, remaining risks, and anything not verified.

If a check fails, fix it and rerun the relevant checks. Do not hide failures or label an incomplete build as successful.

---

# Complete application UI redesign

## Design direction

Redesign the **entire IRON Recruitment interface**, not just the landing page or one dashboard. Apply one coherent visual system across all roles, routes, dialogs, tables, forms, navigation, authentication screens, empty states, loading states, and responsive layouts.

The product is an operational college placement/recruitment platform. The UI should feel like a polished, dependable enterprise product: calm, precise, information-dense where needed, easy to scan, and fast to operate. Avoid generic AI-generated dashboard styling, excessive decoration, oversized cards, gratuitous gradients, glassmorphism, and inconsistent component patterns.

The redesign must improve usability without changing the meaning or behaviour of the application.

## Required colour palette

Use these four colours as the foundation. Do not replace them with a different palette.

| Token | Hex | Intended use |
|---|---|---|
| Deep forest | `#395144` | Primary brand colour, primary navigation emphasis, key headings, strong actions |
| Muted green | `#4E6C50` | Secondary actions, selected states, supporting emphasis |
| Warm bronze | `#AA8B56` | Restrained accent, highlights, status emphasis where semantically appropriate |
| Warm ivory | `#F0EBCE` | Warm surface/background accent, subtle panels, selected neutral surfaces |

Derive accessible supporting shades from these colours for hover, active, border, text, and surface states. Keep semantic status colours (success, warning, error, information) distinguishable; do not force every status into the brand palette.

### Suggested token starting point

```css
:root {
  --color-brand-900: #395144;
  --color-brand-700: #4E6C50;
  --color-accent-500: #AA8B56;
  --color-warm-100: #F0EBCE;

  /* Derive these from the palette and verify contrast before shipping. */
  --color-text-primary: #1F2B24;
  --color-text-secondary: #5E685F;
  --color-surface: #FFFFFF;
  --color-page: #F7F8F5;
  --color-border: #E1E6DE;
  --color-focus: #4E6C50;
}
```

The values above are a starting token map, not permission to ignore contrast testing. Verify WCAG AA contrast for normal text, large text, controls, focus indicators, and disabled states. Avoid using warm ivory as a text colour on white or pale backgrounds.

## Visual system requirements

- Establish a consistent typography scale with clear hierarchy. Use a highly legible sans-serif family already available in the project or a well-supported web font; avoid adding unnecessary font dependencies.
- Use a consistent spacing scale, radii, border treatment, elevation, and icon sizing.
- Prefer clean surfaces, subtle borders, restrained shadows, and strong alignment over nested cards everywhere.
- Use the deep forest colour for primary actions and important navigation states. Use bronze sparingly as an accent, not as a second primary action colour.
- Build reusable design tokens and shared components rather than styling each page independently.
- Keep tables and operational data compact, readable, sortable/filterable where the existing feature supports it, and usable on narrow screens.
- Use clear typography and hierarchy for page titles, section titles, metadata, labels, helper text, and data values.
- Make interaction states explicit: hover, focus-visible, active, selected, disabled, loading, success, warning, and error.
- Add restrained transitions only where they improve feedback. Respect `prefers-reduced-motion`.
- Use consistent iconography. Do not mix emoji, unrelated icon libraries, and arbitrary Unicode symbols as interface icons.
- Avoid visual noise: no unnecessary charts, decorative widgets, redundant KPI cards, or repeated card grids when a table or structured list is more appropriate.

## Application-wide redesign scope

Inspect the actual route/component inventory and redesign all applicable screens, including:

- Public entry and authentication screens.
- Student-facing pages and application workflows.
- Coordinator dashboards and drive/candidate management workflows.
- HR dashboards, candidate review, and evaluation workflows.
- TPO/admin dashboards, student master data, drive management, rounds, batches, results, and placements.
- Shared navigation, headers, sidebars, breadcrumbs, tabs, filters, search, pagination, tables, forms, dialogs, drawers, toasts, alerts, and confirmation flows.
- Loading skeletons, empty states, error states, permission-denied states, and not-found states.

Do not assume every named screen exists exactly as described. Confirm the actual project routes and components first, then map this scope to the real application.

## UX and responsive requirements

- Make the most frequent task for each role obvious and quick to complete.
- Keep role-specific navigation focused; do not expose actions a role is not authorized to perform.
- Make current context visible: selected drive, round, batch, candidate, and relevant status.
- Preserve all existing labels and domain terminology unless there is a clear usability issue; do not silently change business meaning.
- Forms must have clear labels, validation messages, required-field indicators, and submission feedback.
- Destructive actions require confirmation and clear consequences.
- Tables must provide usable horizontal overflow or a deliberate responsive alternative on mobile; do not simply shrink text until it is unreadable.
- Dialogs and drawers must fit smaller screens, support keyboard navigation, and have a clear close path.
- Maintain visible focus indicators and sensible tab order.
- Ensure touch targets are comfortably usable on mobile.
- Do not hide critical actions or information behind hover-only interactions.

## UI redesign acceptance criteria

- All existing screens are covered by the new design system.
- Shared components look and behave consistently across roles.
- The supplied four-colour palette is visibly and consistently applied.
- Text and controls meet accessibility contrast requirements.
- Desktop, tablet, and mobile layouts are intentionally designed and tested.
- Existing application workflows behave exactly as before, except for explicitly approved improvements.
- No dead buttons, broken links, clipped content, overlapping elements, or inaccessible dialogs.
- No new console errors or failed network requests are introduced.
- Before/after screenshots are captured for the major screens.

---

# Impeccable design skill — use it during the redesign

Use the official **Impeccable** agent skill by `pbakaus` as the design-quality framework. It is intended for designing, redesigning, auditing, critiquing, and polishing frontend interfaces.

Official repository: https://github.com/pbakaus/impeccable

Install command:

```bash
npx skills add https://github.com/pbakaus/impeccable --skill impeccable
```

Install it into the skill directory supported by the coding agent being used. Common project-local locations include:
- `.agents/skills/impeccable/` for Codex-compatible agent skill discovery.
- `.agent/skills/impeccable/` for Google Antigravity-style discovery.
- Use the official repository's current installation instructions for other agents.

Do not fabricate or hand-write a partial copy of the Impeccable skill and claim it is the full skill. Install/copy the official skill and its supporting reference files so the agent can read the actual `SKILL.md`, playbooks, and scripts. If the current coding environment cannot install or load agent skills, state that limitation and still follow the design requirements in this document.

### Required Impeccable usage

1. Read the installed `impeccable/SKILL.md` and follow its setup instructions.
2. Inspect the actual application and establish the product context before design work.
3. Treat this request as a **replacement visual world / full redesign**, not a small polish pass. Preserve product truth, workflows, data, and native interaction patterns while replacing the old visual language.
4. Use the specified palette as a pinned requirement. The brief and palette take precedence over the agent's default aesthetic preferences.
5. Read the skill's required new-work and craft-floor references before editing UI code.
6. Create/update `PRODUCT.md` and `DESIGN.md` where supported by the skill. `DESIGN.md` must document the actual tokens, typography, spacing, components, and interaction patterns used in the redesigned application.
7. Use the skill's critique/audit workflow after implementation. Fix issues found rather than merely writing a critique report.
8. Verify rendered screens at real desktop/tablet/mobile sizes using the available browser tooling or the skill's screenshot workflow.
9. Keep the skill's supporting markdown/reference files available in the repository-local skill directory; do not copy only the main `SKILL.md` if the skill expects supporting files.

Useful Impeccable references:
- Official repository: https://github.com/pbakaus/impeccable
- Design documentation reference: https://github.com/pbakaus/impeccable/blob/main/.agent/skills/impeccable/reference/document.md

---

# Engineering and performance report — supplied baseline

The following report is retained from the supplied performance analysis. Treat its Cloudflare quota figures as the report's dated baseline and verify current platform limits against official Cloudflare documentation before implementation. Treat recommendations as hypotheses to validate against the actual code and runtime.

Bro, this changes the optimization strategy significantly.

If Iron Recruitment must remain 100% free, we should not design it like an application that can simply upgrade its database, add more servers, or purchase a caching service when traffic increases.

We need to design it around the limits of Cloudflare's free infrastructure.

My objective would be:

Get the maximum practical performance, reliability and concurrent-user capacity out of Cloudflare Free without introducing paid dependencies.

And I want to make one distinction clear: achieving maximum potential doesn't mean maximizing the number of requests. It means handling real placement-season traffic with low latency, minimal database consumption, no data loss, and no concurrency bugs.

I'll use your performance report as the baseline and distinguish three things:
1. What Cloudflare Free actually provides.
2. Which problems in your report are architectural and must be fixed.
3. How to redesign the application to work efficiently within those limits.
1. Cloudflare Free Tier: the limits we must design around
I checked Cloudflare's current official documentation, including its Workers, D1, Pages and KV limits.

These are the limits relevant to your architecture as of December 27, 2026.
Cloudflare Workers Free
₹0 / month

100,000
Requests per day

10 ms
CPU time per request

128 MB
Memory per Worker

50
External subrequests per invocation


The 100,000 requests are shared across your Workers and Pages Functions. The daily counter resets at midnight UTC. 

Cloudflare Workers docs+1

Cloudflare D1 Free
5 million
Rows read per day

100,000
Rows written per day

500 MB
Maximum individual database size

5 GB
Total account storage

1,000
Queries per Worker invocation

100
Bound parameters per SQL query


D1 also provides seven days of Time Travel on Free. 

Cloudflare D1 docs+1

Cloudflare Pages Free
- Static asset requests: unlimited and free.
- 20,000 files per project.
- 25 MB maximum individual asset.
- 500 builds per month.
- Pages Functions consume the shared Workers request quota.


Cloudflare Pages docs+1


There are three particularly important things hidden in these limits.
A. Your API request quota can become a problem before your server does
Suppose 300 students have your dashboard open.

If each browser requests /api/sync every 30 seconds:
\[
300 \times 120 \times 8 = 288,000
\]

That's 288,000 requests in an eight-hour period.

Your entire daily Workers quota is only 100,000.

Even worse, that's only one endpoint. Login, application submissions, student lookups and other API operations consume the same quota.

Here is what polling looks like with a five-minute interval:
Active users	Polling every 5 minutes for 8 hours
100	9,600 requests
200	19,200 requests
300	28,800 requests
500	48,000 requests
This is why reducing unnecessary polling is essential.
B. D1 is not a conventional horizontally scalable SQL database
Cloudflare documents that an individual D1 database processes queries one at a time.

It queues concurrent requests, and excessive queuing can result in overloaded errors.

Cloudflare specifically recommends reducing query overhead and using batch() to group statements. 

Cloudflare D1 docs+1

This means your objective should be:
- Fewer database queries.
- Fewer rows scanned.
- Smaller result sets.
- Fewer unnecessary writes.
- More useful work per database request.
C. Exceeding D1 Free quotas can stop database operations
This is important for your placement season.

If you exhaust the daily D1 read or write allowance, queries start failing until the quota resets.

It's not simply a situation where your application becomes slower. Some operations can become unavailable. 

Cloudflare D1 docs+1

Therefore, quota efficiency must be treated as a reliability requirement.
2. The architecture I recommend
I would retain your existing technology stack. There is no reason to migrate to another database or pay for another hosting provider.

Instead, change how the components interact.
Students / Coordinators / HR / TPO

Browser frontend

Cloudflare Pages
Static delivery — free and unlimited requests
HTML · CSS · JavaScript · frontend assets

Cloudflare Pages Functions / Workers

Authentication · authorization · validation · API routing

Short-lived caching · lightweight response construction

Cloudflare D1
Single source of truth
Students · Applications · Drives · Rounds · Batches · Evaluations

Caching strategy
Cloudflare CDN

Static frontend

Workers Cache API

Safe public GET responses

Browser memory / IndexedDB

Previously loaded data



One important design principle: D1 remains the source of truth, but it should not be queried every time a user wants to display something already available in their browser or cache.

Also, keep your existing authentication and role-based authorization. Caching must never expose private student information or one coordinator's data to another.
3. Fixes required, based on your report
This is the most important part.

I've ranked these according to their impact on your Cloudflare Free deployment, rather than simply copying the order of the original report.
P0 — Critical architectural fixes
These should be implemented first.
Fix 1. Replace the global sync_revision
Highest priority
Your report identified this as the biggest bottleneck.

The existing mechanism is effectively:
Student submits application
        |
        v
Application table changes
        |
        v
Global sync_revision increases
        |
        v
Every user's ETag becomes invalid
        |
        v
Every dashboard downloads everything again


This is particularly harmful on D1 because you are generating unnecessary database reads, writes, and Worker requests.

Recommended implementation: scoped revisions.

Create a revision table:
CREATE TABLE sync_revisions (
    scope_key TEXT PRIMARY KEY,
    revision INTEGER NOT NULL DEFAULT 1
);


Example records:
scope_key	revision
public	10
students	15
drive_101	54
drive_102	32
drive_103	18
When an application is submitted for Drive 101:
- Update Drive 101's revision.
- Do not invalidate Drive 102.
- Do not invalidate unrelated public data.
- Do not invalidate unrelated student records.
Make the revision update part of the same logical database transaction as the corresponding data change.

Avoid multiple trigger-driven revision increments for a single logical operation.

Expected improvement: Far fewer unnecessary cache misses and full-dataset responses.
Fix 2. Replace full synchronization with incremental synchronization
Highest priority
This should be the next major change.

Your current approach sends up to 1.85 MB for staff and 2.75 MB for TPO.

We should stop treating the dashboard as a database dump.

Instead, introduce separate APIs:
Endpoint	Purpose
/api/public/drives	Public placement drives
/api/staff/drives/:id	Staff drive information
/api/drives/:id/candidates	Candidates for a particular drive
/api/drives/:id/applications	Applications for a particular drive
/api/students	Paginated student records
/api/drives/:id/revision	Check whether a drive changed
/api/drives/:id/changes?since=54	Fetch changes after revision 54
The last endpoint is the key.

Suppose a coordinator has already downloaded 2,000 applicants.

Five more students apply.

Instead of downloading all 2,005 records, send only the five new records and any other relevant changes.

For incremental synchronization, use a reliable change cursor or event sequence, including deletion/tombstone handling. A revision check alone is not sufficient to identify every changed record.

Important: Do not make a separate revision-check request followed by a full-data request on every poll. Return 304 Not Modified when nothing changed, and fetch deltas only when needed.
Fix 3. Introduce intelligent frontend synchronization
This is how we reduce your Workers request consumption.

I recommend the following behaviour:
Situation	Sync behaviour
User opens dashboard	Initial fetch
Dashboard is unchanged	Check every 3–5 minutes
User switches tabs	No immediate full sync
Browser tab is hidden	Pause polling
User performs an operation	Update local state immediately
Operation succeeds	Revalidate affected data
User returns to active tab	Check revision
User manually refreshes	Fetch fresh data
Use randomized polling intervals so all users don't hit D1 at exactly the same time.

Also, use exponential backoff after errors.

For example:
First failure: retry after 5 seconds
Second failure: retry after 10 seconds
Third failure: retry after 20 seconds
Fourth failure: retry after 40 seconds


Reset the backoff after a successful response.

My recommendation: Make polling a fallback mechanism, not the primary mechanism for updating the dashboard.
Fix 4. Fix campus Wi-Fi rate limiting
Your existing 3-requests-per-minute-per-IP limit is unsuitable for a college environment.

I recommend:
- A reasonable IP-based burst limit.
- A separate per-roll-number abuse limit.
- Avoid counting all students on the same NAT IP as one person.
- Do not require a successful lookup before application submission if the submission endpoint can securely validate the student itself.
Be careful about implementing a database-backed rate limiter that writes to D1 for every request. That can consume your 100,000 daily row-write allowance.

Use Cloudflare's available edge security/rate-limiting controls where supported, and use application-level protections for per-student abuse.
P1 — Database optimization
Fix 5. Optimize the D1 queries
Your report already confirms that some important indexes exist. That's good.

But we need to optimize based on actual D1 query metrics, not simply add indexes everywhere.

I would audit these tables:
Table	Important indexed columns
students	roll_number
applications	drive_id, student_id
round_candidates	drive_id, round_id, student_id
drives	status, id
batches	drive_id, status
batch_students	batch_id, student_id
evaluations	batch_id, student_id
These are suggested index targets, not instructions to blindly create duplicate indexes. Verify the existing schema and query plans first.

Use:
EXPLAIN QUERY PLAN
SELECT *
FROM applications
WHERE drive_id = ?
AND student_id = ?;


Then inspect D1's meta.rows_read and meta.duration.

A query returning 10 rows after scanning 10,000 rows is a problem even if it appears fast in a small test.

Cloudflare specifically recommends indexing frequently filtered columns to reduce rows scanned and improve performance. 

Cloudflare D1 docs+1

Fix 6. Fix the N+1 bulk evaluation problem
Your report found up to 500 separate membership queries in a bulk evaluation operation.

Replace them with grouped queries.

However, there is an important Cloudflare-specific correction to the original report:

D1 currently has a maximum of 100 bound parameters per SQL query. Therefore, the report's suggestion of chunks of up to 500 IDs cannot be used directly as a single parameterized IN query. 

Cloudflare D1 docs

Use chunks of approximately 80–90 IDs, leaving room for other parameters.

For 500 students:
- 6–7 membership queries instead of 500.
- Execute them efficiently using db.batch() where appropriate.
- Reuse prepared statements where possible.
This dramatically reduces query overhead.
Fix 7. Fix batch capacity and assignment races
This is a data correctness issue.

Your current logic checks capacity and then inserts students.

That is unsafe when concurrent D1 requests overlap.

I recommend:
1. Add a unique constraint on (batch_id, student_id).
2. Enforce capacity inside an atomic SQL operation.
3. Ensure concurrent assignments cannot exceed capacity.
4. Return actual inserted-row counts using D1's meta.changes.
5. Validate student IDs before writing.
The application should never tell two coordinators that the same limited seat was successfully assigned.
Fix 8. Optimize batch submission
The report found that submitting a batch scans every application in the drive just to locate a relatively small group of students.

That needs to change.

Instead of:
SELECT id, student_id
FROM applications
WHERE drive_id = ?;


Fetch only the students being promoted, using a join with batch_students and the relevant drive/round conditions.

Also:
- Use parameterized SQL.
- Avoid building enormous IN statements.
- Chunk large operations.
- Keep related updates inside a database batch.
- Make the submission operation idempotent.
This saves D1 reads and reduces response time.
P2 — Response-time and payload optimization
Fix 9. Enable compression and reduce JSON payloads
Your report shows:
- Staff: 1.85 MB.
- TPO: 2.75 MB.
Compression is worthwhile, but I would not rely on compression alone.

Apply these changes:
1. Remove unnecessary fields from API responses.
2. Avoid returning entire student objects when only names and roll numbers are needed.
3. Use pagination for large datasets.
4. Compress larger JSON responses using Brotli or gzip where supported.
5. Avoid serializing the same data repeatedly.
6. Return summary statistics from SQL rather than sending thousands of records for frontend calculations.
For example, don't send 2,000 complete student records to display a count of eligible students.

Use:
SELECT COUNT(*) AS eligible_count
FROM students
WHERE eligible = 1;


Important: Compression reduces transfer size, not D1 row reads. Reducing the amount of data queried and serialized is more important.
Fix 10. Introduce proper caching
We should use the free caching mechanisms Cloudflare already provides.

There are three layers.
Layer 1 — Cloudflare CDN
Use extensively
For:
- JavaScript and CSS.
- Fonts and images.
- Static HTML.
- Other versioned frontend assets.
These requests don't consume your Workers Functions request quota when served as static assets. 

Cloudflare Pages docs

Layer 2 — Workers Cache API
Use selectively
Good candidates:
- Public placement drives.
- Public drive information.
- Other non-sensitive, infrequently changing GET responses.
Use short TTLs and invalidate or revalidate affected entries after changes.

Avoid caching personalized responses in a shared cache.

The Cache API has a limit of 50 calls per request on Free. 

Cloudflare Workers docs

Layer 3 — Frontend memory cache
Very important
Keep already-loaded records in frontend state.

Examples:
- Student information.
- Current drive details.
- Application status.
- Candidate lists.
When a student submits an application successfully, update the relevant frontend state immediately rather than downloading the complete dataset again.

Should we use Cloudflare KV?
My recommendation is not to introduce KV for your main synchronization mechanism.

Its Free limits include:
- 100,000 reads/day.
- 1,000 writes/day.
- 1 GB storage.
A frequently updated global revision or rate-limit counter could consume its write allowance quickly. 

Cloudflare Workers KV docs+1

Use the Workers Cache API for suitable short-lived edge caching instead. Keep D1 responsible for durable application data.
Fix 11. Optimize staff login
Your local benchmark achieved approximately 78 logins/second, but Cloudflare Workers Free has only 10 ms CPU time per HTTP request.

This is a different runtime from your local Node.js server.

I would:
- Keep strong password hashing.
- Use the Web Crypto API rather than expensive pure-JavaScript cryptography where appropriate.
- Avoid loading unnecessary user and role data during login.
- Keep login responses small.
- Use a sensible per-account login cooldown.
- Test PBKDF2 verification against the actual Worker CPU limit.
Don't reduce password security to improve a synthetic benchmark.
Fix 12. Remove hard record limits and implement pagination
The report found the 2,000 and 3,000 student limits.

Implement cursor-based pagination rather than loading the entire database.

For example:
GET /api/students?limit=100
GET /api/students?limit=100&cursor=student_100


Use indexed keyset pagination rather than increasingly expensive OFFSET queries for large datasets.

This also reduces the number of D1 rows read per operation.
4. An important additional improvement: D1 read replication
I want to highlight a Cloudflare feature that wasn't part of your original report.
Potential free-tier optimization
Cloudflare supports D1 read replication.

It can distribute read queries across replicas closer to users, reducing read latency and increasing read throughput.

The important details:
- Writes still go to the primary database.
- Replicas can temporarily lag behind the primary.
- You should use the D1 Sessions API to maintain sequential consistency.
- Read replication does not eliminate D1 row-read usage.
- Cloudflare documents it as having no additional replication charge. 
  
  Cloudflare D1 docs
For Iron Recruitment, I would consider this after fixing /api/sync and the inefficient SQL queries.

Why not immediately?

Because your current biggest problem is unnecessary data fetching. Distributing unnecessary queries across replicas doesn't solve that underlying problem.

Also, application submission, evaluation and batch assignment must read consistent data. Those operations should use a session that guarantees the necessary freshness.
5. The final priority matrix
Here is the complete implementation scope I recommend.
ID	Required change	Priority	Main benefit
F01	Scoped sync revisions	P0	Prevent unnecessary invalidation
F02	Incremental synchronization	P0	Reduce D1 reads and payloads
F03	Adaptive frontend polling	P0	Save Workers requests
F04	Fix campus NAT rate limiting	P0	Prevent legitimate users being blocked
F05	Atomic batch capacity enforcement	P0	Prevent data corruption
F06	Optimize SQL indexes and query plans	P1	Reduce rows read
F07	Fix N+1 evaluation queries	P1	Reduce database operations
F08	Optimize batch submission	P1	Reduce query workload
F09	Compression and lean JSON	P1	Reduce latency and bandwidth
F10	CDN, Cache API and browser caching	P1	Reduce repeated requests
F11	Optimize authentication	P1	Avoid CPU limit errors
F12	Server-side pagination	P1	Avoid oversized datasets
F13	Correct D1 assignment result counts	P1	Accurate user feedback
F14	Chunk large SQL parameter lists	P1	Stay within D1 limits
F15	Test D1 read replication	P2	Potentially improve read latency
F16	Configure monitoring and quota alerts	P0	Prevent free-tier exhaustion
I would implement F01–F05 first, then the remaining P1 changes.
6. How much traffic should we target?
I don't want to promise you 5,000 or 10,000 simultaneous users just because the local report handled that many application submissions.

Instead, let's create an engineering budget for the free tier.

These are suggested operating targets, not Cloudflare guarantees.
Recommended daily operating budget

Conservative targets that leave room for unexpected traffic and other API operations.
Workers requests
60,000

60% of the 100,000 daily allowance.
D1 rows read
2.5M

50% of the 5-million daily allowance.
D1 rows written
50,000

50% of the 100,000 daily allowance.

Why leave 40–50% unused?

Because real placement activity is unpredictable. A placement announcement can cause a sudden burst of traffic.

We need room for:
- Application submissions.
- Coordinator operations.
- HR evaluations.
- Login requests.
- Retries.
- Administrative activities.
One crucial implementation detail: Capture meta.rows_read and meta.rows_written from your D1 operations. This allows you to calculate how many D1 rows each application submission, evaluation and dashboard request actually consumes. Cloudflare exposes these metrics specifically for monitoring usage. 

Cloudflare D1 docs

For example, if one application submission writes five database rows including indexes and associated records, 10,000 submissions could consume approximately 50,000 row writes. The actual number must be measured.
7. How we should test the optimized application
Once these changes are implemented, we should run another k6 benchmark.

But this time, don't repeat the original test blindly.

We need to test the actual Cloudflare deployment.

I recommend these scenarios:
Scenario A — Normal activity
Expected daily workload
- 100–200 active students.
- 5–10 coordinators.
- 2–5 HR users.
- Normal browsing and application submissions.
- Background synchronization.
Success criteria: p95 API latency below 500 ms for lightweight reads, excluding network latency and heavier database operations.

Scenario B — Placement announcement
High traffic
- 500 students arrive within a short period.
- 200 students submit applications.
- Others check eligibility and application status.
- Coordinators monitor candidate lists.
Success criteria: No duplicate applications, no lost submissions, no quota exhaustion, and p95 below 1 second for ordinary API reads.

Scenario C — Extreme burst
Capacity testing
- Gradually increase simultaneous users.
- Test 500, 1,000, 1,500 and 2,000.
- Mix reads and writes.
- Monitor D1 overload errors and Workers CPU errors.
Success criteria: Identify the point where performance becomes unacceptable, rather than simply maximizing successful HTTP responses.

For every scenario, collect:
Metric	What we want to know
p50/p95/p99	User-perceived latency
Error rate	Failed requests
Workers requests	Daily quota consumption
Worker CPU time	Whether 10 ms is exceeded
D1 rows read	Database read consumption
D1 rows written	Database write consumption
D1 query duration	Database bottlenecks
Payload size	Network and serialization overhead
Data integrity	Missing or duplicate records
Use a staging D1 database. Don't run aggressive load tests against your live placement database.

You can use the free k6 load-testing tool and Cloudflare Workers metrics.
8. What I would NOT do
There are some tempting solutions that I would avoid for your application.
Proposed approach	My decision	Reason
Move to another paid database	No	Violates your zero-cost requirement
Add KV for every revision update	No	Only 1,000 writes/day
Poll every 5–10 seconds	No	Burns Workers request quota
Download all records on every dashboard refresh	No	Wastes D1 reads
Create multiple D1 databases for the same college data	Avoid	Complicates consistency and transactions
Enable read replicas immediately	Later	Optimize query volume first
Use WebSockets for every user	Avoid initially	Adds complexity and resource-management concerns
Use frontend state and incremental synchronization	Yes	Reduces unnecessary requests
Use SQL aggregation and pagination	Yes	Reduces database work
9. The official Cloudflare documentation to keep
These are the references I would use throughout implementation.

D1 documentation

- D1 platform limits
- D1 pricing and quotas
- D1 FAQ and usage metrics
- D1 read replication
  
  Workers documentation
- Workers platform limits
- Workers KV limits
  
  Pages documentation
- Pages platform limits
- Pages Functions pricing

10. My final recommendation: the implementation roadmap
I would approach this as four development phases.
1. Phase 1 — Stop wasting resources
   - Scoped revisions.
   - Incremental synchronization.
   - Adaptive polling.
   - Campus NAT rate-limit correction.
   - Correct D1 concurrency handling.
   Do this first
2. Phase 2 — Optimize the database
   - SQL query audit.
   - Index optimization.
   - Bulk query optimization.
   - Batch submission optimization.
   - Pagination.
   - D1 write amplification reduction.
3. Phase 3 — Optimize delivery
   - Static asset caching.
   - Workers Cache API for public data.
   - Frontend state caching.
   - Compressed and smaller API responses.
   - Authentication optimization.
4. Phase 4 — Validate maximum capacity
   - Deploy to staging.
   - Run k6 mixed-workload tests.
   - Measure D1 and Workers quotas.
   - Fix remaining bottlenecks.
   - Repeat until the system reaches its practical free-tier capacity.
One thing I need before we start implementing
I have your report, but I don't currently have the actual source code of Iron Recruitment available in this conversation.

I don't want to give you generic code changes that accidentally break your existing architecture.

Share access to your GitHub repository or upload its source code.

I want to inspect these particular files first:
- functions/api/[[route]].ts
- src/server/routes.ts
- src/server/db.ts
- schema.sql
- Frontend synchronization logic (syncWithBackend() and related code).
- wrangler.toml or wrangler.jsonc.
- Your frontend API client and authentication implementation.
My approach will be to preserve your existing application, identify exactly where each reported bottleneck exists, and prepare a file-by-file implementation plan.

The end goal is simple: Iron Recruitment should remain entirely on Cloudflare's free tier, use as little of its daily quotas as possible, and deliver the best practical performance that this infrastructure can support.

We should optimize the architecture before trying to break concurrency records.

---

# Repository audit — confirmed findings from the supplied repository review

I accessed your repository successfully:

[**byrohithreddy/I-R-O-N**](https://github.com/byrohithreddy/I-R-O-N?utm_source=chatgpt.com)

Public repository · main branch

Accessible

I've started inspecting the actual Cloudflare implementation, database schema, migrations, frontend synchronization and the local Express implementation.

**I have not modified any files or pushed any changes.**

One important correction to my earlier roadmap: your code already implements several optimizations, including ETags, database indexes, bulk D1 operations and duplicate application protection. We should improve what exists instead of rebuilding everything.

# **1. What I found in your actual code**

These are confirmed findings from the repository, not hypothetical recommendations.

**Global synchronization revision**

Critical

File: `migrations/0003_sync_revision.sql`

You have one global revision counter, and triggers on multiple tables increment it after every individual insert, update and delete.

This creates two problems:

- An application submission invalidates unrelated dashboards.
- Every changed row generates an additional revision-table write.

The second problem is particularly important on D1 Free because it creates unnecessary database write consumption.

[Inspect migration](https://github.com/byrohithreddy/I-R-O-N/blob/main/migrations/0003_sync_revision.sql?utm_source=chatgpt.com)

**25-second automatic polling**

Critical

File: `src/App.tsx`

```typescript
setInterval(() => {
  ironStorage.syncWithBackend().catch(() => {});
}, 25000);
```

Your frontend polls every 25 seconds.

The interval continues even when the browser tab is hidden. Focus and visibility events also trigger additional sync attempts.

This is unnecessarily expensive for a free-tier application.

[Inspect App.tsx](https://github.com/byrohithreddy/I-R-O-N/blob/main/src/App.tsx?utm_source=chatgpt.com)

**Full database synchronization**

Critical

File: `functions/api/[[route]].ts`

Your `/api/sync` performs ten separate query operations using `Promise.all()`.

For TPO, these include:

- All applications.
- All candidates.
- All batches.
- All evaluations.
- All round results.
- All placements.
- Up to 3,000 students.

Most queries have no pagination or incremental filtering.

`Promise.all()` does not make D1 execute these queries in parallel internally. D1 still serializes queries for an individual database.

[Inspect Cloudflare API router](https://github.com/byrohithreddy/I-R-O-N/blob/main/functions/api/%5B%5Broute%5D%5D.ts?utm_source=chatgpt.com)

**Student lookup rate limiter**

Critical

File: `functions/api/[[route]].ts`

Your current limit is three requests per minute per IP.

It uses a global in-memory `Map`.

This has three problems:

- Students sharing college Wi-Fi can block one another.
- Different Worker isolates have separate in-memory counters.
- The map can accumulate IP entries over time without global cleanup.

It is neither reliable distributed rate limiting nor suitable campus-wide protection.

**Batch capacity checking**

High

File: `functions/api/[[route]].ts`

Your code checks batch capacity using a `COUNT(*)` query and then inserts assignments.

There is a gap between checking capacity and inserting students.

Two simultaneous coordinator requests can both observe available capacity and exceed the limit.

You already have a useful unique constraint on `(round_id, student_id)`, but that does not enforce batch capacity.

[Inspect database schema](https://github.com/byrohithreddy/I-R-O-N/blob/main/schema.sql?utm_source=chatgpt.com)

# **2. One additional problem I found that wasn't adequately covered in the original roadmap**

## **B. Your frontend processes the entire synchronization response**

File: `src/services/storage.ts`

Your synchronization logic does this:

```typescript
const currentFingerprint = JSON.stringify(
  normalize({
    students: data.students || [],
    drives: data.drives || [],
    rounds: data.rounds || [],
    applications: data.applications || [],
    candidates: data.candidates || [],
    batches: data.batches || [],
    batchStudents: data.batchStudents || [],
    evaluations: data.evaluations || [],
    roundResults: data.roundResults || [],
    placements: data.placements || [],
  })
);
```

It recursively normalizes and serializes the entire dataset to detect changes.

This means every full synchronization can cause:

- Large browser CPU usage.
- Large temporary string allocations.
- Unnecessary memory consumption.
- Additional localStorage serialization and writes.

You already have ETags. You don't need to fingerprint every record to establish whether the server's data changed.

**Recommendation:** Use server-generated revisions and incremental updates as the source of truth. Keep local optimistic updates separate from server synchronization.

This is particularly important for TPO, where the dataset can grow over multiple placement seasons.

# **3. The most important optimization: redesign&#x20;**`/api/sync`

I would make this the centre of the performance improvement project.

Your existing architecture is:

**Browser**

Every 25 seconds

**Worker&#x20;**`/api/sync`

Authenticate + check global revision

**D1**

# **10**

Separate data queries on a cold sync

**Browser**

Normalize → JSON stringify → localStorage

I recommend changing it to:

**Browser**

Adaptive synchronization

**Worker**

Authenticate + check relevant scope revision

**D1**

# **1**

Small revision query for unchanged data

**No changes**

304 response

**Changes**

Fetch only changed records

**Browser**

Apply delta to existing state

I would preserve the existing full synchronization endpoint as an initial-load and recovery mechanism.

The new synchronization mechanism should handle routine updates.

## **Proposed revision structure**

I would not use one revision per drive table without considering user permissions. Instead, use scoped revision keys:

| Scope                     | Who receives updates?            |
| ------------------------- | -------------------------------- |
| `public`                  | Public visitors                  |
| `students`                | TPO                              |
| `drive:{id}:core`         | Relevant coordinator, HR and TPO |
| `drive:{id}:applications` | Relevant staff and TPO           |
| `drive:{id}:round:{id}`   | Staff managing that round        |
| `drive:{id}:batch:{id}`   | Relevant HR and coordinator      |

The revision updates should happen in the same logical D1 operation as the data modification.

There is another important detail: your current triggers increment the global revision once per changed row. We should avoid replacing those with another set of triggers that merely create several smaller hot counters.

For the new design, use targeted revision updates as part of your write operations, preferably once per logical operation, and maintain a reliable change log or sequence for incremental synchronization.

This makes the system much more efficient.

# **4. What I would change in each existing file**

This is the initial file-level implementation plan based on the code inspected.

| File                                             | Required change                                                            |
| ------------------------------------------------ | -------------------------------------------------------------------------- |
| `functions/api/[[route]].ts`                     | Refactor sync, revision handling, rate limiting and atomic writes          |
| `migrations/0003_sync_revision.sql`              | Replace global trigger-based revision strategy through a safe migration    |
| `schema.sql`                                     | Add synchronization metadata and required constraints/indexes              |
| `src/App.tsx`                                    | Replace fixed 25-second polling with adaptive synchronization              |
| `src/services/storage.ts`                        | Apply deltas instead of fingerprinting entire datasets                     |
| `src/services/api.ts`                            | Add delta synchronization, request deduplication and safer retry behaviour |
| `src/server/routes.ts`                           | Keep the Express development implementation consistent with production     |
| `src/components/tpo/TpoStudentMaster.tsx`        | Add pagination and reduce unnecessary student loading                      |
| `src/components/coordinator/CoordinatorView.tsx` | Fetch relevant drive/batch data only                                       |
| `src/components/hr/HrEvaluationView.tsx`         | Optimize candidate loading and evaluation synchronization                  |

One more thing: `functions/api/[[route]].ts` is your actual production API implementation. `src/server/routes.ts` is your local Express parity implementation. We must not optimize only the Express version and assume Cloudflare benefits automatically.

# **5. Implementation order I recommend**

I would split the work into five milestones. Each milestone should be independently testable.

1. **Milestone 1 — Synchronization overhaul**

   First priority
   - Remove global revision invalidation.
   - Implement scoped revisions.
   - Introduce incremental synchronization.
   - Replace 25-second polling.
   - Pause background polling for hidden tabs.
   - Eliminate full-state fingerprinting.
   - Preserve full sync for initial load and recovery.

   Expected benefit: largest reduction in unnecessary Worker requests, D1 reads and response payloads.
2. **Milestone 2 — D1 optimization**
   - Audit every high-traffic SQL query.
   - Fix N+1 queries.
   - Optimize bulk evaluations.
   - Optimize batch submission.
   - Fix atomic batch assignment.
   - Introduce pagination.
   - Reduce revision-trigger write amplification.

   Expected benefit: lower database queueing, fewer rows scanned and fewer writes.
3. **Milestone 3 — Security and reliability**
   - Replace IP-only lookup limiting.
   - Fix retry behaviour for non-idempotent operations.
   - Add proper request validation.
   - Verify role and drive authorization.
   - Handle D1 overload and quota exhaustion gracefully.

   Expected benefit: fewer failures and safer concurrent operations.
4. **Milestone 4 — Delivery optimization**
   - Optimize API response shapes.
   - Add suitable caching.
   - Reduce browser storage overhead.
   - Add compression where supported.
   - Optimize initial dashboard loading.
   - Evaluate D1 read replication.

   Expected benefit: lower latency and better user experience.
5. **Milestone 5 — Performance validation**
   - Test against Cloudflare staging.
   - Run k6 mixed workloads.
   - Measure actual D1 rows read/written.
   - Monitor Workers CPU and request usage.
   - Test concurrent application submissions and batch assignments.
   - Establish maximum safe daily capacity.

   Expected benefit: verified production capacity rather than estimates from local benchmarks.

# **6. Performance targets**

These are engineering goals, not guaranteed outcomes.

| Metric                           | Target                      |
| -------------------------------- | --------------------------- |
| Public API reads, p95            | Under 300–500 ms            |
| Dashboard unchanged check, p95   | Under 200 ms                |
| Incremental sync, p95            | Under 500 ms                |
| Application submission, p95      | Under 1 second              |
| Duplicate application acceptance | Zero                        |
| Batch capacity violations        | Zero                        |
| Unnecessary full syncs           | Zero during unchanged state |
| Daily Workers usage              | Below 60% of quota          |
| Daily D1 read/write usage        | Below 50–60% of quota       |

Actual network latency from India, D1 queueing, and the size of individual operations will affect these measurements.

## **7. One important architectural decision**

I would retain:

- React + TypeScript.
- Cloudflare Pages.
- Cloudflare Pages Functions / Workers.
- Cloudflare D1.
- Your existing database schema wherever possible.
- Your existing application roles and workflows.

I would not migrate your application to another platform or introduce paid infrastructure.

The goal is to make your existing architecture more efficient, not make it more complicated.

**My immediate recommendation is to start with Milestone 1.** It addresses the biggest bottleneck identified in your report and confirmed in your repository.

I have only completed the initial source audit here; I haven't yet verified every individual write endpoint or every component's data dependencies. Those need to be checked before producing a safe implementation patch.

If we proceed, I'll work on a separate Git branch, preserve the existing application behaviour, and test each milestone before proposing a merge. Nothing needs to be deployed to your live application until you approve it.

---

# Final instruction to the implementation agent

Implement the engineering optimizations and complete UI redesign as one controlled project with independently testable milestones. Do not start by changing code blindly. First inspect the repository, establish the baseline, install/load Impeccable if supported, map all existing features and workflows, and prepare a file-level plan.

Preserve every existing capability, including the coordinator and HR credential-sharing workflow; this brief intentionally excludes the separate report/finding about direct sharing of coordinator and HR passwords. Do not reinterpret that omission as permission to remove, redesign away, or silently change that existing feature.

Prioritize data correctness, synchronization efficiency, D1 safety, and role/drive authorization. Redesign the whole UI using the exact supplied palette. Make changes on a separate branch, keep migrations safe, and test after each milestone.

A correct production build and verified working application are mandatory deliverables. If the environment lacks access to a required service, test account, staging database, or browser, clearly state what could not be verified instead of claiming success. Do not deploy to production or merge to `main` without explicit approval.
