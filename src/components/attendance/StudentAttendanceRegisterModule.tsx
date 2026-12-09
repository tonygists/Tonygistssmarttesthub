import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  BookOpen,
  BarChart3,
  LayoutDashboard,
  Settings,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  RefreshCw,
  Search,
  Printer,
  FileDown,
  FileSpreadsheet,
  Trash2,
  X,
  Save,
  CheckCheck
} from 'lucide-react';
import { getAuthHeaders } from '../../services/firestore-adapter';
import type {
  AttendancePermission,
  AttendancePeriodBreakdown,
  ClassAttendanceSummary,
  PaperRegisterMatrix,
  SchoolAcademicCalendar,
  SchoolAttendanceDashboardStats,
  StudentAttendanceAuditEntry,
  StudentAttendanceRecord,
  StudentAttendanceSession,
  StudentAttendanceStatus,
  StudentAttendanceSummary
} from '../../types';
import {
  ACADEMIC_TERMS,
  buildDefaultCalendar,
  getDefaultAcademicSession,
  getTodayDateIso
} from '../../utils/studentAttendanceCalc';
import type { AttendanceUserScope } from '../../utils/studentAttendanceServer';
import {
  exportDailyRegisterExcel,
  exportDailyRegisterPdf,
  printDailyRegister,
  type AttendanceExportMetadata
} from '../../utils/studentAttendanceExport';
import {
  CalendarRbacSettingsView,
  PaperRegisterView,
  ReportsAnalyticsView,
  SchoolDashboardAuditView
} from './StudentAttendanceSubViews';

interface StudentAttendanceRegisterModuleProps {
  mode?: 'teacher' | 'admin';
  currentUser?: {
    name?: string;
    email?: string;
    role?: string;
  } | null;
}

interface DailyRegisterRowState {
  serialNumber: number;
  studentId: string;
  studentRegNumber: string;
  studentName: string;
  studentEmail: string;
  enrolledDate: string;
  recordId: string;
  status: StudentAttendanceStatus | null;
  remarks: string;
  updatedAt: string;
  updatedByName: string;
}

interface OfflineQueuedMutation {
  clientMutationId: string;
  schoolId: string;
  classId: string;
  academicSession: string;
  term: string;
  attendanceDate: string;
  entries: Array<{ studentId: string; status: StudentAttendanceStatus; remarks: string }>;
  correctionReason: string;
  notes: string;
  queuedAt: string;
}

const OFFLINE_QUEUE_KEY = 'sth_offline_att_queue_v1';

type SubTab = 'daily' | 'paper' | 'reports' | 'dashboard' | 'settings';

