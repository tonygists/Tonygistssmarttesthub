import type {
  AttendancePeriodBreakdown,
  AttendancePermission,
  CalendarHolidayEntry,
  ClassAttendanceSummary,
  PaperRegisterMatrix,
  PaperRegisterRow,
  SchoolAcademicCalendar,
  SchoolAttendanceDashboardStats,
  StudentAttendanceRecord,
  StudentAttendanceSession,
  StudentAttendanceStatus,
  StudentAttendanceSummary
} from '../types';

export const ALL_ATTENDANCE_PERMISSIONS: AttendancePermission[] = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
  'configure'
];

export const DEFAULT_TEACHER_ATTENDANCE_PERMISSIONS: AttendancePermission[] = [
  'view',
  'create',
  'edit',
  'export'
];

export const DEFAULT_SCHOOL_ADMIN_ATTENDANCE_PERMISSIONS: AttendancePermission[] = [
  'view',
  'create',
  'edit',
  'approve',
  'export',
  'configure'
];

export const ACADEMIC_TERMS = ['First Term', 'Second Term', 'Third Term'] as const;

export const ATTENDANCE_STATUS_META: Record<
  StudentAttendanceStatus,
  { code: StudentAttendanceStatus; label: string; short: string; colorName: 'green' | 'red' | 'orange' | 'blue' }
> = {
  P: { code: 'P', label: 'Present', short: 'Present', colorName: 'green' },
  A: { code: 'A', label: 'Absent', short: 'Absent', colorName: 'red' },
  L: { code: 'L', label: 'Late', short: 'Late', colorName: 'orange' },
  E: { code: 'E', label: 'Excused', short: 'Excused', colorName: 'blue' }
};

