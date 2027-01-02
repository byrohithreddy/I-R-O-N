import React, { useState } from 'react';
import { Placement, Student } from '../../types';
import { ironStorage } from '../../services/storage';
import { StatusBadge } from '../common/StatusBadge';
import { Search } from 'lucide-react';

export const PublicPlacements: React.FC = () => {
  const activeDriveIds = new Set(ironStorage.getDrives().map((d) => d.id));
  const placements: Placement[] = ironStorage.getPlacements().filter((p) => activeDriveIds.has(p.driveId));
  const students: Student[] = ironStorage.getStudents();
  const studentMap = new Map(students.map((s) => [s.id, s]));

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCompany, setSelectedCompany] = useState('ALL');

  const rows = placements.map((p) => {
    const s = studentMap.get(p.studentId);
    return {
      id: p.id,
      rollNumber: s?.rollNumber || 'N/A',
      name: s?.fullName || 'Candidate',
      branch: s?.branch || 'N/A',
      department: s?.department || 'N/A',
      companyName: p.companyName,
      jobRole: p.jobRole,
      package: p.package,
      selectedAt: p.selectedAt,
    };
  });

  const companies = Array.from(new Set(placements.map((p) => p.companyName)));

  const filtered = rows.filter((r) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      r.name.toLowerCase().includes(q) ||
      r.rollNumber.toLowerCase().includes(q) ||
      r.jobRole.toLowerCase().includes(q) ||
      r.branch.toLowerCase().includes(q);
    const matchesComp = selectedCompany === 'ALL' || r.companyName === selectedCompany;
    return matchesSearch && matchesComp;
  });

  return (
    <div className="space-y-6 pb-12">
      <div className="border-b border-[var(--color-border)] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-forest)]">
          Campus Placement Records
        </h1>
        <p className="text-xs text-[var(--color-text-secondary)] mt-1">
          Official roll of candidates selected through verified campus recruitment drives.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="relative w-full sm:w-80">
          <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-[var(--color-text-secondary)]">
            <Search className="w-3.5 h-3.5" />
          </span>
          <input
            type="text"
            placeholder="Search by student name, roll no, department..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="iron-input w-full pl-8 pr-3 py-2 text-xs"
          />
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="text-[var(--color-text-secondary)]">Filter Company:</span>
          <select
            value={selectedCompany}
            onChange={(e) => setSelectedCompany(e.target.value)}
            className="iron-input px-2.5 py-2 text-xs"
          >
            <option value="ALL">All Companies ({placements.length})</option>
            {companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="iron-card overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[780px]">
          <thead className="bg-[var(--color-page)] border-b border-[var(--color-border)] text-[var(--color-text-secondary)] font-semibold uppercase tracking-[0.08em] text-[11px]">
            <tr>
              <th className="py-2.5 px-3">Roll Number</th>
              <th className="py-2.5 px-3">Candidate</th>
              <th className="py-2.5 px-3">Department</th>
              <th className="py-2.5 px-3">Company</th>
              <th className="py-2.5 px-3">Role</th>
              <th className="py-2.5 px-3">Package</th>
              <th className="py-2.5 px-3 text-right">Offer Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[var(--color-text-secondary)]">
                  No verified placements found.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--color-page)]/70">
                  <td className="py-2.5 px-3 font-mono font-medium text-[var(--color-forest)]">
                    {r.rollNumber}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-[var(--color-text-primary)]">{r.name}</td>
                  <td className="py-2.5 px-3 text-[var(--color-text-secondary)]">{r.branch}</td>
                  <td className="py-2.5 px-3 font-semibold text-[var(--color-forest)]">{r.companyName}</td>
                  <td className="py-2.5 px-3 text-[var(--color-text-primary)]">{r.jobRole}</td>
                  <td className="py-2.5 px-3 font-mono font-medium tabular-nums text-[var(--color-text-primary)]">
                    {r.package}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <StatusBadge status="PLACED" />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