function readOfflineQueue(): OfflineQueuedMutation[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(items: OfflineQueuedMutation[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export const StudentAttendanceRegisterModule: React.FC<StudentAttendanceRegisterModuleProps> = ({
  mode = 'admin',
  currentUser
}) => {
  const [subTab, setSubTab] = useState<SubTab>('daily');
  const [loadingContext, setLoadingContext] = useState(true);
  const [contextError, setContextError] = useState('');

  const [scope, setScope] = useState<AttendanceUserScope | null>(null);
  const [calendars, setCalendars] = useState<SchoolAcademicCalendar[]>([]);
  const [permissionsMap, setPermissionsMap] = useState<Record<string, AttendancePermission[]>>({});
  const [availablePermissions, setAvailablePermissions] = useState<AttendancePermission[]>([]);
  const [staffAndAdmins, setStaffAndAdmins] = useState<Array<{ id: string; email: string; name: string; role: string; schoolId: string }>>([]);

  // Active filters
  const [schoolId, setSchoolId] = useState('');
  const [classId, setClassId] = useState('');
  const [academicSession, setAcademicSession] = useState(getDefaultAcademicSession());
  const [term, setTerm] = useState<string>('First Term');
  const [attendanceDate, setAttendanceDate] = useState<string>(getTodayDateIso());
  const [monthFilter, setMonthFilter] = useState<string>(getTodayDateIso().slice(0, 7));

  // Daily Register State
  const [loadingRegister, setLoadingRegister] = useState(false);
  const [registerSession, setRegisterSession] = useState<StudentAttendanceSession | null>(null);
  const [dayStatus, setDayStatus] = useState<{ isSchoolDay: boolean; reason?: string }>({ isSchoolDay: true });
  const [rows, setRows] = useState<DailyRegisterRowState[]>([]);
  const [originalMarks, setOriginalMarks] = useState<Record<string, StudentAttendanceStatus | null>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [registerNotes, setRegisterNotes] = useState('');
  const [savingRegister, setSavingRegister] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  // Analytics & Dashboard State
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [activeCalendar, setActiveCalendar] = useState<SchoolAcademicCalendar | null>(null);
  const [studentSummaries, setStudentSummaries] = useState<StudentAttendanceSummary[]>([]);
  const [classSummary, setClassSummary] = useState<ClassAttendanceSummary | null>(null);
  const [paperMatrix, setPaperMatrix] = useState<PaperRegisterMatrix | null>(null);
  const [weeklySummaries, setWeeklySummaries] = useState<AttendancePeriodBreakdown[]>([]);
  const [dashboardStats, setDashboardStats] = useState<SchoolAttendanceDashboardStats | null>(null);
  const [auditLogs, setAuditLogs] = useState<StudentAttendanceAuditEntry[]>([]);

  // Offline Queue State
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedMutation[]>(() => readOfflineQueue());
  const [syncingQueue, setSyncingQueue] = useState(false);

  // Modals (Zero native alert/confirm)
  const [cellCorrectionModal, setCellCorrectionModal] = useState<{
    studentId: string;
    studentName: string;
    date: string;
    currentStatus?: StudentAttendanceStatus;
    nextStatus: StudentAttendanceStatus;
    reason: string;
    submitting: boolean;
  } | null>(null);
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    sessionId: string;
    reason: string;
    submitting: boolean;
  } | null>(null);

  const notify = (type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Monitor online/offline status
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    const current = readOfflineQueue();
    if (current.length === 0 || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    setSyncingQueue(true);
    const remaining: OfflineQueuedMutation[] = [];
    let syncedCount = 0;

    try {
      const headers = await getAuthHeaders(true);
      for (const item of current) {
        try {
          const res = await fetch('/api/student-attendance/register', {
            method: 'POST',
            headers,
            body: JSON.stringify(item)
          });
          if (res.ok) {
            syncedCount++;
          } else {
            const errData = await res.json().catch(() => ({}));
            if (res.status >= 400 && res.status < 500) {
              // Drop permanently invalid client payload so it doesn't block queue
              notify('error', `Queued register (${item.attendanceDate}) rejected: ${errData?.error || res.statusText}`);
            } else {
              remaining.push(item);
            }
          }
        } catch {
          remaining.push(item);
        }
      }
      writeOfflineQueue(remaining);
      setOfflineQueue(remaining);
      if (syncedCount > 0) {
        notify('success', `Synced ${syncedCount} offline attendance register submission(s).`);
      }
    } finally {
      setSyncingQueue(false);
    }
  }, []);

  useEffect(() => {
    if (isOnline && offlineQueue.length > 0) {
      syncOfflineQueue();
    }
  }, [isOnline, offlineQueue.length, syncOfflineQueue]);

  // Load Attendance Context (RBAC Scope, Schools, Classes, Calendars)
  const loadContext = useCallback(async () => {
    setLoadingContext(true);
    setContextError('');
    try {
      const headers = await getAuthHeaders(false);
      const res = await fetch('/api/student-attendance/context', { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setContextError(data?.error || 'Unable to load attendance workspace permissions.');
        return;
      }

      const loadedScope: AttendanceUserScope = data.scope;
      setScope(loadedScope);
      setCalendars(Array.isArray(data.calendars) ? data.calendars : []);
      setPermissionsMap(data.permissionsMap || {});
      setAvailablePermissions(Array.isArray(data.availablePermissions) ? data.availablePermissions : []);
      setStaffAndAdmins(Array.isArray(data.staffAndAdmins) ? data.staffAndAdmins : []);
      if (data.defaultSession) setAcademicSession(data.defaultSession);
      if (data.todayDate) {
        setAttendanceDate(data.todayDate);
        setMonthFilter(String(data.todayDate).slice(0, 7));
      }

      const firstSchool = loadedScope.allowedSchools[0]?.id || '';
      setSchoolId((prev) => (prev && loadedScope.allowedSchools.some((s) => s.id === prev) ? prev : firstSchool));
    } catch {
      setContextError('Network error loading student attendance context.');
    } finally {
      setLoadingContext(false);
    }
  }, []);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const classesForSchool = useMemo(() => {
    if (!scope) return [];
    return scope.allowedClasses.filter((c) => !schoolId || c.schoolId === schoolId);
  }, [scope, schoolId]);

  useEffect(() => {
    if (classesForSchool.length === 0) {
      setClassId('');
      return;
    }
    if (!classId || !classesForSchool.some((c) => c.id === classId || c.name === classId)) {
      setClassId(classesForSchool[0].id);
    }
  }, [classesForSchool, classId]);

  const selectedSchoolObj = useMemo(
    () => scope?.allowedSchools.find((s) => s.id === schoolId) || null,
    [scope, schoolId]
  );

  const selectedClassObj = useMemo(
    () => classesForSchool.find((c) => c.id === classId || c.name === classId) || null,
    [classesForSchool, classId]
  );

  // Load Daily Register
  const loadDailyRegister = useCallback(async () => {
    if (!schoolId || !classId || !attendanceDate) return;
    setLoadingRegister(true);
    try {
      const headers = await getAuthHeaders(false);
      const params = new URLSearchParams({
        schoolId,
        classId,
        academicSession,
        term,
        date: attendanceDate
      });
      const res = await fetch(`/api/student-attendance/register?${params.toString()}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        notify('error', data?.error || 'Failed to load class register.');
        setRows([]);
        return;
      }

      setRegisterSession(data.session || null);
      setRegisterNotes(data.session?.notes || '');
      setDayStatus(data.dayStatus || { isSchoolDay: true });
      if (data.calendar) setActiveCalendar(data.calendar);
      const loadedRows: DailyRegisterRowState[] = Array.isArray(data.rows) ? data.rows : [];
      setRows(loadedRows);
      const origMap: Record<string, StudentAttendanceStatus | null> = {};
      for (const r of loadedRows) {
        origMap[r.studentId] = r.status;
      }
      setOriginalMarks(origMap);
      setCorrectionReason('');
    } catch {
      notify('error', 'Unable to fetch daily attendance register.');
    } finally {
      setLoadingRegister(false);
    }
  }, [schoolId, classId, academicSession, term, attendanceDate]);

  useEffect(() => {
    if (subTab === 'daily' && schoolId && classId) {
      loadDailyRegister();
    }
  }, [subTab, schoolId, classId, academicSession, term, attendanceDate, loadDailyRegister]);

  // Load Analytics, Paper Matrix, Dashboard Stats & Audit Logs
  const loadAnalyticsAndLogs = useCallback(async () => {
    if (!schoolId) return;
    setLoadingAnalytics(true);
    try {
      const headers = await getAuthHeaders(false);
      const params = new URLSearchParams({
        schoolId,
        academicSession,
        term,
        month: monthFilter,
        date: attendanceDate
      });
      if (classId) params.set('classId', classId);

      const [analyticsRes, auditRes] = await Promise.all([
        fetch(`/api/student-attendance/analytics?${params.toString()}`, { headers }),
        fetch(`/api/student-attendance/audit-logs?schoolId=${encodeURIComponent(schoolId)}${classId ? `&classId=${encodeURIComponent(classId)}` : ''}`, { headers })
      ]);

      const analyticsData = await analyticsRes.json().catch(() => ({}));
      if (analyticsRes.ok && analyticsData?.success) {
        if (analyticsData.calendar) setActiveCalendar(analyticsData.calendar);
        setStudentSummaries(Array.isArray(analyticsData.studentSummaries) ? analyticsData.studentSummaries : []);
        setClassSummary(analyticsData.classSummary || null);
        setPaperMatrix(analyticsData.paperMatrix || null);
        setWeeklySummaries(Array.isArray(analyticsData.weeklySummaries) ? analyticsData.weeklySummaries : []);
        setDashboardStats(analyticsData.dashboardStats || null);
      }

      const auditData = await auditRes.json().catch(() => ({}));
      if (auditRes.ok && auditData?.success) {
        setAuditLogs(Array.isArray(auditData.logs) ? auditData.logs : []);
      }
    } catch {
      notify('error', 'Failed to refresh attendance analytics.');
    } finally {
      setLoadingAnalytics(false);
    }
  }, [schoolId, classId, academicSession, term, monthFilter, attendanceDate]);

  useEffect(() => {
    if (subTab !== 'daily' && schoolId) {
      loadAnalyticsAndLogs();
    }
  }, [subTab, schoolId, classId, academicSession, term, monthFilter, attendanceDate, loadAnalyticsAndLogs]);

  const userPerms = scope?.permissions || [];
  const canCreate = userPerms.includes('create');
  const canEdit = userPerms.includes('edit') || userPerms.includes('approve');
  const canDelete = userPerms.includes('delete');
  const canExport = userPerms.includes('export');
  const canConfigure = userPerms.includes('configure');

  const isModifyingSubmitted = Boolean(registerSession);
  const canWriteCurrentRegister = isModifyingSubmitted ? canEdit : canCreate;

  const hasChangedSubmittedMarks = useMemo(() => {
    if (!registerSession) return false;
    return rows.some((r) => originalMarks[r.studentId] !== null && originalMarks[r.studentId] !== r.status);
  }, [registerSession, rows, originalMarks]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.studentName.toLowerCase().includes(q) ||
        r.studentRegNumber.toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  const dailyCounts = useMemo(() => {
    let P = 0;
    let A = 0;
    let L = 0;
    let E = 0;
    let unmarked = 0;
    for (const r of rows) {
      if (r.status === 'P') P++;
      else if (r.status === 'A') A++;
      else if (r.status === 'L') L++;
      else if (r.status === 'E') E++;
      else unmarked++;
    }
    return { P, A, L, E, unmarked, total: rows.length };
  }, [rows]);

  const handleMarkAllPresent = () => {
    if (!canWriteCurrentRegister) return;
    setRows((prev) => prev.map((r) => ({ ...r, status: 'P' })));
  };

  const handleStatusChange = (stuId: string, status: StudentAttendanceStatus) => {
    if (!canWriteCurrentRegister) return;
    setRows((prev) => prev.map((r) => (r.studentId === stuId ? { ...r, status } : r)));
  };

  const handleRemarksChange = (stuId: string, remarks: string) => {
    if (!canWriteCurrentRegister) return;
    setRows((prev) => prev.map((r) => (r.studentId === stuId ? { ...r, remarks } : r)));
  };

  const handleSubmitRegister = async () => {
    if (!schoolId || !classId || !attendanceDate) return;
    if (rows.length === 0) {
      notify('error', 'No enrolled students found to submit.');
      return;
    }
    const unmarked = rows.filter((r) => !r.status);
    if (unmarked.length > 0) {
      notify('error', `Please mark attendance for all ${unmarked.length} unmarked student(s), or click "Mark All Present" first.`);
      return;
    }
    if (hasChangedSubmittedMarks && !correctionReason.trim()) {
      notify('error', 'Please enter a correction reason because you modified previously submitted marks.');
      return;
    }

    const payload: OfflineQueuedMutation = {
      clientMutationId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      schoolId,
      classId,
      academicSession,
      term,
      attendanceDate,
      entries: rows.map((r) => ({
        studentId: r.studentId,
        status: r.status as StudentAttendanceStatus,
        remarks: r.remarks || ''
      })),
      correctionReason: correctionReason.trim(),
      notes: registerNotes.trim(),
      queuedAt: new Date().toISOString()
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const nextQueue = [...offlineQueue, payload];
      writeOfflineQueue(nextQueue);
      setOfflineQueue(nextQueue);
      notify('info', 'Offline mode detected: Attendance register queued locally and will auto-sync on reconnect.');
      return;
    }

    setSavingRegister(true);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch('/api/student-attendance/register', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        notify('error', data?.error || 'Failed to submit attendance register.');
        return;
      }
      notify(
        'success',
        data.auditLogsCreated > 0
          ? `Register updated with ${data.auditLogsCreated} audited correction(s).`
          : 'Attendance register submitted successfully.'
      );
      await loadDailyRegister();
    } catch {
      const nextQueue = [...offlineQueue, payload];
      writeOfflineQueue(nextQueue);
      setOfflineQueue(nextQueue);
      notify('info', 'Network connection lost: Saved submission to offline sync queue.');
    } finally {
      setSavingRegister(false);
    }
  };

  const handleConfirmDeleteSession = async () => {
    if (!deleteConfirmModal) return;
    setDeleteConfirmModal((prev) => (prev ? { ...prev, submitting: true } : null));
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/student-attendance/session/${encodeURIComponent(deleteConfirmModal.sessionId)}`, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ reason: deleteConfirmModal.reason.trim() || 'Register reset by authorized administrator' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        notify('error', data?.error || 'Unable to reset register session.');
        setDeleteConfirmModal((prev) => (prev ? { ...prev, submitting: false } : null));
        return;
      }
      setDeleteConfirmModal(null);
      notify('success', 'Submitted register reset and audit-logged.');
      await loadDailyRegister();
    } catch {
      notify('error', 'Network error resetting register.');
      setDeleteConfirmModal((prev) => (prev ? { ...prev, submitting: false } : null));
    }
  };

  const handleSubmitCellCorrection = async () => {
    if (!cellCorrectionModal || !schoolId || !classId) return;
    if (!cellCorrectionModal.reason.trim()) {
      notify('error', 'A correction reason is required.');
      return;
    }
    setCellCorrectionModal((prev) => (prev ? { ...prev, submitting: true } : null));
    try {
      const headers = await getAuthHeaders(true);
      // Use POST /register with single student or fetch record ID from date register
      const regRes = await fetch(
        `/api/student-attendance/register?${new URLSearchParams({
          schoolId,
          classId,
          academicSession,
          term,
          date: cellCorrectionModal.date
        }).toString()}`,
        { headers: await getAuthHeaders(false) }
      );
      const regData = await regRes.json().catch(() => ({}));
      const matchedRow = Array.isArray(regData?.rows)
        ? regData.rows.find((r: any) => r.studentId === cellCorrectionModal.studentId)
        : null;

      if (!matchedRow?.recordId) {
        notify('error', 'Saved record ID could not be located for that date.');
        setCellCorrectionModal((prev) => (prev ? { ...prev, submitting: false } : null));
        return;
      }

      const patchRes = await fetch(`/api/student-attendance/record/${encodeURIComponent(matchedRow.recordId)}/correct`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          status: cellCorrectionModal.nextStatus,
          reason: cellCorrectionModal.reason.trim()
        })
      });
      const patchData = await patchRes.json().catch(() => ({}));
      if (!patchRes.ok || !patchData?.success) {
        notify('error', patchData?.error || 'Unable to correct mark.');
        setCellCorrectionModal((prev) => (prev ? { ...prev, submitting: false } : null));
        return;
      }
      setCellCorrectionModal(null);
      notify('success', `Updated ${cellCorrectionModal.studentName} (${cellCorrectionModal.date}) and logged audit entry.`);
      await loadAnalyticsAndLogs();
    } catch {
      notify('error', 'Network error updating mark.');
      setCellCorrectionModal((prev) => (prev ? { ...prev, submitting: false } : null));
    }
  };

  const handleFetchIndividualRecords = async (stuId: string): Promise<StudentAttendanceRecord[]> => {
    try {
      const headers = await getAuthHeaders(false);
      const params = new URLSearchParams({
        schoolId,
        academicSession,
        term,
        studentId: stuId
      });
      if (classId) params.set('classId', classId);
      const res = await fetch(`/api/student-attendance/analytics?${params.toString()}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.individualRecords)) {
        return data.individualRecords;
      }
    } catch {
      // Ignore error
    }
    return [];
  };

  const handleSaveCalendar = async (updated: SchoolAcademicCalendar) => {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/student-attendance/calendar', {
      method: 'PUT',
      headers,
      body: JSON.stringify(updated)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      notify('error', data?.error || 'Failed to save calendar settings.');
      return;
    }
    setActiveCalendar(data.calendar);
    setCalendars((prev) => {
      const filtered = prev.filter((c) => c.id !== data.calendar.id);
      return [...filtered, data.calendar];
    });
    notify('success', 'Academic calendar & holiday exclusions saved.');
  };

  const handleSavePermissions = async (updated: Record<string, AttendancePermission[]>) => {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/student-attendance/permissions', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ permissions: updated })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      notify('error', data?.error || 'Failed to update RBAC permissions.');
      return;
    }
    setPermissionsMap(data.permissions || updated);
    notify('success', 'Attendance RBAC permission overrides saved.');
  };

  const exportMeta: AttendanceExportMetadata = {
    schoolName: selectedSchoolObj?.name || 'Tony Gists Smart Test Hub',
    schoolLogo: selectedSchoolObj?.logo || '',
    academicSession,
    term,
    className: selectedClassObj?.name || classId || 'All Classes',
    teacherName: registerSession?.markedByName || scope?.name || currentUser?.name || 'Class Teacher',
    reportTitle: 'Digital Student Attendance Register'
  };

  const effectiveCalendar =
    activeCalendar ||
    calendars.find((c) => c.schoolId === schoolId && c.academicSession === academicSession && c.term === term) ||
    buildDefaultCalendar(schoolId || 'default', academicSession, term, selectedSchoolObj?.name || '');

  if (loadingContext) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
        Loading Digital Student Attendance Register...
      </div>
    );
  }

  if (contextError || !scope) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm text-red-700 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">Unable to initialize Attendance Register</div>
          <div className="mt-1">{contextError || 'Missing scope permissions.'}</div>
        </div>
      </div>
    );
  }

  if (scope.allowedSchools.length === 0 || scope.allowedClasses.length === 0) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-sm text-amber-800 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">No Assigned School or Class Scope Found</div>
          <div className="mt-1">
            {mode === 'teacher'
              ? 'Your staff profile does not have any assigned school or classes yet. Ask an administrator to assign your school and classes in Staff Management.'
              : 'Create at least one school and enroll students into a class to open the digital attendance register.'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Offline / Pending Sync Banner */}
      {(!isOnline || offlineQueue.length > 0) && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2 font-medium">
            <WifiOff className="w-4 h-4 shrink-0" />
            {!isOnline
              ? `You are offline. ${offlineQueue.length} register submission(s) queued safely on this device.`
              : `${offlineQueue.length} queued offline attendance submission(s) ready to sync.`}
          </div>
          {isOnline && offlineQueue.length > 0 && (
            <button
              type="button"
              onClick={syncOfflineQueue}
              disabled={syncingQueue}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold hover:bg-amber-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
              {syncingQueue ? 'Syncing...' : 'Sync Now'}
            </button>
          )}
        </div>
      )}

      {/* Feedback Toast */}
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="p-0.5 hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Selector Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Digital Student Attendance Register</h2>
            <p className="text-xs text-slate-500">
              Traditional school register workflow with automatic calculations, audit history, and landscape PDF/Excel printing.
            </p>
          </div>
          <div className="text-xs text-slate-500">
            Role Scope:{' '}
            <strong className="text-slate-800">
              {scope.isSuperAdmin ? 'Super Admin' : scope.isSchoolAdmin ? 'School Admin' : 'Class Teacher'}
            </strong>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">School</label>
            <select
              value={schoolId}
              disabled={!scope.hasUnrestrictedSchools && scope.allowedSchools.length <= 1}
              onChange={(e) => setSchoolId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 disabled:bg-slate-100"
            >
              {scope.allowedSchools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Class</label>
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
            >
              {classesForSchool.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Academic Session
            </label>
            <input
              type="text"
              value={academicSession}
              onChange={(e) => setAcademicSession(e.target.value)}
              placeholder="2025/2026"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Term</label>
            <select
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
            >
              {ACADEMIC_TERMS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
          {(
            [
              { id: 'daily', label: 'Daily Register', icon: ClipboardCheck, visible: true },
              { id: 'paper', label: 'Paper Register (1–31)', icon: BookOpen, visible: true },
              { id: 'reports', label: 'Reports & Analytics', icon: BarChart3, visible: true },
              { id: 'dashboard', label: 'School Dashboard & Audit', icon: LayoutDashboard, visible: true },
              { id: 'settings', label: 'Calendar & RBAC', icon: Settings, visible: canConfigure }
            ] as Array<{ id: SubTab; label: string; icon: any; visible: boolean }>
          )
            .filter((t) => t.visible)
            .map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
        </div>
      </div>

      {/* TAB 1: DAILY REGISTER */}
      {subTab === 'daily' && (
        <div className="space-y-4">
          {/* Date + Controls Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                  Attendance Date
                </label>
                <input
                  type="date"
                  max={getTodayDateIso()}
                  value={attendanceDate}
                  onChange={(e) => setAttendanceDate(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 font-mono"
                />
              </div>

              <div className="relative min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter enrolled students..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canWriteCurrentRegister && rows.length > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllPresent}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark All Present
                </button>
              )}

              {canExport && rows.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => printDailyRegister(exportMeta, attendanceDate, rows)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDailyRegisterPdf(exportMeta, attendanceDate, rows)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                  >
                    <FileDown className="w-3.5 h-3.5 text-red-600" />
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDailyRegisterExcel(exportMeta, attendanceDate, rows)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    Excel
                  </button>
                </>
              )}

              {canDelete && registerSession && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteConfirmModal({
                      sessionId: registerSession.id,
                      reason: '',
                      submitting: false
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Reset Day
                </button>
              )}
            </div>
          </div>

          {/* School Day Banner + Stats */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-5">
              {dayStatus.isSchoolDay ? (
                <div className="h-full bg-emerald-50/70 border border-emerald-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <div>
                    <div className="font-bold">Valid School Day ({attendanceDate})</div>
                    <div className="text-[11px]">
                      {registerSession
                        ? `Submitted by ${registerSession.markedByName} · Last updated ${new Date(registerSession.updatedAt).toLocaleString()}`
                        : 'Register not yet submitted for this class and date.'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="h-full bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <div>
                    <div className="font-bold">Non-School Day: {dayStatus.reason || 'Excluded Date'}</div>
                    <div className="text-[11px]">
                      Excluded automatically from countable school days in attendance calculations.
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-7 grid grid-cols-5 gap-2">
              <div className="bg-white border border-slate-200 rounded-xl p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Enrolled</div>
                <div className="text-base font-bold text-slate-900 font-mono tabular-nums">{dailyCounts.total}</div>
              </div>
              <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-emerald-700">Present</div>
                <div className="text-base font-bold text-emerald-800 font-mono tabular-nums">{dailyCounts.P}</div>
              </div>
              <div className="bg-red-50/60 border border-red-200 rounded-xl p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-red-700">Absent</div>
                <div className="text-base font-bold text-red-800 font-mono tabular-nums">{dailyCounts.A}</div>
              </div>
              <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-amber-700">Late</div>
                <div className="text-base font-bold text-amber-800 font-mono tabular-nums">{dailyCounts.L}</div>
              </div>
              <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-blue-700">Excused</div>
                <div className="text-base font-bold text-blue-800 font-mono tabular-nums">{dailyCounts.E}</div>
              </div>
            </div>
          </div>

          {/* Student List Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingRegister ? (
              <div className="p-10 text-center text-sm text-slate-500">Loading enrolled class roster...</div>
            ) : rows.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No active enrolled students found for <strong>{selectedClassObj?.name || classId}</strong> in{' '}
                <strong>{selectedSchoolObj?.name || schoolId}</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 w-12 text-center">S/N</th>
                      <th className="py-2.5 px-3 w-36">Student ID</th>
                      <th className="py-2.5 px-3">Student Full Name</th>
                      <th className="py-2.5 px-3 text-center">Mark Status</th>
                      <th className="py-2.5 px-3 min-w-[200px]">Remarks (Optional)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRows.map((r) => (
                      <tr key={r.studentId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-500">{r.serialNumber}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{r.studentRegNumber}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{r.studentName}</td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-center gap-1.5">
                            {(
                              [
                                { code: 'P' as const, label: 'P · Present', activeCls: 'bg-emerald-600 text-white border-emerald-700', idleCls: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50' },
                                { code: 'A' as const, label: 'A · Absent', activeCls: 'bg-red-600 text-white border-red-700', idleCls: 'bg-white text-red-700 border-red-200 hover:bg-red-50' },
                                { code: 'L' as const, label: 'L · Late', activeCls: 'bg-amber-600 text-white border-amber-700', idleCls: 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50' },
                                { code: 'E' as const, label: 'E · Excused', activeCls: 'bg-blue-600 text-white border-blue-700', idleCls: 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50' }
                              ]
                            ).map((btn) => {
                              const selected = r.status === btn.code;
                              return (
                                <button
                                  key={btn.code}
                                  type="button"
                                  disabled={!canWriteCurrentRegister}
                                  onClick={() => handleStatusChange(r.studentId, btn.code)}
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors disabled:opacity-60 ${
                                    selected ? btn.activeCls : btn.idleCls
                                  }`}
                                >
                                  {btn.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            disabled={!canWriteCurrentRegister}
                            value={r.remarks}
                            onChange={(e) => handleRemarksChange(r.studentId, e.target.value)}
                            placeholder="Optional note (e.g. Medical excuse)"
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Submit Footer */}
          {rows.length > 0 && canWriteCurrentRegister && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              {hasChangedSubmittedMarks && (
                <div>
                  <label className="block text-xs font-bold text-amber-800 mb-1">
                    Audit Correction Reason Required (Previously submitted marks changed)
                  </label>
                  <input
                    type="text"
                    value={correctionReason}
                    onChange={(e) => setCorrectionReason(e.target.value)}
                    placeholder="Explain why the submitted register is being corrected (recorded in immutable audit log)..."
                    className="w-full px-3 py-2 text-xs border border-amber-300 rounded-lg bg-amber-50/40"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="text"
                  value={registerNotes}
                  onChange={(e) => setRegisterNotes(e.target.value)}
                  placeholder="Optional class register note for the day..."
                  className="flex-1 min-w-[220px] px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50"
                />
                <button
                  type="button"
                  onClick={handleSubmitRegister}
                  disabled={savingRegister}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingRegister
                    ? 'Submitting...'
                    : registerSession
                    ? 'Update & Save Register'
                    : 'Save & Submit Register'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PAPER REGISTER */}
      {subTab === 'paper' && (
        <>
          {loadingAnalytics && !paperMatrix ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Loading monthly paper attendance book...
            </div>
          ) : (
            <PaperRegisterView
              matrix={paperMatrix}
              month={monthFilter}
              onMonthChange={(m) => setMonthFilter(m)}
              canEdit={canEdit}
              canExport={canExport}
              exportMeta={exportMeta}
              onSelectCellForCorrection={({ studentId, studentName, date, currentStatus }) => {
                if (!currentStatus) return;
                setCellCorrectionModal({
                  studentId,
                  studentName,
                  date,
                  currentStatus,
                  nextStatus: currentStatus === 'P' ? 'A' : 'P',
                  reason: '',
                  submitting: false
                });
              }}
            />
          )}
        </>
      )}

      {/* TAB 3: REPORTS & ANALYTICS */}
      {subTab === 'reports' && (
        <ReportsAnalyticsView
          studentSummaries={studentSummaries}
          classSummary={classSummary}
          weeklySummaries={weeklySummaries}
          lowThreshold={effectiveCalendar.lowAttendanceThreshold}
          canExport={canExport}
          exportMeta={exportMeta}
          onFetchIndividualRecords={handleFetchIndividualRecords}
        />
      )}

      {/* TAB 4: SCHOOL DASHBOARD & AUDIT LOGS */}
      {subTab === 'dashboard' && (
        <SchoolDashboardAuditView
          stats={dashboardStats}
          auditLogs={auditLogs}
          onRefreshAuditLogs={loadAnalyticsAndLogs}
        />
      )}

      {/* TAB 5: CALENDAR & RBAC SETTINGS */}
      {subTab === 'settings' && canConfigure && (
        <CalendarRbacSettingsView
          calendar={effectiveCalendar}
          staffAndAdmins={staffAndAdmins}
          permissionsMap={permissionsMap}
          availablePermissions={availablePermissions}
          onSaveCalendar={handleSaveCalendar}
          onSavePermissions={handleSavePermissions}
        />
      )}

      {/* MODAL: SINGLE CELL AUDIT CORRECTION */}
      {cellCorrectionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Correct Submitted Attendance Mark</h4>
                <p className="text-xs text-slate-500">
                  {cellCorrectionModal.studentName} · {cellCorrectionModal.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCellCorrectionModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="text-xs text-slate-600">
                Current Status: <strong className="font-mono text-slate-900">{cellCorrectionModal.currentStatus}</strong>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">New Status</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['P', 'A', 'L', 'E'] as StudentAttendanceStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setCellCorrectionModal((prev) => (prev ? { ...prev, nextStatus: st } : null))}
                      className={`py-2 rounded-lg border text-xs font-bold ${
                        cellCorrectionModal.nextStatus === st
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Correction Reason (Mandatory)</label>
                <textarea
                  rows={3}
                  value={cellCorrectionModal.reason}
                  onChange={(e) => setCellCorrectionModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))}
                  placeholder="State the reason for modifying this record..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCellCorrectionModal(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={cellCorrectionModal.submitting}
                onClick={handleSubmitCellCorrection}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
              >
                {cellCorrectionModal.submitting ? 'Saving...' : 'Apply Audited Correction'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE / RESET REGISTER CONFIRMATION */}
      {deleteConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="w-5 h-5" />
              <h4 className="text-sm font-bold">Confirm Register Reset</h4>
            </div>
            <p className="text-xs text-slate-600">
              This will delete all saved attendance marks for <strong>{selectedClassObj?.name || classId}</strong> on{' '}
              <strong className="font-mono">{attendanceDate}</strong> and write deletion entries to the audit log.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason for Reset</label>
              <input
                type="text"
                value={deleteConfirmModal.reason}
                onChange={(e) => setDeleteConfirmModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))}
                placeholder="e.g. Marked under wrong date"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteConfirmModal(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmModal.submitting}
                onClick={handleConfirmDeleteSession}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
              >
                {deleteConfirmModal.submitting ? 'Resetting...' : 'Reset Register'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentAttendanceRegisterModule;