export function getTodayDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getDefaultAcademicSession(now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  return month >= 9 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

export function normalizeClassToken(raw: unknown): string {
  const upper = String(raw || '').trim().toUpperCase();
  if (!upper) return '';
  const compact = upper.replace(/[^A-Z0-9]/g, '');
  if (compact === 'JSS1' || compact === 'JS1') return 'JSS1';
  if (compact === 'JSS2' || compact === 'JS2') return 'JSS2';
  if (compact === 'JSS3' || compact === 'JS3') return 'JSS3';
  if (compact === 'SSS1' || compact === 'SS1') return 'SS1';
  if (compact === 'SSS2' || compact === 'SS2') return 'SS2';
  if (compact === 'SSS3' || compact === 'SS3') return 'SS3';
  if (/\bJSS\s*1\b/.test(upper)) return 'JSS1';
  if (/\bJSS\s*2\b/.test(upper)) return 'JSS2';
  if (/\bJSS\s*3\b/.test(upper)) return 'JSS3';
  if (/\bSSS?\s*1\b/.test(upper)) return 'SS1';
  if (/\bSSS?\s*2\b/.test(upper)) return 'SS2';
  if (/\bSSS?\s*3\b/.test(upper)) return 'SS3';
  return compact;
}

export function isValidIsoDate(dateStr: unknown): boolean {
  const s = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function getUtcDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function getWeekdayShort(dateStr: string): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return names[getUtcDayOfWeek(dateStr)] || '';
}

export function getDaysInMonth(yearMonth: string): number {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return 30;
  const [y, m] = yearMonth.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function formatMonthLabel(yearMonth: string): string {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return yearMonth;
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function getWeekStartIso(dateStr: string): string {
  if (!isValidIsoDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

export function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildDefaultCalendar(
  schoolId: string,
  academicSession: string,
  term: string,
  schoolName = ''
): SchoolAcademicCalendar {
  return {
    id: `cal_${schoolId || 'default'}_${academicSession.replace(/[^a-zA-Z0-9]/g, '')}_${term.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`,
    schoolId: schoolId || 'default',
    schoolName,
    academicSession,
    term,
    openingDate: '',
    closingDate: '',
    weekendDays: [0, 6],
    publicHolidays: [],
    schoolHolidays: [],
    specialNonSchoolDays: [],
    allowStudentView: true,
    lowAttendanceThreshold: 75
  };
}

export function checkSchoolDayStatus(
  dateStr: string,
  calendar?: Partial<SchoolAcademicCalendar> | null,
  todayStr: string = getTodayDateIso()
): { isSchoolDay: boolean; reason?: string } {
  if (!isValidIsoDate(dateStr)) {
    return { isSchoolDay: false, reason: 'Invalid date' };
  }
  if (dateStr > todayStr) {
    return { isSchoolDay: false, reason: 'Future date' };
  }

  const weekendDays = Array.isArray(calendar?.weekendDays) && calendar.weekendDays.length > 0
    ? calendar.weekendDays
    : [0, 6];
  const dow = getUtcDayOfWeek(dateStr);
  if (weekendDays.includes(dow)) {
    return { isSchoolDay: false, reason: `Weekend (${getWeekdayShort(dateStr)})` };
  }

  const findHoliday = (entries: CalendarHolidayEntry[] | undefined, prefix: string) => {
    if (!Array.isArray(entries)) return null;
    const match = entries.find((h) => h && h.date === dateStr);
    return match ? `${prefix}${match.name ? `: ${match.name}` : ''}` : null;
  };

  const pub = findHoliday(calendar?.publicHolidays, 'Public Holiday');
  if (pub) return { isSchoolDay: false, reason: pub };

  const sch = findHoliday(calendar?.schoolHolidays, 'School Holiday');
  if (sch) return { isSchoolDay: false, reason: sch };

  const spc = findHoliday(calendar?.specialNonSchoolDays, 'Non-School Day');
  if (spc) return { isSchoolDay: false, reason: spc };

  if (calendar?.openingDate && isValidIsoDate(calendar.openingDate) && dateStr < calendar.openingDate) {
    return { isSchoolDay: false, reason: `Before Term Opening (${calendar.openingDate})` };
  }
  if (calendar?.closingDate && isValidIsoDate(calendar.closingDate) && dateStr > calendar.closingDate) {
    return { isSchoolDay: false, reason: `After Term Closing (${calendar.closingDate})` };
  }

  return { isSchoolDay: true };
}

export function computeAttendanceMetrics(counts: {
  present: number;
  absent: number;
  late: number;
  excused: number;
}): {
  actualSchoolDays: number;
  countableSchoolDays: number;
  attendanceDays: number;
  attendancePercentage: number | null;
  absencePercentage: number | null;
} {
  const present = Math.max(0, Math.floor(counts.present || 0));
  const absent = Math.max(0, Math.floor(counts.absent || 0));
  const late = Math.max(0, Math.floor(counts.late || 0));
  const excused = Math.max(0, Math.floor(counts.excused || 0));

  const actualSchoolDays = present + absent + late + excused;
  const attendanceDays = present + late;
  const countableSchoolDays = Math.max(0, actualSchoolDays - excused);

  if (countableSchoolDays === 0) {
    return {
      actualSchoolDays,
      countableSchoolDays: 0,
      attendanceDays,
      attendancePercentage: null,
      absencePercentage: null
    };
  }

  const attendancePercentage = round2((attendanceDays / countableSchoolDays) * 100);
  const absencePercentage = round2((absent / countableSchoolDays) * 100);

  return {
    actualSchoolDays,
    countableSchoolDays,
    attendanceDays,
    attendancePercentage,
    absencePercentage
  };
}

export interface AttendanceStudentInput {
  id: string;
  studentId?: string;
  regNumber?: string;
  fullName: string;
  email?: string;
  schoolId?: string;
  level?: string;
  classLevel?: string;
  enrolledDate?: string;
  createdAt?: string;
}

function getEffectiveStudentEnrolledDate(
  student: AttendanceStudentInput,
  calendar?: Partial<SchoolAcademicCalendar> | null
): string {
  const explicit = student.enrolledDate ? String(student.enrolledDate).slice(0, 10) : '';
  if (isValidIsoDate(explicit)) return explicit;
  const created = student.createdAt ? String(student.createdAt).slice(0, 10) : '';
  if (isValidIsoDate(created)) return created;
  if (calendar?.openingDate && isValidIsoDate(calendar.openingDate)) return calendar.openingDate;
  return '';
}

function getRecordFilterMatch(
  record: StudentAttendanceRecord,
  options: {
    startDate?: string;
    endDate?: string;
    academicSession?: string;
    term?: string;
    todayStr: string;
    calendarMap?: Map<string, SchoolAcademicCalendar>;
    defaultCalendar?: Partial<SchoolAcademicCalendar> | null;
  }
): boolean {
  const d = record.attendanceDate;
  if (!isValidIsoDate(d) || d > options.todayStr) return false;
  if (options.startDate && d < options.startDate) return false;
  if (options.endDate && d > options.endDate) return false;
  if (options.academicSession && record.academicSession !== options.academicSession) return false;
  if (options.term && record.term !== options.term) return false;

  const calKey = `${record.schoolId}::${record.academicSession}::${record.term}`;
  const cal = options.calendarMap?.get(calKey) || options.defaultCalendar || null;
  const dayCheck = checkSchoolDayStatus(d, cal, options.todayStr);
  return dayCheck.isSchoolDay;
}

export function buildStudentAttendanceSummaries(params: {
  students: AttendanceStudentInput[];
  records: StudentAttendanceRecord[];
  allRecordsForAnnual?: StudentAttendanceRecord[];
  sessions: StudentAttendanceSession[];
  schoolId: string;
  classId: string;
  className: string;
  academicSession?: string;
  term?: string;
  startDate?: string;
  endDate?: string;
  calendar?: Partial<SchoolAcademicCalendar> | null;
  calendarMap?: Map<string, SchoolAcademicCalendar>;
  todayStr?: string;
}): StudentAttendanceSummary[] {
  const todayStr = params.todayStr || getTodayDateIso();
  const validRecords = params.records.filter((r) =>
    getRecordFilterMatch(r, {
      startDate: params.startDate,
      endDate: params.endDate,
      academicSession: params.academicSession,
      term: params.term,
      todayStr,
      calendarMap: params.calendarMap,
      defaultCalendar: params.calendar
    })
  );

  const annualSourceRecords = (params.allRecordsForAnnual || params.records).filter((r) =>
    getRecordFilterMatch(r, {
      academicSession: params.academicSession,
      todayStr,
      calendarMap: params.calendarMap,
      defaultCalendar: params.calendar
    })
  );

  // Deduplicate by studentId + attendanceDate (keep latest updated record if any duplicate exists in memory)
  const recordsByStudent = new Map<string, Map<string, StudentAttendanceRecord>>();
  for (const rec of validRecords) {
    let byDate = recordsByStudent.get(rec.studentId);
    if (!byDate) {
      byDate = new Map();
      recordsByStudent.set(rec.studentId, byDate);
    }
    const existing = byDate.get(rec.attendanceDate);
    if (!existing || (rec.updatedAt || '') >= (existing.updatedAt || '')) {
      byDate.set(rec.attendanceDate, rec);
    }
  }

  const annualByStudent = new Map<string, Map<string, StudentAttendanceRecord>>();
  for (const rec of annualSourceRecords) {
    let byDate = annualByStudent.get(rec.studentId);
    if (!byDate) {
      byDate = new Map();
      annualByStudent.set(rec.studentId, byDate);
    }
    const existing = byDate.get(rec.attendanceDate);
    if (!existing || (rec.updatedAt || '') >= (existing.updatedAt || '')) {
      byDate.set(rec.attendanceDate, rec);
    }
  }

  // Sort students alphabetically by name for consistent traditional roll order
  const sortedStudents = [...params.students].sort((a, b) =>
    String(a.fullName || '').localeCompare(String(b.fullName || ''))
  );

  return sortedStudents.map((stu) => {
    const enrolledDate = getEffectiveStudentEnrolledDate(stu, params.calendar);
    const hasExplicitEnrolled = Boolean(stu.enrolledDate && isValidIsoDate(stu.enrolledDate.slice(0, 10)));
    const studentMap = recordsByStudent.get(stu.id) || new Map<string, StudentAttendanceRecord>();
    const annualMap = annualByStudent.get(stu.id) || new Map<string, StudentAttendanceRecord>();

    const filterEnrolled = (dateStr: string) => {
      if (hasExplicitEnrolled && dateStr < enrolledDate) return false;
      return true;
    };

    let presentCount = 0;
    let absentCount = 0;
    let lateCount = 0;
    let excusedCount = 0;

    const monthlyBuckets = new Map<string, { present: number; absent: number; late: number; excused: number }>();

    for (const [dateStr, rec] of studentMap.entries()) {
      if (!filterEnrolled(dateStr)) continue;
      const mKey = dateStr.slice(0, 7);
      const bucket = monthlyBuckets.get(mKey) || { present: 0, absent: 0, late: 0, excused: 0 };
      if (rec.status === 'P') {
        presentCount++;
        bucket.present++;
      } else if (rec.status === 'A') {
        absentCount++;
        bucket.absent++;
      } else if (rec.status === 'L') {
        lateCount++;
        bucket.late++;
      } else if (rec.status === 'E') {
        excusedCount++;
        bucket.excused++;
      }
      monthlyBuckets.set(mKey, bucket);
    }

    const overallMetrics = computeAttendanceMetrics({
      present: presentCount,
      absent: absentCount,
      late: lateCount,
      excused: excusedCount
    });

    const monthlyBreakdown: AttendancePeriodBreakdown[] = Array.from(monthlyBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mKey, b]) => {
        const mMetrics = computeAttendanceMetrics(b);
        return {
          periodKey: mKey,
          label: formatMonthLabel(mKey),
          present: b.present,
          absent: b.absent,
          late: b.late,
          excused: b.excused,
          ...mMetrics
        };
      });

    // Term & Annual breakdown across annualMap
    const termBuckets = new Map<string, { present: number; absent: number; late: number; excused: number }>();
    let annPresent = 0;
    let annAbsent = 0;
    let annLate = 0;
    let annExcused = 0;

    for (const [dateStr, rec] of annualMap.entries()) {
      if (!filterEnrolled(dateStr)) continue;
      const tKey = rec.term || 'First Term';
      const bucket = termBuckets.get(tKey) || { present: 0, absent: 0, late: 0, excused: 0 };
      if (rec.status === 'P') {
        annPresent++;
        bucket.present++;
      } else if (rec.status === 'A') {
        annAbsent++;
        bucket.absent++;
      } else if (rec.status === 'L') {
        annLate++;
        bucket.late++;
      } else if (rec.status === 'E') {
        annExcused++;
        bucket.excused++;
      }
      termBuckets.set(tKey, bucket);
    }

    const termOrder = new Map<string, number>([
      ['First Term', 1],
      ['Second Term', 2],
      ['Third Term', 3]
    ]);
    const termBreakdown: AttendancePeriodBreakdown[] = Array.from(termBuckets.entries())
      .sort(([a], [b]) => (termOrder.get(a) || 99) - (termOrder.get(b) || 99))
      .map(([tKey, b]) => {
        const tMetrics = computeAttendanceMetrics(b);
        return {
          periodKey: tKey,
          label: tKey,
          present: b.present,
          absent: b.absent,
          late: b.late,
          excused: b.excused,
          ...tMetrics
        };
      });

    const annMetrics = computeAttendanceMetrics({
      present: annPresent,
      absent: annAbsent,
      late: annLate,
      excused: annExcused
    });

    return {
      studentId: stu.id,
      studentRegNumber: stu.studentId || stu.regNumber || stu.id,
      studentName: stu.fullName,
      studentEmail: stu.email,
      schoolId: stu.schoolId || params.schoolId,
      classId: params.classId,
      className: params.className,
      enrolledDate,
      presentCount,
      absentCount,
      lateCount,
      excusedCount,
      ...overallMetrics,
      monthlyBreakdown,
      termBreakdown,
      annualSummary: {
        present: annPresent,
        absent: annAbsent,
        late: annLate,
        excused: annExcused,
        ...annMetrics
      }
    };
  });
}

export function buildClassAttendanceSummary(params: {
  studentSummaries: StudentAttendanceSummary[];
  sessions: StudentAttendanceSession[];
  schoolId: string;
  schoolName?: string;
  classId: string;
  className: string;
  academicSession: string;
  term: string;
  lowThreshold?: number;
}): ClassAttendanceSummary {
  const threshold = typeof params.lowThreshold === 'number' && params.lowThreshold > 0 ? params.lowThreshold : 75;
  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;

  for (const s of params.studentSummaries) {
    presentCount += s.presentCount;
    absentCount += s.absentCount;
    lateCount += s.lateCount;
    excusedCount += s.excusedCount;
  }

  const metrics = computeAttendanceMetrics({
    present: presentCount,
    absent: absentCount,
    late: lateCount,
    excused: excusedCount
  });

  const withRate = params.studentSummaries.filter((s) => s.attendancePercentage !== null);
  const highestAttendanceStudents = [...withRate]
    .sort((a, b) => (b.attendancePercentage ?? -1) - (a.attendancePercentage ?? -1) || b.attendanceDays - a.attendanceDays)
    .slice(0, 5);

  const lowAttendanceStudents = [...withRate]
    .filter((s) => (s.attendancePercentage ?? 100) < threshold)
    .sort((a, b) => (a.attendancePercentage ?? 101) - (b.attendancePercentage ?? 101));

  return {
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    classId: params.classId,
    className: params.className,
    academicSession: params.academicSession,
    term: params.term,
    totalEnrolled: params.studentSummaries.length,
    submittedDaysCount: params.sessions.length,
    presentCount,
    absentCount,
    lateCount,
    excusedCount,
    actualSchoolDaysTotal: metrics.actualSchoolDays,
    countableSchoolDaysTotal: metrics.countableSchoolDays,
    attendanceDaysTotal: metrics.attendanceDays,
    attendancePercentage: metrics.attendancePercentage,
    absencePercentage: metrics.absencePercentage,
    highestAttendanceStudents,
    lowAttendanceStudents
  };
}

export function buildPaperRegisterMatrix(params: {
  month: string; // YYYY-MM
  students: AttendanceStudentInput[];
  records: StudentAttendanceRecord[];
  sessions: StudentAttendanceSession[];
  schoolId: string;
  schoolName?: string;
  classId: string;
  className: string;
  academicSession: string;
  term: string;
  calendar?: Partial<SchoolAcademicCalendar> | null;
  todayStr?: string;
}): PaperRegisterMatrix {
  const todayStr = params.todayStr || getTodayDateIso();
  const daysInMonth = getDaysInMonth(params.month);
  const monthStart = `${params.month}-01`;
  const monthEnd = `${params.month}-${String(daysInMonth).padStart(2, '0')}`;

  const submittedDates = new Set<string>();
  for (const sess of params.sessions) {
    if (
      sess.attendanceDate >= monthStart &&
      sess.attendanceDate <= monthEnd &&
      (!params.academicSession || sess.academicSession === params.academicSession) &&
      (!params.term || sess.term === params.term)
    ) {
      submittedDates.add(sess.attendanceDate);
    }
  }

  const dayMeta: PaperRegisterMatrix['dayMeta'] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${params.month}-${String(day).padStart(2, '0')}`;
    const check = checkSchoolDayStatus(date, params.calendar, todayStr);
    dayMeta.push({
      day,
      date,
      weekdayShort: getWeekdayShort(date),
      isValidSchoolDay: check.isSchoolDay,
      excludedReason: check.reason,
      hasSubmittedRegister: submittedDates.has(date)
    });
  }

  const monthRecords = params.records.filter(
    (r) =>
      r.attendanceDate >= monthStart &&
      r.attendanceDate <= monthEnd &&
      (!params.academicSession || r.academicSession === params.academicSession) &&
      (!params.term || r.term === params.term)
  );

  const summaries = buildStudentAttendanceSummaries({
    students: params.students,
    records: monthRecords,
    sessions: params.sessions.filter((s) => s.attendanceDate >= monthStart && s.attendanceDate <= monthEnd),
    schoolId: params.schoolId,
    classId: params.classId,
    className: params.className,
    academicSession: params.academicSession,
    term: params.term,
    startDate: monthStart,
    endDate: monthEnd,
    calendar: params.calendar,
    todayStr
  });

  const recByStudentDay = new Map<string, Map<number, StudentAttendanceRecord>>();
  for (const r of monthRecords) {
    const day = Number(r.attendanceDate.slice(8, 10));
    if (!day) continue;
    const valid = checkSchoolDayStatus(r.attendanceDate, params.calendar, todayStr);
    if (!valid.isSchoolDay) continue;
    let map = recByStudentDay.get(r.studentId);
    if (!map) {
      map = new Map();
      recByStudentDay.set(r.studentId, map);
    }
    map.set(day, r);
  }

  const rows: PaperRegisterRow[] = summaries.map((sum, idx) => {
    const map = recByStudentDay.get(sum.studentId);
    const dailyMarks: Record<number, StudentAttendanceStatus | undefined> = {};
    const dailyRemarks: Record<number, string | undefined> = {};
    for (let day = 1; day <= daysInMonth; day++) {
      const rec = map?.get(day);
      if (rec) {
        dailyMarks[day] = rec.status;
        if (rec.remarks) dailyRemarks[day] = rec.remarks;
      }
    }
    return {
      serialNumber: idx + 1,
      studentId: sum.studentId,
      studentRegNumber: sum.studentRegNumber,
      studentName: sum.studentName,
      dailyMarks,
      dailyRemarks,
      present: sum.presentCount,
      absent: sum.absentCount,
      late: sum.lateCount,
      excused: sum.excusedCount,
      actualSchoolDays: sum.actualSchoolDays,
      countableSchoolDays: sum.countableSchoolDays,
      attendanceDays: sum.attendanceDays,
      attendancePercentage: sum.attendancePercentage,
      absencePercentage: sum.absencePercentage
    };
  });

  const classSummary = buildClassAttendanceSummary({
    studentSummaries: summaries,
    sessions: params.sessions.filter((s) => s.attendanceDate >= monthStart && s.attendanceDate <= monthEnd),
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    classId: params.classId,
    className: params.className,
    academicSession: params.academicSession,
    term: params.term,
    lowThreshold: params.calendar?.lowAttendanceThreshold
  });

  return {
    month: params.month,
    monthLabel: formatMonthLabel(params.month),
    daysInMonth,
    dayMeta,
    rows,
    summary: classSummary
  };
}

export function buildWeeklyAttendanceSummaries(params: {
  students: AttendanceStudentInput[];
  records: StudentAttendanceRecord[];
  sessions: StudentAttendanceSession[];
  schoolId: string;
  schoolName?: string;
  classId: string;
  className: string;
  academicSession: string;
  term: string;
  calendar?: Partial<SchoolAcademicCalendar> | null;
  todayStr?: string;
}): AttendancePeriodBreakdown[] {
  const todayStr = params.todayStr || getTodayDateIso();
  const validRecords = params.records.filter((r) =>
    getRecordFilterMatch(r, {
      academicSession: params.academicSession,
      term: params.term,
      todayStr,
      defaultCalendar: params.calendar
    })
  );

  const buckets = new Map<string, { present: number; absent: number; late: number; excused: number }>();
  for (const r of validRecords) {
    const wkStart = getWeekStartIso(r.attendanceDate);
    const b = buckets.get(wkStart) || { present: 0, absent: 0, late: 0, excused: 0 };
    if (r.status === 'P') b.present++;
    else if (r.status === 'A') b.absent++;
    else if (r.status === 'L') b.late++;
    else if (r.status === 'E') b.excused++;
    buckets.set(wkStart, b);
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([wkStart, b]) => {
      const wkEnd = addDaysIso(wkStart, 6);
      const m = computeAttendanceMetrics(b);
      return {
        periodKey: wkStart,
        label: `Week of ${wkStart} to ${wkEnd}`,
        present: b.present,
        absent: b.absent,
        late: b.late,
        excused: b.excused,
        ...m
      };
    });
}

export function buildSchoolDashboardStats(params: {
  todayDate: string;
  classes: Array<{ id: string; name: string; schoolId: string; schoolName: string; totalEnrolled: number }>;
  sessions: StudentAttendanceSession[];
  records: StudentAttendanceRecord[];
  calendarMap?: Map<string, SchoolAcademicCalendar>;
  academicSession?: string;
  term?: string;
}): SchoolAttendanceDashboardStats {
  const todayDate = isValidIsoDate(params.todayDate) ? params.todayDate : getTodayDateIso();
  const todayReal = getTodayDateIso();

  const submittedMap = new Map<string, StudentAttendanceSession>();
  for (const s of params.sessions) {
    if (
      s.attendanceDate === todayDate &&
      (!params.academicSession || s.academicSession === params.academicSession) &&
      (!params.term || s.term === params.term)
    ) {
      const k = `${s.schoolId}::${normalizeClassToken(s.className || s.classId)}`;
      submittedMap.set(k, s);
    }
  }

  const submittedClasses: SchoolAttendanceDashboardStats['submittedClasses'] = [];
  const pendingClasses: SchoolAttendanceDashboardStats['pendingClasses'] = [];

  for (const cls of params.classes) {
    const k = `${cls.schoolId}::${normalizeClassToken(cls.name || cls.id)}`;
    const matched = submittedMap.get(k);
    if (matched) {
      submittedClasses.push({
        classId: cls.id,
        className: cls.name,
        schoolId: cls.schoolId,
        schoolName: cls.schoolName,
        markedByName: matched.markedByName || matched.markedByEmail,
        present: matched.totalPresent,
        absent: matched.totalAbsent,
        late: matched.totalLate,
        excused: matched.totalExcused,
        totalEnrolled: Math.max(cls.totalEnrolled, matched.totalEnrolled)
      });
    } else {
      pendingClasses.push({
        classId: cls.id,
        className: cls.name,
        schoolId: cls.schoolId,
        schoolName: cls.schoolName,
        totalEnrolled: cls.totalEnrolled
      });
    }
  }

  const validRecords = params.records.filter((r) =>
    getRecordFilterMatch(r, {
      academicSession: params.academicSession,
      term: params.term,
      todayStr: todayReal,
      calendarMap: params.calendarMap
    })
  );

  let todayP = 0;
  let todayA = 0;
  let todayL = 0;
  let todayE = 0;
  for (const r of validRecords) {
    if (r.attendanceDate !== todayDate) continue;
    if (r.status === 'P') todayP++;
    else if (r.status === 'A') todayA++;
    else if (r.status === 'L') todayL++;
    else if (r.status === 'E') todayE++;
  }
  const todayMetrics = computeAttendanceMetrics({ present: todayP, absent: todayA, late: todayL, excused: todayE });

  let totP = 0;
  let totA = 0;
  let totL = 0;
  let totE = 0;
  const monthBuckets = new Map<string, { present: number; absent: number; late: number; excused: number }>();
  const termBuckets = new Map<string, { present: number; absent: number; late: number; excused: number }>();
  const annualBuckets = new Map<string, { present: number; absent: number; late: number; excused: number }>();

  for (const r of validRecords) {
    const mKey = r.attendanceDate.slice(0, 7);
    const tKey = `${r.academicSession} — ${r.term}`;
    const aKey = r.academicSession || 'Current Session';

    const mb = monthBuckets.get(mKey) || { present: 0, absent: 0, late: 0, excused: 0 };
    const tb = termBuckets.get(tKey) || { present: 0, absent: 0, late: 0, excused: 0 };
    const ab = annualBuckets.get(aKey) || { present: 0, absent: 0, late: 0, excused: 0 };

    if (r.status === 'P') {
      totP++;
      mb.present++;
      tb.present++;
      ab.present++;
    } else if (r.status === 'A') {
      totA++;
      mb.absent++;
      tb.absent++;
      ab.absent++;
    } else if (r.status === 'L') {
      totL++;
      mb.late++;
      tb.late++;
      ab.late++;
    } else if (r.status === 'E') {
      totE++;
      mb.excused++;
      tb.excused++;
      ab.excused++;
    }

    monthBuckets.set(mKey, mb);
    termBuckets.set(tKey, tb);
    annualBuckets.set(aKey, ab);
  }

  const overallMetrics = computeAttendanceMetrics({ present: totP, absent: totA, late: totL, excused: totE });

  const toBreakdowns = (map: Map<string, { present: number; absent: number; late: number; excused: number }>, formatLbl: (k: string) => string) =>
    Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, b]) => {
        const m = computeAttendanceMetrics(b);
        return {
          periodKey: k,
          label: formatLbl(k),
          present: b.present,
          absent: b.absent,
          late: b.late,
          excused: b.excused,
          ...m
        };
      });

  return {
    todayDate,
    totalClasses: params.classes.length,
    classesSubmittedToday: submittedClasses.length,
    classesPendingToday: pendingClasses.length,
    submittedClasses,
    pendingClasses,
    todayTotals: {
      present: todayP,
      absent: todayA,
      late: todayL,
      excused: todayE,
      totalMarked: todayP + todayA + todayL + todayE,
      attendancePercentage: todayMetrics.attendancePercentage,
      absencePercentage: todayMetrics.absencePercentage
    },
    overallTotals: {
      present: totP,
      absent: totA,
      late: totL,
      excused: totE,
      ...overallMetrics
    },
    monthlyTrends: toBreakdowns(monthBuckets, formatMonthLabel),
    termlyTrends: toBreakdowns(termBuckets, (k) => k),
    annualTrends: toBreakdowns(annualBuckets, (k) => k)
  };
}
