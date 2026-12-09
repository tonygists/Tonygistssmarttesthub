import React, { useEffect, useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, AlertCircle, ShieldOff, RefreshCw } from 'lucide-react';
import { getAuthHeaders } from '../../services/firestore-adapter';
import type { StudentAttendanceRecord, StudentAttendanceStatus, StudentAttendanceSummary } from '../../types';
import { ACADEMIC_TERMS, getDefaultAcademicSession } from '../../utils/studentAttendanceCalc';

interface StudentSelfAttendanceWidgetProps {
  studentId?: string;
  studentName?: string;
}

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `${val.toFixed(1)}%`;
}

function getStatusBadgeClasses(status: StudentAttendanceStatus): string {
  switch (status) {
    case 'P':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'A':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'L':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'E':
      return 'bg-blue-50 text-blue-700 border-blue-200';
  }
}

function getStatusLabel(status: StudentAttendanceStatus): string {
  switch (status) {
    case 'P':
      return 'Present';
    case 'A':
      return 'Absent';
    case 'L':
      return 'Late';
    case 'E':
      return 'Excused';
  }
}

export const StudentSelfAttendanceWidget: React.FC<StudentSelfAttendanceWidgetProps> = ({
  studentId
}) => {
  const [term, setTerm] = useState<string>('');
  const [academicSession, setAcademicSession] = useState<string>(getDefaultAcademicSession());
  const [loading, setLoading] = useState<boolean>(true);
  const [restrictedMsg, setRestrictedMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [summary, setSummary] = useState<StudentAttendanceSummary | null>(null);
  const [recentRecords, setRecentRecords] = useState<StudentAttendanceRecord[]>([]);

  const loadSelfAttendance = async () => {
    setLoading(true);
    setErrorMsg('');
    setRestrictedMsg('');
    try {
      const headers = await getAuthHeaders(false);
      const params = new URLSearchParams();
      if (studentId) params.set('studentId', studentId);
      if (academicSession) params.set('academicSession', academicSession);
      if (term) params.set('term', term);

      const res = await fetch(`/api/student-attendance/student-self?${params.toString()}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403) {
        setRestrictedMsg(data?.error || 'Student attendance view has been disabled by school administration.');
        setSummary(null);
        setRecentRecords([]);
        return;
      }
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Unable to load class attendance summary right now.');
        return;
      }
      setSummary(data.summary || null);
      setRecentRecords(Array.isArray(data.recentRecords) ? data.recentRecords : []);
    } catch {
      setErrorMsg('Network error loading class attendance summary.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSelfAttendance();
  }, [studentId, term, academicSession]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
            <CalendarCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Class Attendance Register Summary</h3>
            <p className="text-xs text-slate-500">Read-only official record marked by your class teacher</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={academicSession}
            onChange={(e) => setAcademicSession(e.target.value)}
            aria-label="Academic Session"
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50 text-slate-700 w-24"
            placeholder="2025/2026"
          />
          <select
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            aria-label="Term Filter"
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50 text-slate-700"
          >
            <option value="">All Terms</option>
            {ACADEMIC_TERMS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={loadSelfAttendance}
            disabled={loading}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            title="Refresh attendance record"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">Loading your official attendance register...</div>
      ) : restrictedMsg ? (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 flex items-start gap-2.5 text-xs text-amber-800">
          <ShieldOff className="w-4 h-4 shrink-0 mt-0.5" />
          <div>{restrictedMsg}</div>
        </div>
      ) : errorMsg ? (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 flex items-start gap-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>{errorMsg}</div>
        </div>
      ) : !summary || summary.actualSchoolDays === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-100">
          No class attendance register entries have been submitted for you yet in this period.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-[11px] font-medium text-slate-500">Attendance Rate</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {formatPct(summary.attendancePercentage)}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/70">
              <div className="text-[11px] font-medium text-emerald-700">Present (P)</div>
              <div className="text-lg font-bold text-emerald-800 font-mono tabular-nums">{summary.presentCount}</div>
            </div>
            <div className="p-3 rounded-xl border border-red-200 bg-red-50/70">
              <div className="text-[11px] font-medium text-red-700">Absent (A)</div>
              <div className="text-lg font-bold text-red-800 font-mono tabular-nums">{summary.absentCount}</div>
            </div>
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70">
              <div className="text-[11px] font-medium text-amber-700">Late (L)</div>
              <div className="text-lg font-bold text-amber-800 font-mono tabular-nums">{summary.lateCount}</div>
            </div>
            <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/70">
              <div className="text-[11px] font-medium text-blue-700">Excused (E)</div>
              <div className="text-lg font-bold text-blue-800 font-mono tabular-nums">{summary.excusedCount}</div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-[11px] font-medium text-slate-500">Annual Rate</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {formatPct(summary.annualSummary.attendancePercentage)}
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Countable School Days: <strong className="font-mono">{summary.countableSchoolDays}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              Attended Days (P + L): <strong className="font-mono">{summary.attendanceDays}</strong>
            </span>
            <span>Absence Rate: <strong className="font-mono">{formatPct(summary.absencePercentage)}</strong></span>
          </div>

          {recentRecords.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Date</th>
                    <th className="py-2 px-3 font-semibold">Term</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentRecords.slice(0, 15).map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-700">{r.attendanceDate}</td>
                      <td className="py-2 px-3 text-slate-600">{r.term}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getStatusBadgeClasses(
                            r.status
                          )}`}
                        >
                          {r.status} — {getStatusLabel(r.status)}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-500">{r.remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default StudentSelfAttendanceWidget;
