import React, { useState } from 'react';
import { Placement, Student, Drive } from '../../types';
import { ironStorage } from '../../services/storage';
import { Download, Search, CheckCircle2, Building, Award, FileSpreadsheet } from 'lucide-react';
import { exportAllPlacementsToExcel } from '../../services/excelExport';
import { getIstCalendarDate } from '../../utils/date';

interface TpoPlacedStudentsProps {
  onRefresh?: () => void;
}

export const TpoPlacedStudents: React.FC<TpoPlacedStudentsProps> = () => {
  const placements: Placement[] = ironStorage.getPlacements();
  const students: Student[] = ironStorage.getStudents();
  const drives: Drive[] = ironStorage.getDrives();

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const driveMap = new Map(drives.map((d) => [d.id, d]));

  const [searchTerm, setSearchTerm] = useState('');
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');

  // Enriched rows
  const rows = placements.map((p) => {
    const s = studentMap.get(p.studentId);
    const d = driveMap.get(p.driveId);
    return {
      id: p.id,
      studentId: p.studentId,
      rollNumber: s?.rollNumber || 'N/A',
      name: s?.fullName || 'Candidate',
      branch: s?.branch || 'N/A',
      department: s?.department || 'N/A',
      companyName: p.companyName,
      jobRole: p.jobRole,
      package: p.package,
      selectedAt: p.selectedAt,
      driveDate: d?.driveDate || 'N/A',
    };
  });

  const uniqueCompanies = Array.from(new Set(placements.map((p) => p.companyName)));

  const filteredRows = rows.filter((r) => {
    const matchesSearch =
      r.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.rollNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.companyName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.jobRole.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCompany = companyFilter === 'ALL' || r.companyName === companyFilter;
    const matchesBranch = branchFilter === 'ALL' || r.branch === branchFilter;
    return matchesSearch && matchesCompany && matchesBranch;
  });

  const handleExportExcel = () => {
    exportAllPlacementsToExcel(placements, students, drives);
  };

  const handleExportCSV = () => {
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const headers = ['Serial Number,Roll Number,Student Name,Email,Mobile Number,Department'];
    const lines = filteredRows.map((r, idx) => {
      const student = studentMap.get(r.studentId);
      const email = student?.email || 'N/A';
      const phone = student?.phone || 'N/A';
      const dept = student?.department || student?.branch || r.department || r.branch || 'N/A';
      return `"${idx + 1}","${r.rollNumber}","${r.name}","${email}","${phone}","${dept}"`;
    });
    const content = [headers, ...lines].join('\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Placement_Repository_Students_${getIstCalendarDate()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#DDE3DA] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#395144]">Placed Students Repository</h1>
          <p className="text-xs text-[#525E54] mt-1">
            Authoritative placement registry across all campus recruitment drives. Multiple offers per student supported.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#395144] hover:bg-[#4E6C50] rounded transition-colors shadow-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Placements Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#3E4A40] bg-white border border-[#CBD4C7] hover:bg-[#F6F7F4] rounded transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#525E54]" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Summary Stat Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 bg-white border border-[#DDE3DA] rounded-lg">
          <span className="text-[#525E54] text-xs block">Total Placements</span>
          <span className="text-2xl font-bold font-mono text-[#395144] tabular-nums">
            {placements.length}
          </span>
          <span className="text-[11px] text-[#525E54] block mt-0.5">Verified offers generated</span>
        </div>
        <div className="p-4 bg-white border border-[#DDE3DA] rounded-lg">
          <span className="text-[#525E54] text-xs block">Unique Students Placed</span>
          <span className="text-2xl font-bold font-mono text-[#395144] tabular-nums">
            {new Set(placements.map((p) => p.studentId)).size}
          </span>
          <span className="text-[11px] text-[#525E54] block mt-0.5">Students with at least one offer</span>
        </div>
        <div className="p-4 bg-white border border-[#DDE3DA] rounded-lg">
          <span className="text-[#525E54] text-xs block">Participating Companies</span>
          <span className="text-2xl font-bold font-mono text-[#395144] tabular-nums">
            {uniqueCompanies.length}
          </span>
          <span className="text-[11px] text-[#525E54] block mt-0.5">Hiring partner organizations</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="relative w-full sm:w-80">
          <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-[#6B776D]">
            <Search className="w-3.5 h-3.5" />
          </span>
          <input
            type="text"
            placeholder="Search candidate, roll no, company, role..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#CBD4C7] rounded focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="flex items-center gap-1.5">
            <span className="text-[#525E54]">Company:</span>
            <select
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              className="px-2.5 py-1 text-xs border border-[#CBD4C7] rounded bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
            >
              <option value="ALL">All Companies</option>
              {uniqueCompanies.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[#525E54]">Branch:</span>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-2.5 py-1 text-xs border border-[#CBD4C7] rounded bg-white focus:outline-none focus:ring-1 focus:ring-[#4E6C50]"
            >
              <option value="ALL">All Branches</option>
              <option value="CSE">CSE</option>
              <option value="CSE-DS">CSE-DS</option>
              <option value="CSE AIML">CSE AIML</option>
              <option value="CSE-CS">CSE-CS</option>
              <option value="CSIT">CSIT</option>
              <option value="ECE">ECE</option>
              <option value="EEE">EEE</option>
              <option value="MECH">MECH</option>
              <option value="CIVIL">CIVIL</option>
              <option value="AERO">AERO</option>
              <option value="MBA">MBA</option>
            </select>
          </div>
        </div>
      </div>

      {/* Placements Table */}
      <div className="border border-[#DDE3DA] bg-white rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[800px]">
          <thead className="bg-[#F6F7F4] border-b border-[#DDE3DA] text-[#525E54] font-semibold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="py-2.5 px-3">Roll Number</th>
              <th className="py-2.5 px-3">Student Name</th>
              <th className="py-2.5 px-3">Branch & Dept</th>
              <th className="py-2.5 px-3">Company</th>
              <th className="py-2.5 px-3">Job Role</th>
              <th className="py-2.5 px-3">Package (CTC)</th>
              <th className="py-2.5 px-3 text-right">Offer Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DDE3DA]">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[#6B776D]">
                  No placement records matched your filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => (
                <tr key={r.id} className="hover:bg-[#F6F7F4]">
                  <td className="py-2.5 px-3 font-mono font-medium text-[#395144]">{r.rollNumber}</td>
                  <td className="py-2.5 px-3 font-medium text-[#1F2B24]">{r.name}</td>
                  <td className="py-2.5 px-3 text-[#525E54]">
                    {r.branch} <span className="text-[#6B776D]">·</span> {r.department}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-[#395144]">{r.companyName}</td>
                  <td className="py-2.5 px-3 text-[#3E4A40]">{r.jobRole}</td>
                  <td className="py-2.5 px-3 font-mono font-medium text-[#1F2B24]">{r.package}</td>
                  <td className="py-2.5 px-3 text-right">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                      Placed
                    </span>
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
