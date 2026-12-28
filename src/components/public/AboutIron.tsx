import React from 'react';
import { Database, Users, Github, ExternalLink, Code2, Bell, Smartphone, ShieldCheck } from 'lucide-react';
import iconSrc from '../../icon.svg';

export const AboutIron: React.FC = () => {
  return (
    <div className="max-w-4xl space-y-8 pb-12">
      <div className="border-b border-[var(--color-border)] pb-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D4CCB0] bg-[var(--color-ivory)]">
                <img src={iconSrc} alt="IRON Logo" className="w-5 h-5" />
              </span>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--color-forest)]">
                About IRON
              </h1>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)] mt-1.5">
              Integrated Recruitment Operations Navigator — Institutional Campus Placement Infrastructure
            </p>
          </div>
          <a
            href="https://github.com/byrohithreddy/I-R-O-N"
            target="_blank"
            rel="noopener noreferrer"
            className="iron-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs w-fit"
          >
            <Github className="w-4 h-4" />
            <span>System Repository</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#F0EBCE]" />
          </a>
        </div>
      </div>

      {/* Architecture Highlight Banner */}
      <div className="p-5 bg-[var(--color-forest)] text-white rounded-xl space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Code2 className="w-4 h-4 text-[#D8BE8A]" />
            <span>System Architecture &amp; Engineering Overview</span>
          </div>
          <span className="text-[11px] font-mono text-[#F0EBCE]">
            v2.0 · Proprietary Campus Platform
          </span>
        </div>
        <p className="text-xs text-[#E3E8E1] leading-relaxed">
          IRON runs on dual-runtime parity—Cloudflare Pages Functions with D1 SQLite for zero-cost edge
          deployments and a Node/Express SQLite backend for local campus operations. Scoped revision
          vectors, conditional HTTP caching, atomic batch capacity guards, and adaptive polling keep
          campus drives fast and reliable.
        </p>
        <div className="pt-1">
          <a
            href="https://github.com/byrohithreddy/I-R-O-N"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#F0EBCE] hover:text-white transition-colors"
          >
            <span>https://github.com/byrohithreddy/I-R-O-N</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Core Principles */}
      <section className="space-y-3 text-xs leading-relaxed text-[var(--color-text-secondary)]">
        <h2 className="text-sm font-bold text-[var(--color-forest)]">Core System Architecture</h2>
        <p>
          IRON replaces fragmented paper drives and spreadsheets with a centralized digital workflow.
          Institutional governance rules are enforced at both the database and API layer rather than
          relying on manual coordinator checks.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div className="p-4 bg-white border border-[var(--color-border)] rounded-xl space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-forest)]">
              <Database className="w-4 h-4 text-[var(--color-moss)]" />
              <span>Strict Data Separation</span>
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              The <strong className="text-[var(--color-text-primary)]">Student Master Database</strong> is
              permanent college property. Drive-specific operational data follows a strict{' '}
              <strong className="text-[var(--color-text-primary)]">6-month retention cycle</strong>—expired
              drives are exported as complete ZIP archives before purging, leaving Master DB records intact.
            </p>
          </div>

          <div className="p-4 bg-white border border-[var(--color-border)] rounded-xl space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-forest)]">
              <Users className="w-4 h-4 text-[var(--color-moss)]" />
              <span>Zero-Login Student Access</span>
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              Students never create accounts. Applications require only an institutional roll number;
              authoritative CGPA, branch, and backlog records are verified in real time against the
              Master DB to prevent self-reported discrepancies.
            </p>
          </div>
        </div>
      </section>

      {/* Standalone PWA & Push Notification Architecture */}
      <section className="space-y-3 text-xs leading-relaxed text-[var(--color-text-secondary)]">
        <h2 className="text-sm font-bold text-[var(--color-forest)]">
          Standalone PWA &amp; Push Notification Architecture
        </h2>
        <p>
          IRON is engineered as an installable <strong className="text-[var(--color-text-primary)]">standalone Progressive Web App (PWA)</strong>{' '}
          with dedicated mobile card layouts, safe-area support, and offline status awareness across student,
          coordinator, HR, and TPO admin views—while remaining fully usable in any regular browser.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          <div className="p-4 bg-white border border-[var(--color-border)] rounded-xl space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-forest)]">
              <Smartphone className="w-4 h-4 text-[var(--color-moss)]" />
              <span>One Device per Student</span>
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              Push registration is available inside the installed standalone app. Linking a new device
              atomically replaces the previous device without creating a student login account.
            </p>
          </div>

          <div className="p-4 bg-white border border-[var(--color-border)] rounded-xl space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-forest)]">
              <Bell className="w-4 h-4 text-[var(--color-moss)]" />
              <span>Privacy-Safe Delivery</span>
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              Only fixed generic messages (<code className="font-mono text-[11px]">DRIVE_NEW</code>,{' '}
              <code className="font-mono text-[11px]">DRIVE_UPCOMING</code>,{' '}
              <code className="font-mono text-[11px]">ROUND_ADVANCED</code>,{' '}
              <code className="font-mono text-[11px]">SYSTEM_MAINTENANCE</code>) are dispatched—never
              names, roll numbers, scores, or HR notes.
            </p>
          </div>

          <div className="p-4 bg-white border border-[var(--color-border)] rounded-xl space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-forest)]">
              <ShieldCheck className="w-4 h-4 text-[var(--color-moss)]" />
              <span>Isolated Queue &amp; Worker</span>
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              Events write to a temporary transactional outbox inside D1 and dispatch asynchronously via
              Cloudflare Queues and the private <code className="font-mono text-[11px]">IRON_NOTIFY</code>{' '}
              Worker using native Web Crypto VAPID encryption. Completed outbox rows are deleted automatically.
            </p>
          </div>
        </div>
      </section>

      {/* Business Rules */}
      <section className="space-y-4 text-xs">
        <h2 className="text-sm font-bold text-[var(--color-forest)]">
          Key Business Rules Implemented in IRON
        </h2>

        <div className="bg-white border border-[var(--color-border)] rounded-xl divide-y divide-[var(--color-border)]">
          <div className="p-4 space-y-1">
            <div className="font-semibold text-[var(--color-forest)]">
              Rule 10 &amp; 11 · Application Deadline Cutoff
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              For a drive occurring on date{' '}
              <code className="font-mono bg-[var(--color-page)] px-1.5 py-0.5 rounded text-[var(--color-text-primary)]">
                D
              </code>
              , applications close strictly at{' '}
              <code className="font-mono bg-[var(--color-page)] px-1.5 py-0.5 rounded text-[var(--color-text-primary)]">
                00:00 IST
              </code>{' '}
              on that date. Late submissions are blocked automatically.
            </p>
          </div>

          <div className="p-4 space-y-1">
            <div className="font-semibold text-[var(--color-forest)]">
              Rule 12 &amp; 15 · Database-Level Uniqueness
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              A student can apply only once per drive (
              <code className="font-mono bg-[var(--color-page)] px-1.5 py-0.5 rounded text-[var(--color-text-primary)]">
                UNIQUE(drive_id, student_id)
              </code>
              ) and can belong to only one batch per round (
              <code className="font-mono bg-[var(--color-page)] px-1.5 py-0.5 rounded text-[var(--color-text-primary)]">
                UNIQUE(round_id, student_id)
              </code>
              ). Concurrent coordinators cannot double-assign candidates.
            </p>
          </div>

          <div className="p-4 space-y-1">
            <div className="font-semibold text-[var(--color-forest)]">
              Rule 17 &amp; 18 · HOLD is NOT Rejection
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              In non-final rounds, HR can place candidates on <strong className="text-[var(--color-text-primary)]">HOLD</strong>.
              Held candidates carry forward into the next round candidate pool as pending evaluations.
            </p>
          </div>

          <div className="p-4 space-y-1">
            <div className="font-semibold text-[var(--color-forest)]">
              Rule 22 &amp; 40 · Strict Final-Round Logic
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              In the designated Final Round, <strong className="text-[var(--color-text-primary)]">HOLD is disabled</strong>.
              HR can only SELECT; finalized selections automatically create permanent placement records.
            </p>
          </div>

          <div className="p-4 space-y-1">
            <div className="font-semibold text-[var(--color-forest)]">
              Rule 21 · Batch Freezing &amp; Immutability
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              Once HR submits a batch, it enters a frozen state for coordinators, ensuring an auditable
              record of candidate evaluations.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
