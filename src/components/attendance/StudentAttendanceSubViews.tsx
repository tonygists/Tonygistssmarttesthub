import React, { useMemo, useState } from 'react';
import {
  Printer,
  FileDown,
  FileSpreadsheet,
  Award,
  AlertTriangle,
  Calendar as CalendarIcon,
  Shield,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  Save,
  History
} from 'lucide-react';
import type {
  AttendancePermission,
  AttendancePeriodBreakdown,
  CalendarHolidayEntry,
  ClassAttendanceSummary,
  PaperRegisterMatrix,
  SchoolAcademicCalendar,
  SchoolAttendanceDashboardStats,
  StudentAttendanceAuditEntry,
  StudentAttendanceRecord,
  StudentAttendanceStatus,
  StudentAttendanceSummary
} from '../../types';
import {
  exportClassSummaryExcel,
  exportClassSummaryPdf,
  exportIndividualStudentExcel,
  exportIndividualStudentPdf,
  exportPaperRegisterExcel,
  exportPaperRegisterPdf,
  printClassSummary,
  printIndividualStudent,
  printPaperRegister,
  type AttendanceExportMetadata
} from '../../utils/studentAttendanceExport';

export function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `${val.toFixed(1)}%`;
}

export function statusCellClasses(status?: StudentAttendanceStatus | null): string {
  switch (status) {
    case 'P':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold';
    case 'A':
      return 'bg-red-50 text-red-700 border-red-200 font-bold';
    case 'L':
      return 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
    case 'E':
      return 'bg-blue-50 text-blue-700 border-blue-200 font-bold';
    default:
      return 'bg-white text-slate-400 border-slate-200';
  }
}

// ======================================================
// 1. PAPER REGISTER MATRIX VIEW (1..31 GRID)
// ======================================================

interface PaperRegisterViewProps {
  matrix: PaperRegisterMatrix | null;
  month: string;
  onMonthChange: (newMonth: string) => void;
  canEdit: boolean;
  canExport: boolean;
  exportMeta: AttendanceExportMetadata;
  onSelectCellForCorrection: (params: {
    studentId: string;
    studentName: string;
    date: string;
    currentStatus?: StudentAttendanceStatus;
  }) => void;
}

