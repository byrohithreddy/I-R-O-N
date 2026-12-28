-- I.R.O.N. (Institutional Recruitment & Operations Network)
-- Consolidated Authoritative Fresh Schema for Cloudflare D1 & Local SQLite
-- Optimized for minimal index write-amplification and scoped sync revisions.

-- 1. Users Table (TPO Admins, Coordinators, HR Evaluators)
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('TPO', 'COORDINATOR', 'HR')),
    drive_id TEXT,
    company_name TEXT,
    full_name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_drive_role ON users(drive_id, role);

-- 2. Permanent Student Master Database
-- Matches TPO import format: S.NO (ignored), ROLLNO, STUDENT NAME, BRANCH, EMAILID, PHONENO, GENDER, BACKLOGS, B.TECH CGPA
CREATE TABLE IF NOT EXISTS students (
    id TEXT PRIMARY KEY,
    roll_number TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    branch TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    gender TEXT NOT NULL CHECK(gender IN ('MALE', 'FEMALE', 'OTHER')),
    active_backlogs INTEGER NOT NULL DEFAULT 0,
    cgpa REAL NOT NULL DEFAULT 0,
    college TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL DEFAULT '',
    academic_year TEXT NOT NULL DEFAULT '2023-2027',
    history_of_backlogs INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_students_roll_upper ON students(UPPER(roll_number));
CREATE INDEX IF NOT EXISTS idx_students_branch ON students(branch);

-- 3. Recruitment Drives (6-Month Retention Cycle)
CREATE TABLE IF NOT EXISTS drives (
    id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    job_role TEXT NOT NULL,
    package TEXT NOT NULL,
    job_description TEXT,
    eligibility_criteria TEXT,
    minimum_cgpa REAL NOT NULL DEFAULT 7.0,
    backlog_rule TEXT NOT NULL DEFAULT '0',
    eligible_branches TEXT NOT NULL, -- JSON array e.g. ["CSE","CSIT","ECE"]
    eligible_gender TEXT NOT NULL DEFAULT 'ALL' CHECK(eligible_gender IN ('ALL', 'MALE', 'FEMALE')),
    drive_date TEXT NOT NULL,        -- YYYY-MM-DD (IST)
    drive_time TEXT NOT NULL DEFAULT '09:00',
    location TEXT NOT NULL DEFAULT 'Campus Auditorium',
    application_deadline TEXT NOT NULL, -- UTC ISO corresponding to 00:00 IST on drive_date
    status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK(status IN ('DRAFT', 'UPCOMING', 'ONGOING', 'COMPLETED', 'CANCELLED')),
    retention_expires_at TEXT NOT NULL, -- YYYY-MM-DD (drive_date + 6 calendar months)
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_drives_status_date ON drives(status, drive_date DESC);

-- 4. Drive Recruiter Credentials
CREATE TABLE IF NOT EXISTS drive_credentials (
    id TEXT PRIMARY KEY,
    drive_id TEXT UNIQUE NOT NULL,
    coordinator_username TEXT NOT NULL,
    coordinator_password_hash TEXT NOT NULL,
    coordinator_salt TEXT NOT NULL,
    hr_username TEXT NOT NULL,
    hr_password_hash TEXT NOT NULL,
    hr_salt TEXT NOT NULL,
    plain_coordinator_password TEXT, -- Retained for authorized TPO credential-sharing workflow
    plain_hr_password TEXT,          -- Retained for authorized TPO credential-sharing workflow
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE
);

-- 5. Drive Recruitment Rounds
CREATE TABLE IF NOT EXISTS rounds (
    id TEXT PRIMARY KEY,
    drive_id TEXT NOT NULL,
    round_number INTEGER NOT NULL,
    round_name TEXT NOT NULL,
    round_type TEXT NOT NULL CHECK(round_type IN ('Aptitude', 'Coding', 'Technical', 'Group Discussion', 'HR', 'Other')),
    description TEXT,
    status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK(status IN ('UPCOMING', 'ONGOING', 'COMPLETED', 'CANCELLED')),
    is_final_round INTEGER NOT NULL DEFAULT 0, -- 1 = TRUE, 0 = FALSE
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(drive_id, round_number),
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE
);

-- 6. Applications (Rule 12: UNIQUE(drive_id, student_id))
CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY,
    drive_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    application_email TEXT NOT NULL,
    application_phone TEXT NOT NULL,
    eligibility_status TEXT NOT NULL CHECK(eligibility_status IN ('ELIGIBLE', 'NOT_ELIGIBLE')),
    eligibility_override INTEGER NOT NULL DEFAULT 0,
    override_reason TEXT,
    override_by TEXT,
    override_at TEXT,
    applied_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'APPLIED' CHECK(status IN ('APPLIED', 'IN_PROGRESS', 'ACTIVE', 'REJECTED', 'FINAL_SELECTED', 'PLACED')),
    UNIQUE(drive_id, student_id),
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_apps_student ON applications(student_id);

-- 7. Round Candidates Pool
CREATE TABLE IF NOT EXISTS round_candidates (
    id TEXT PRIMARY KEY,
    drive_id TEXT NOT NULL,
    round_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    application_id TEXT,
    entry_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(entry_status IN ('ACTIVE', 'HOLD', 'PENDING_EVALUATION', 'DISCONTINUED', 'REJECTED')),
    source_round_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(round_id, student_id),
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE,
    FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rc_drive ON round_candidates(drive_id);

-- 8. Batches
CREATE TABLE IF NOT EXISTS batches (
    id TEXT PRIMARY KEY,
    round_id TEXT NOT NULL,
    drive_id TEXT NOT NULL,
    batch_name TEXT NOT NULL,
    capacity_type TEXT NOT NULL CHECK(capacity_type IN ('LIMITED', 'UNLIMITED')),
    capacity INTEGER,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'DRAFT', 'ACTIVE', 'SUBMITTED')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    submitted_at TEXT,
    submitted_by TEXT,
    FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_batches_round ON batches(round_id);
CREATE INDEX IF NOT EXISTS idx_batches_drive_status ON batches(drive_id, status);

-- 9. Batch Students (Rule 15: UNIQUE(round_id, student_id))
CREATE TABLE IF NOT EXISTS batch_students (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL,
    round_id TEXT NOT NULL,
    drive_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(round_id, student_id),
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE,
    FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_bs_batch ON batch_students(batch_id);
CREATE INDEX IF NOT EXISTS idx_bs_drive ON batch_students(drive_id);

-- 10. HR In-Flight Evaluations
CREATE TABLE IF NOT EXISTS evaluations (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL,
    round_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('SELECT', 'HOLD', 'REJECT')),
    notes TEXT,
    evaluated_at TEXT NOT NULL DEFAULT (datetime('now')),
    evaluated_by TEXT NOT NULL,
    UNIQUE(batch_id, student_id),
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE,
    FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_evals_round ON evaluations(round_id);

-- 11. Final Round Results (Rules 17, 18, 22)
CREATE TABLE IF NOT EXISTS round_results (
    id TEXT PRIMARY KEY,
    round_id TEXT NOT NULL,
    drive_id TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    result TEXT NOT NULL CHECK(result IN ('SELECTED', 'HOLD', 'REJECTED')),
    notes TEXT,
    finalized_at TEXT NOT NULL DEFAULT (datetime('now')),
    finalized_by TEXT NOT NULL,
    UNIQUE(round_id, student_id),
    FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE,
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rr_drive ON round_results(drive_id);

-- 12. Permanent College Placement Records (Rules 23, 26)
CREATE TABLE IF NOT EXISTS placements (
    id TEXT PRIMARY KEY,
    drive_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    roll_number TEXT NOT NULL,
    student_name TEXT NOT NULL,
    branch TEXT NOT NULL,
    company_name TEXT NOT NULL,
    job_role TEXT NOT NULL,
    package TEXT NOT NULL,
    placed_at TEXT NOT NULL DEFAULT (datetime('now')),
    source_round_id TEXT,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_placements_student ON placements(student_id);
CREATE INDEX IF NOT EXISTS idx_placements_drive ON placements(drive_id);

-- 13. Data Retention & Archival Log
CREATE TABLE IF NOT EXISTS drive_archives (
    id TEXT PRIMARY KEY,
    drive_id TEXT NOT NULL,
    company_name TEXT NOT NULL,
    drive_date TEXT NOT NULL,
    archive_filename TEXT NOT NULL,
    archived_at TEXT NOT NULL DEFAULT (datetime('now')),
    archived_by TEXT NOT NULL,
    metadata_json TEXT
);

-- 14. Password Change & Security Audit Logs
CREATE TABLE IF NOT EXISTS password_change_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    status TEXT NOT NULL DEFAULT 'SUCCESS',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pwd_logs_user_created ON password_change_logs(user_id, created_at DESC);

-- 15. Scoped Sync Revisions (Replaces global row-trigger counter)
-- Updated once per logical write operation via application code inside db.batch().
-- Scopes: 'public', 'students', 'tpo', 'drive:<drive_id>'
CREATE TABLE IF NOT EXISTS sync_revisions (
    scope_key TEXT PRIMARY KEY,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO sync_revisions (scope_key, revision) VALUES ('public', 1);
INSERT OR IGNORE INTO sync_revisions (scope_key, revision) VALUES ('students', 1);
INSERT OR IGNORE INTO sync_revisions (scope_key, revision) VALUES ('tpo', 1);

-- 16. Student Notification Subscriptions (PWA Web Push — 1 active device per student)
CREATE TABLE IF NOT EXISTS student_notification_subscriptions (
    student_roll_number TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_active INTEGER NOT NULL DEFAULT 1
);

-- 17. Temporary Transactional Notification Outbox (Deleted after processing — NOT a history log)
CREATE TABLE IF NOT EXISTS notification_outbox (
    id TEXT PRIMARY KEY,
    event_key TEXT NOT NULL UNIQUE,
    student_roll_number TEXT,
    notification_type TEXT NOT NULL CHECK(notification_type IN ('DRIVE_NEW', 'DRIVE_UPCOMING', 'ROUND_ADVANCED', 'SYSTEM_MAINTENANCE')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED')),
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_status ON notification_outbox(status, created_at);