export const PaperRegisterView: React.FC<PaperRegisterViewProps> = ({
  matrix,
  month,
  onMonthChange,
  canEdit,
  canExport,
  exportMeta,
  onSelectCellForCorrection
}) => {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Register Month
            </label>
            <input
              type="month"
              value={month}
              onChange={(e) => onMonthChange(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-800 font-mono"
            />
          </div>
          {matrix && (
            <div className="text-xs text-slate-600 pt-4">
              <span className="font-semibold text-slate-900">{matrix.monthLabel}</span>
              {' · '}
              <span>{matrix.rows.length} enrolled students</span>
              {' · '}
              <span>Class Rate: <strong className="font-mono">{formatPct(matrix.summary.attendancePercentage)}</strong></span>
            </div>
          )}
        </div>

        {canExport && matrix && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => printPaperRegister(exportMeta, matrix)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Paper Register
            </button>
            <button
              type="button"
              onClick={() => exportPaperRegisterPdf(exportMeta, matrix)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              <FileDown className="w-3.5 h-3.5 text-red-600" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => exportPaperRegisterExcel(exportMeta, matrix)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              Excel
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 px-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 font-bold inline-flex items-center justify-center">P</span>
          Present
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border border-red-200 bg-red-50 text-red-700 font-bold inline-flex items-center justify-center">A</span>
          Absent
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border border-amber-200 bg-amber-50 text-amber-700 font-bold inline-flex items-center justify-center">L</span>
          Late
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border border-blue-200 bg-blue-50 text-blue-700 font-bold inline-flex items-center justify-center">E</span>
          Excused (Excluded from denominator)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border border-slate-200 bg-slate-100 inline-block" />
          Weekend / Holiday / Non-School Day
        </span>
        {canEdit && <span className="text-slate-500">Click any valid day cell to correct a submitted mark with audit reason.</span>}
      </div>

      {!matrix || matrix.rows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          No enrolled students found for the selected school and class.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 border-b border-slate-300">
                  <th className="sticky left-0 z-20 bg-slate-100 border-r border-slate-300 px-2 py-2 text-center w-10">
                    S/N
                  </th>
                  <th className="sticky left-10 z-20 bg-slate-100 border-r border-slate-300 px-2.5 py-2 text-left min-w-[96px]">
                    Student ID
                  </th>
                  <th className="sticky left-[136px] z-20 bg-slate-100 border-r border-slate-300 px-3 py-2 text-left min-w-[170px]">
                    Student Name
                  </th>
                  {matrix.dayMeta.map((d) => (
                    <th
                      key={d.day}
                      title={d.excludedReason ? `${d.date} — ${d.excludedReason}` : `${d.date} (${d.weekdayShort})`}
                      className={`border-r border-slate-200 px-1 py-1.5 text-center min-w-[30px] font-mono ${
                        !d.isValidSchoolDay
                          ? 'bg-slate-200/80 text-slate-400'
                          : d.hasSubmittedRegister
                          ? 'bg-slate-100 text-slate-900'
                          : 'bg-slate-50 text-slate-500'
                      }`}
                    >
                      <div className="leading-tight font-bold">{d.day}</div>
                      <div className="text-[9px] font-normal uppercase">{d.weekdayShort.slice(0, 2)}</div>
                    </th>
                  ))}
                  <th className="border-l border-slate-300 px-2 py-2 text-center bg-emerald-50 text-emerald-800 font-bold">P</th>
                  <th className="border-l border-slate-200 px-2 py-2 text-center bg-red-50 text-red-800 font-bold">A</th>
                  <th className="border-l border-slate-200 px-2 py-2 text-center bg-amber-50 text-amber-800 font-bold">L</th>
                  <th className="border-l border-slate-200 px-2 py-2 text-center bg-blue-50 text-blue-800 font-bold">E</th>
                  <th className="border-l border-slate-200 px-2 py-2 text-center bg-slate-100 font-semibold">Actual</th>
                  <th className="border-l border-slate-200 px-2 py-2 text-center bg-slate-100 font-semibold">Countable</th>
                  <th className="border-l border-slate-200 px-2.5 py-2 text-center bg-slate-100 font-bold">Att %</th>
                  <th className="border-l border-slate-200 px-2.5 py-2 text-center bg-slate-100 font-semibold">Abs %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {matrix.rows.map((row) => (
                  <tr key={row.studentId} className="hover:bg-slate-50/70">
                    <td className="sticky left-0 z-10 bg-white border-r border-slate-200 px-2 py-2 text-center font-mono tabular-nums text-slate-600">
                      {row.serialNumber}
                    </td>
                    <td className="sticky left-10 z-10 bg-white border-r border-slate-200 px-2.5 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {row.studentRegNumber}
                    </td>
                    <td className="sticky left-[136px] z-10 bg-white border-r border-slate-300 px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                      {row.studentName}
                    </td>
                    {matrix.dayMeta.map((d) => {
                      const mark = row.dailyMarks[d.day];
                      const remark = row.dailyRemarks?.[d.day];
                      if (!d.isValidSchoolDay) {
                        return (
                          <td
                            key={d.day}
                            title={d.excludedReason || 'Non-school day'}
                            className="border-r border-slate-200 bg-slate-100 text-center text-[10px] text-slate-400 select-none"
                          >
                            /
                          </td>
                        );
                      }
                      return (
                        <td key={d.day} className="border-r border-slate-200 p-0.5 text-center">
                          <button
                            type="button"
                            disabled={!canEdit || !mark}
                            onClick={() =>
                              onSelectCellForCorrection({
                                studentId: row.studentId,
                                studentName: row.studentName,
                                date: d.date,
                                currentStatus: mark
                              })
                            }
                            title={
                              mark
                                ? `${d.date}: ${mark}${remark ? ` (${remark})` : ''}${canEdit ? ' — Click to correct' : ''}`
                                : `${d.date}: Not submitted`
                            }
                            className={`w-6 h-6 rounded text-[11px] font-mono inline-flex items-center justify-center border ${
                              mark
                                ? `${statusCellClasses(mark)} ${canEdit ? 'hover:ring-2 hover:ring-slate-400 cursor-pointer' : ''}`
                                : 'border-transparent text-slate-300 cursor-default'
                            }`}
                          >
                            {mark || '·'}
                          </button>
                        </td>
                      );
                    })}
                    <td className="border-l border-slate-300 px-2 py-2 text-center font-mono tabular-nums font-bold text-emerald-700 bg-emerald-50/30">
                      {row.present}
                    </td>
                    <td className="border-l border-slate-200 px-2 py-2 text-center font-mono tabular-nums font-bold text-red-700 bg-red-50/30">
                      {row.absent}
                    </td>
                    <td className="border-l border-slate-200 px-2 py-2 text-center font-mono tabular-nums font-bold text-amber-700 bg-amber-50/30">
                      {row.late}
                    </td>
                    <td className="border-l border-slate-200 px-2 py-2 text-center font-mono tabular-nums font-bold text-blue-700 bg-blue-50/30">
                      {row.excused}
                    </td>
                    <td className="border-l border-slate-200 px-2 py-2 text-center font-mono tabular-nums text-slate-700">
                      {row.actualSchoolDays}
                    </td>
                    <td className="border-l border-slate-200 px-2 py-2 text-center font-mono tabular-nums text-slate-700">
                      {row.countableSchoolDays}
                    </td>
                    <td className="border-l border-slate-200 px-2.5 py-2 text-center font-mono tabular-nums font-bold text-slate-900">
                      {formatPct(row.attendancePercentage)}
                    </td>
                    <td className="border-l border-slate-200 px-2.5 py-2 text-center font-mono tabular-nums text-slate-600">
                      {formatPct(row.absencePercentage)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ======================================================
// 2. REPORTS & CLASS ANALYTICS VIEW
// ======================================================

type ReportMode = 'class' | 'weekly' | 'monthly' | 'termly' | 'annual' | 'individual';

interface ReportsAnalyticsViewProps {
  studentSummaries: StudentAttendanceSummary[];
  classSummary: ClassAttendanceSummary | null;
  weeklySummaries: AttendancePeriodBreakdown[];
  lowThreshold: number;
  canExport: boolean;
  exportMeta: AttendanceExportMetadata;
  onFetchIndividualRecords: (studentId: string) => Promise<StudentAttendanceRecord[]>;
}

export const ReportsAnalyticsView: React.FC<ReportsAnalyticsViewProps> = ({
  studentSummaries,
  classSummary,
  weeklySummaries,
  lowThreshold,
  canExport,
  exportMeta,
  onFetchIndividualRecords
}) => {
  const [reportMode, setReportMode] = useState<ReportMode>('class');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [individualRecords, setIndividualRecords] = useState<StudentAttendanceRecord[]>([]);
  const [loadingIndividual, setLoadingIndividual] = useState(false);

  const selectedStudent = useMemo(
    () => studentSummaries.find((s) => s.studentId === selectedStudentId) || studentSummaries[0] || null,
    [studentSummaries, selectedStudentId]
  );

  const handleSelectStudent = async (stuId: string) => {
    setSelectedStudentId(stuId);
    if (!stuId) {
      setIndividualRecords([]);
      return;
    }
    setLoadingIndividual(true);
    try {
      const recs = await onFetchIndividualRecords(stuId);
      setIndividualRecords(recs);
    } finally {
      setLoadingIndividual(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'class', label: 'Class & Leaders' },
              { id: 'weekly', label: 'Weekly Report' },
              { id: 'monthly', label: 'Monthly Breakdown' },
              { id: 'termly', label: 'Termly Report' },
              { id: 'annual', label: 'Annual Report' },
              { id: 'individual', label: 'Individual Student' }
            ] as Array<{ id: ReportMode; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setReportMode(m.id);
                if (m.id === 'individual' && selectedStudent && individualRecords.length === 0) {
                  handleSelectStudent(selectedStudent.studentId);
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                reportMode === m.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {canExport && classSummary && (
          <div className="flex flex-wrap items-center gap-2">
            {reportMode === 'individual' && selectedStudent ? (
              <>
                <button
                  type="button"
                  onClick={() => printIndividualStudent(exportMeta, selectedStudent, individualRecords)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Student
                </button>
                <button
                  type="button"
                  onClick={() => exportIndividualStudentPdf(exportMeta, selectedStudent, individualRecords)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  <FileDown className="w-3.5 h-3.5 text-red-600" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => exportIndividualStudentExcel(exportMeta, selectedStudent, individualRecords)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  Excel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    printClassSummary(
                      { ...exportMeta, reportTitle: `${reportMode.toUpperCase()} Class Attendance Summary` },
                      studentSummaries,
                      classSummary
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Report
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportClassSummaryPdf(
                      { ...exportMeta, reportTitle: `${reportMode.toUpperCase()} Class Attendance Summary` },
                      studentSummaries,
                      classSummary
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  <FileDown className="w-3.5 h-3.5 text-red-600" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportClassSummaryExcel(
                      { ...exportMeta, reportTitle: `${reportMode.toUpperCase()} Class Attendance Summary` },
                      studentSummaries,
                      weeklySummaries
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  Excel
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {classSummary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Enrolled Students</div>
            <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">{classSummary.totalEnrolled}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Class Attendance %</div>
            <div className="text-xl font-bold text-emerald-700 font-mono tabular-nums">
              {formatPct(classSummary.attendancePercentage)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Class Absence %</div>
            <div className="text-xl font-bold text-red-700 font-mono tabular-nums">
              {formatPct(classSummary.absencePercentage)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Submitted Register Days</div>
            <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">{classSummary.submittedDaysCount}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Below {lowThreshold}% Threshold</div>
            <div className="text-xl font-bold text-amber-700 font-mono tabular-nums">
              {classSummary.lowAttendanceStudents.length}
            </div>
          </div>
        </div>
      )}

      {reportMode === 'class' && classSummary && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Award className="w-4 h-4 text-emerald-600" />
              Highest Attendance Students
            </div>
            {classSummary.highestAttendanceStudents.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No submitted attendance records yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {classSummary.highestAttendanceStudents.map((s, idx) => (
                  <div key={s.studentId} className="py-2 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-mono text-slate-400 mr-2">#{idx + 1}</span>
                      <span className="font-semibold text-slate-900">{s.studentName}</span>
                      <span className="text-slate-500 ml-1.5 font-mono">({s.studentRegNumber})</span>
                    </div>
                    <div className="font-mono tabular-nums font-bold text-emerald-700">
                      {formatPct(s.attendancePercentage)} ({s.attendanceDays}/{s.countableSchoolDays})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <AlertTriangle className="w-4 h-4 text-red-600" />
              Low Attendance Alert (&lt; {lowThreshold}%)
            </div>
            {classSummary.lowAttendanceStudents.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No students currently below the {lowThreshold}% attendance threshold.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {classSummary.lowAttendanceStudents.map((s) => (
                  <div key={s.studentId} className="py-2 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{s.studentName}</span>
                      <span className="text-slate-500 ml-1.5 font-mono">({s.studentRegNumber})</span>
                    </div>
                    <div className="font-mono tabular-nums font-bold text-red-700">
                      {formatPct(s.attendancePercentage)} ({s.absentCount} absent)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {reportMode === 'weekly' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-slate-900">
            Weekly Attendance Summary
          </div>
          {weeklySummaries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No submitted weekly records found for this filter.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Week Range</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Present</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Absent</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Late</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Excused</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Countable</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Attendance %</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Absence %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {weeklySummaries.map((w) => (
                    <tr key={w.periodKey} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-sans font-medium text-slate-900">{w.label}</td>
                      <td className="py-2.5 px-3 text-center text-emerald-700 font-bold">{w.present}</td>
                      <td className="py-2.5 px-3 text-center text-red-700 font-bold">{w.absent}</td>
                      <td className="py-2.5 px-3 text-center text-amber-700 font-bold">{w.late}</td>
                      <td className="py-2.5 px-3 text-center text-blue-700 font-bold">{w.excused}</td>
                      <td className="py-2.5 px-3 text-center text-slate-700">{w.countableSchoolDays}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-slate-900">{formatPct(w.attendancePercentage)}</td>
                      <td className="py-2.5 px-3 text-center text-slate-600">{formatPct(w.absencePercentage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {reportMode === 'individual' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                Select Enrolled Student
              </label>
              <select
                value={selectedStudent?.studentId || ''}
                onChange={(e) => handleSelectStudent(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 min-w-[260px]"
              >
                {studentSummaries.map((s) => (
                  <option key={s.studentId} value={s.studentId}>
                    {s.studentName} ({s.studentRegNumber})
                  </option>
                ))}
              </select>
            </div>
            {selectedStudent && (
              <div className="flex flex-wrap gap-4 text-xs font-mono tabular-nums">
                <div>Attended: <strong>{selectedStudent.attendanceDays}</strong></div>
                <div>Countable: <strong>{selectedStudent.countableSchoolDays}</strong></div>
                <div>Term Rate: <strong className="text-emerald-700">{formatPct(selectedStudent.attendancePercentage)}</strong></div>
                <div>Annual Rate: <strong className="text-slate-900">{formatPct(selectedStudent.annualSummary.attendancePercentage)}</strong></div>
              </div>
            )}
          </div>

          {selectedStudent && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                    Monthly Breakdown
                  </div>
                  {selectedStudent.monthlyBreakdown.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">No monthly records yet.</div>
                  ) : (
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-1.5 px-2.5">Month</th>
                          <th className="py-1.5 px-2 text-center">P/L</th>
                          <th className="py-1.5 px-2 text-center">A</th>
                          <th className="py-1.5 px-2 text-center">E</th>
                          <th className="py-1.5 px-2 text-center">Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {selectedStudent.monthlyBreakdown.map((m) => (
                          <tr key={m.periodKey}>
                            <td className="py-1.5 px-2.5 font-sans text-slate-800">{m.label}</td>
                            <td className="py-1.5 px-2 text-center text-emerald-700">{m.present + m.late}</td>
                            <td className="py-1.5 px-2 text-center text-red-700">{m.absent}</td>
                            <td className="py-1.5 px-2 text-center text-blue-700">{m.excused}</td>
                            <td className="py-1.5 px-2 text-center font-bold">{formatPct(m.attendancePercentage)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                    Termly Breakdown
                  </div>
                  {selectedStudent.termBreakdown.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">No termly records yet.</div>
                  ) : (
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-1.5 px-2.5">Session & Term</th>
                          <th className="py-1.5 px-2 text-center">P/L</th>
                          <th className="py-1.5 px-2 text-center">A</th>
                          <th className="py-1.5 px-2 text-center">E</th>
                          <th className="py-1.5 px-2 text-center">Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {selectedStudent.termBreakdown.map((t) => (
                          <tr key={t.periodKey}>
                            <td className="py-1.5 px-2.5 font-sans text-slate-800">{t.label}</td>
                            <td className="py-1.5 px-2 text-center text-emerald-700">{t.present + t.late}</td>
                            <td className="py-1.5 px-2 text-center text-red-700">{t.absent}</td>
                            <td className="py-1.5 px-2 text-center text-blue-700">{t.excused}</td>
                            <td className="py-1.5 px-2 text-center font-bold">{formatPct(t.attendancePercentage)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                  Daily Attendance Log
                </div>
                {loadingIndividual ? (
                  <div className="p-4 text-xs text-slate-500 text-center">Loading student history...</div>
                ) : individualRecords.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">No daily entries recorded yet for this student.</div>
                ) : (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Term</th>
                        <th className="py-2 px-3 text-center">Mark</th>
                        <th className="py-2 px-3">Remarks</th>
                        <th className="py-2 px-3">Recorded By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {individualRecords
                        .slice()
                        .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate))
                        .map((r) => (
                          <tr key={r.id}>
                            <td className="py-2 px-3 font-mono">{r.attendanceDate}</td>
                            <td className="py-2 px-3">{r.term}</td>
                            <td className="py-2 px-3 text-center">
                              <span className={`inline-block px-2 py-0.5 rounded border ${statusCellClasses(r.status)}`}>
                                {r.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-slate-600">{r.remarks || '—'}</td>
                            <td className="py-2 px-3 text-slate-500">{r.updatedByName || r.markedByName}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {(reportMode === 'class' || reportMode === 'monthly' || reportMode === 'termly' || reportMode === 'annual') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-slate-900">
            Student-by-Student Automatic Calculation Table ({reportMode.toUpperCase()})
          </div>
          {studentSummaries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No enrolled students found for this class.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">S/N</th>
                    <th className="py-2.5 px-3">Student ID</th>
                    <th className="py-2.5 px-3">Full Name</th>
                    <th className="py-2.5 px-2 text-center">P</th>
                    <th className="py-2.5 px-2 text-center">A</th>
                    <th className="py-2.5 px-2 text-center">L</th>
                    <th className="py-2.5 px-2 text-center">E</th>
                    <th className="py-2.5 px-2 text-center">Actual</th>
                    <th className="py-2.5 px-2 text-center">Countable</th>
                    <th className="py-2.5 px-3 text-center">Attendance %</th>
                    <th className="py-2.5 px-3 text-center">Absence %</th>
                    <th className="py-2.5 px-3 text-center">Annual %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {studentSummaries.map((s, idx) => (
                    <tr key={s.studentId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{s.studentRegNumber}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{s.studentName}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-emerald-700">{s.presentCount}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-red-700">{s.absentCount}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-amber-700">{s.lateCount}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-blue-700">{s.excusedCount}</td>
                      <td className="py-2.5 px-2 text-center font-mono">{s.actualSchoolDays}</td>
                      <td className="py-2.5 px-2 text-center font-mono">{s.countableSchoolDays}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900">
                        {formatPct(s.attendancePercentage)}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-600">{formatPct(s.absencePercentage)}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-800">
                        {formatPct(s.annualSummary.attendancePercentage)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ======================================================
// 3. SCHOOL DASHBOARD & AUDIT LOGS VIEW
// ======================================================

interface SchoolDashboardAuditViewProps {
  stats: SchoolAttendanceDashboardStats | null;
  auditLogs: StudentAttendanceAuditEntry[];
  onRefreshAuditLogs: () => void;
}

export const SchoolDashboardAuditView: React.FC<SchoolDashboardAuditViewProps> = ({
  stats,
  auditLogs,
  onRefreshAuditLogs
}) => {
  return (
    <div className="space-y-5">
      {stats && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Submitted Today</div>
              <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                {stats.classesSubmittedToday} / {stats.totalClasses}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Pending Classes</div>
              <div className="text-xl font-bold text-amber-700 font-mono tabular-nums">{stats.classesPendingToday}</div>
            </div>
            <div className="bg-white border border-emerald-200 bg-emerald-50/40 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-emerald-700">Today Present</div>
              <div className="text-xl font-bold text-emerald-800 font-mono tabular-nums">{stats.todayTotals.present}</div>
            </div>
            <div className="bg-white border border-red-200 bg-red-50/40 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-red-700">Today Absent</div>
              <div className="text-xl font-bold text-red-800 font-mono tabular-nums">{stats.todayTotals.absent}</div>
            </div>
            <div className="bg-white border border-amber-200 bg-amber-50/40 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-amber-700">Today Late / Excused</div>
              <div className="text-xl font-bold text-amber-800 font-mono tabular-nums">
                {stats.todayTotals.late} / {stats.todayTotals.excused}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Overall School Rate</div>
              <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                {formatPct(stats.overallTotals.attendancePercentage)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Classes Submitted Today ({stats.todayDate})
              </div>
              {stats.submittedClasses.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">No class registers submitted yet for {stats.todayDate}.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {stats.submittedClasses.map((c) => (
                    <div key={`${c.schoolId}-${c.classId}`} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900">{c.className}</div>
                        <div className="text-[11px] text-slate-500">By {c.markedByName}</div>
                      </div>
                      <div className="font-mono tabular-nums flex gap-2">
                        <span className="text-emerald-700 font-bold">P:{c.present}</span>
                        <span className="text-red-700 font-bold">A:{c.absent}</span>
                        <span className="text-amber-700 font-bold">L:{c.late}</span>
                        <span className="text-blue-700 font-bold">E:{c.excused}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Clock className="w-4 h-4 text-amber-600" />
                Pending Classes Today ({stats.todayDate})
              </div>
              {stats.pendingClasses.length === 0 ? (
                <p className="text-xs text-emerald-700 py-4 text-center font-medium">All classes have submitted attendance for today.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {stats.pendingClasses.map((c) => (
                    <div key={`${c.schoolId}-${c.classId}`} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="font-semibold text-slate-900">{c.className}</div>
                      <div className="text-slate-500 font-mono">{c.totalEnrolled} students</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {stats.monthlyTrends.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-slate-900">
                Monthly School Attendance Trends
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Month</th>
                      <th className="py-2 px-3 text-center">Present</th>
                      <th className="py-2 px-3 text-center">Absent</th>
                      <th className="py-2 px-3 text-center">Late</th>
                      <th className="py-2 px-3 text-center">Excused</th>
                      <th className="py-2 px-3 text-center">Attendance %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {stats.monthlyTrends.map((m) => (
                      <tr key={m.periodKey}>
                        <td className="py-2 px-3 font-sans font-medium text-slate-900">{m.label}</td>
                        <td className="py-2 px-3 text-center text-emerald-700 font-bold">{m.present}</td>
                        <td className="py-2 px-3 text-center text-red-700 font-bold">{m.absent}</td>
                        <td className="py-2 px-3 text-center text-amber-700 font-bold">{m.late}</td>
                        <td className="py-2 px-3 text-center text-blue-700 font-bold">{m.excused}</td>
                        <td className="py-2 px-3 text-center font-bold text-slate-900">{formatPct(m.attendancePercentage)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <History className="w-4 h-4 text-slate-600" />
            Attendance Correction &amp; Audit History
          </div>
          <button
            type="button"
            onClick={onRefreshAuditLogs}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 px-2.5 py-1 rounded-lg"
          >
            Refresh Logs
          </button>
        </div>
        {auditLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No attendance modifications or deletions logged yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Class</th>
                  <th className="py-2 px-3">Student</th>
                  <th className="py-2 px-3 text-center">Change</th>
                  <th className="py-2 px-3">Reason</th>
                  <th className="py-2 px-3">Modified By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(log.correctedAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 font-mono">{log.attendanceDate}</td>
                    <td className="py-2 px-3 uppercase font-semibold">{log.classId}</td>
                    <td className="py-2 px-3 font-medium text-slate-900">{log.studentName}</td>
                    <td className="py-2 px-3 text-center font-mono whitespace-nowrap">
                      <span className="text-slate-500">{log.previousStatus || '—'}</span>
                      {' → '}
                      <span className="font-bold text-slate-900">{log.newStatus}</span>
                    </td>
                    <td className="py-2 px-3 text-slate-700">{log.reason}</td>
                    <td className="py-2 px-3 text-slate-600">{log.correctedByName || log.correctedByEmail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

// ======================================================
// 4. CALENDAR & RBAC SETTINGS VIEW
// ======================================================

interface CalendarRbacSettingsViewProps {
  calendar: SchoolAcademicCalendar;
  staffAndAdmins: Array<{ id: string; email: string; name: string; role: string; schoolId: string }>;
  permissionsMap: Record<string, AttendancePermission[]>;
  availablePermissions: AttendancePermission[];
  onSaveCalendar: (updated: SchoolAcademicCalendar) => Promise<void>;
  onSavePermissions: (updated: Record<string, AttendancePermission[]>) => Promise<void>;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CalendarRbacSettingsView: React.FC<CalendarRbacSettingsViewProps> = ({
  calendar,
  staffAndAdmins,
  permissionsMap,
  availablePermissions,
  onSaveCalendar,
  onSavePermissions
}) => {
  const [draftCal, setDraftCal] = useState<SchoolAcademicCalendar>(calendar);
  const [holidayType, setHolidayType] = useState<'publicHolidays' | 'schoolHolidays' | 'specialNonSchoolDays'>('publicHolidays');
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [savingCal, setSavingCal] = useState(false);

  const [draftPerms, setDraftPerms] = useState<Record<string, AttendancePermission[]>>(permissionsMap);
  const [savingPerms, setSavingPerms] = useState(false);

  React.useEffect(() => {
    setDraftCal(calendar);
  }, [calendar]);

  React.useEffect(() => {
    setDraftPerms(permissionsMap);
  }, [permissionsMap]);

  const toggleWeekendDay = (dayIdx: number) => {
    const exists = draftCal.weekendDays.includes(dayIdx);
    const next = exists ? draftCal.weekendDays.filter((d) => d !== dayIdx) : [...draftCal.weekendDays, dayIdx].sort();
    setDraftCal({ ...draftCal, weekendDays: next });
  };

  const addHoliday = () => {
    if (!holidayDate) return;
    const entry: CalendarHolidayEntry = { date: holidayDate, name: holidayName.trim() || 'Non-School Day' };
    const existing = draftCal[holidayType].filter((h) => h.date !== holidayDate);
    setDraftCal({
      ...draftCal,
      [holidayType]: [...existing, entry].sort((a, b) => a.date.localeCompare(b.date))
    });
    setHolidayDate('');
    setHolidayName('');
  };

  const removeHoliday = (type: 'publicHolidays' | 'schoolHolidays' | 'specialNonSchoolDays', date: string) => {
    setDraftCal({
      ...draftCal,
      [type]: draftCal[type].filter((h) => h.date !== date)
    });
  };

  const handleSaveCalendarClick = async () => {
    setSavingCal(true);
    try {
      await onSaveCalendar(draftCal);
    } finally {
      setSavingCal(false);
    }
  };

  const toggleUserPerm = (email: string, perm: AttendancePermission) => {
    const key = email.toLowerCase().trim();
    const cur = draftPerms[key] || [];
    const next = cur.includes(perm) ? cur.filter((p) => p !== perm) : [...cur, perm];
    setDraftPerms({ ...draftPerms, [key]: next });
  };

  const handleSavePermsClick = async () => {
    setSavingPerms(true);
    try {
      await onSavePermissions(draftPerms);
    } finally {
      setSavingPerms(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Academic Calendar Configuration */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-slate-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Academic Calendar &amp; Calculation Rules</h3>
              <p className="text-xs text-slate-500">
                {draftCal.schoolName || draftCal.schoolId} — {draftCal.academicSession} ({draftCal.term})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveCalendarClick}
            disabled={savingCal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {savingCal ? 'Saving...' : 'Save Calendar Settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Term Opening Date</label>
            <input
              type="date"
              value={draftCal.openingDate}
              onChange={(e) => setDraftCal({ ...draftCal, openingDate: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Term Closing Date</label>
            <input
              type="date"
              value={draftCal.closingDate}
              onChange={(e) => setDraftCal({ ...draftCal, closingDate: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Low Attendance Alert Threshold (%)</label>
            <input
              type="number"
              min={10}
              max={100}
              value={draftCal.lowAttendanceThreshold}
              onChange={(e) => setDraftCal({ ...draftCal, lowAttendanceThreshold: Number(e.target.value || 75) })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draftCal.allowStudentView}
                onChange={(e) => setDraftCal({ ...draftCal, allowStudentView: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300"
              />
              Allow Students Read-Only View
            </label>
          </div>
        </div>

        <div>
          <div className="text-xs font-semibold text-slate-700 mb-2">Weekend Non-School Days (Excluded from countable days)</div>
          <div className="flex flex-wrap gap-2">
            {WEEKDAY_NAMES.map((lbl, idx) => (
              <label
                key={lbl}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  draftCal.weekendDays.includes(idx)
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <input
                  type="checkbox"
                  checked={draftCal.weekendDays.includes(idx)}
                  onChange={() => toggleWeekendDay(idx)}
                  className="sr-only"
                />
                {lbl}
              </label>
            ))}
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="text-xs font-semibold text-slate-800">Add Holiday or Special Non-School Day</div>
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Category</label>
              <select
                value={holidayType}
                onChange={(e) => setHolidayType(e.target.value as any)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="publicHolidays">Public Holiday</option>
                <option value="schoolHolidays">School Holiday</option>
                <option value="specialNonSchoolDays">Special Non-School Day</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Date</label>
              <input
                type="date"
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex-1 min-w-[180px]">
              <label className="block text-[11px] text-slate-500 mb-1">Description</label>
              <input
                type="text"
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                placeholder="e.g. Independence Day / Mid-Term Break"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={addHoliday}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold hover:bg-slate-100"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Date
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                { key: 'publicHolidays', title: 'Public Holidays' },
                { key: 'schoolHolidays', title: 'School Holidays' },
                { key: 'specialNonSchoolDays', title: 'Special Non-School Days' }
              ] as const
            ).map((grp) => (
              <div key={grp.key} className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
                <div className="text-xs font-bold text-slate-800 mb-2">{grp.title}</div>
                {draftCal[grp.key].length === 0 ? (
                  <div className="text-[11px] text-slate-400">None configured</div>
                ) : (
                  <div className="space-y-1.5">
                    {draftCal[grp.key].map((h) => (
                      <div
                        key={h.date}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2 py-1 text-[11px]"
                      >
                        <div>
                          <span className="font-mono font-semibold">{h.date}</span> — {h.name}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeHoliday(grp.key, h.date)}
                          className="text-red-600 hover:text-red-800 p-0.5"
                          title="Remove date"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* RBAC Permissions Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-slate-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Attendance Role &amp; Permission Overrides</h3>
              <p className="text-xs text-slate-500">
                Configure granular permissions per staff member or administrator (View, Create, Edit, Delete, Approve, Export, Configure).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSavePermsClick}
            disabled={savingPerms}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {savingPerms ? 'Saving...' : 'Save RBAC Matrix'}
          </button>
        </div>

        {staffAndAdmins.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">No non-student staff accounts found.</div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3">User / Staff</th>
                  <th className="py-2 px-3">Role</th>
                  {availablePermissions.map((p) => (
                    <th key={p} className="py-2 px-2 text-center capitalize">
                      {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffAndAdmins.map((u) => {
                  const key = u.email.toLowerCase().trim();
                  const cur = draftPerms[key] || [];
                  const isOwner = key === 'tonygists@gmail.com';
                  return (
                    <tr key={u.id || key} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3">
                        <div className="font-semibold text-slate-900">{u.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{key}</div>
                      </td>
                      <td className="py-2 px-3 uppercase text-[11px] font-semibold text-slate-600">{u.role}</td>
                      {availablePermissions.map((perm) => (
                        <td key={perm} className="py-2 px-2 text-center">
                          <input
                            type="checkbox"
                            disabled={isOwner}
                            checked={isOwner || cur.includes(perm)}
                            onChange={() => toggleUserPerm(key, perm)}
                            className="w-4 h-4 rounded border-slate-300"
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
