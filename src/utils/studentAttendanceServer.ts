import {
  ALL_EDUCATION_LEVELS,
  AttendancePermission,
  SchoolAcademicCalendar,
  StudentAttendanceRecord,
  StudentAttendanceSession,
  StudentAttendanceStatus
} from '../types';
import {
  ALL_ATTENDANCE_PERMISSIONS,
  DEFAULT_SCHOOL_ADMIN_ATTENDANCE_PERMISSIONS,
  DEFAULT_TEACHER_ATTENDANCE_PERMISSIONS,
  buildDefaultCalendar,
  isValidIsoDate,
  normalizeClassToken
} from './studentAttendanceCalc';

export interface AttendanceAuthInput {
  uid: string;
  email: string;
  role: string;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  schoolId?: string;
  permissions?: string[];
}

export interface AttendanceUserScope {
  uid: string;
  email: string;
  name: string;
  role: string;
  isSuperAdmin: boolean;
  isSchoolAdmin: boolean;
  isTeacher: boolean;
  isStudent: boolean;
  permissions: AttendancePermission[];
  assignedSchoolIds: string[];
  assignedClassTokens: string[];
  hasUnrestrictedSchools: boolean;
  hasUnrestrictedClasses: boolean;
  allowedSchools: Array<{ id: string; name: string; code?: string; logo?: string; address?: string; principalName?: string }>;
  allowedClasses: Array<{ id: string; name: string; code: string; schoolId: string; schoolName: string }>;
}

const VALID_STATUSES = new Set<StudentAttendanceStatus>(['P', 'A', 'L', 'E']);

export function isValidAttendanceStatus(raw: unknown): raw is StudentAttendanceStatus {
  return VALID_STATUSES.has(String(raw || '').trim().toUpperCase() as StudentAttendanceStatus);
}

export function normalizeSlugToken(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function buildAttendanceSessionKey(
  schoolId: string,
  classId: string,
  academicSession: string,
  term: string,
  attendanceDate: string
): string {
  return [
    'att_sess',
    normalizeSlugToken(schoolId || 'default'),
    normalizeSlugToken(normalizeClassToken(classId) || classId),
    normalizeSlugToken(academicSession),
    normalizeSlugToken(term),
    attendanceDate.trim()
  ].join('__');
}

export function buildAttendanceRecordKey(
  schoolId: string,
  classId: string,
  academicSession: string,
  term: string,
  attendanceDate: string,
  studentId: string
): string {
  return [
    'att_rec',
    normalizeSlugToken(schoolId || 'default'),
    normalizeSlugToken(normalizeClassToken(classId) || classId),
    normalizeSlugToken(academicSession),
    normalizeSlugToken(term),
    attendanceDate.trim(),
    normalizeSlugToken(studentId)
  ].join('__');
}

export function buildAttendanceCalendarKey(
  schoolId: string,
  academicSession: string,
  term: string
): string {
  return [
    'att_cal',
    normalizeSlugToken(schoolId || 'default'),
    normalizeSlugToken(academicSession),
    normalizeSlugToken(term)
  ].join('__');
}

export function sanitizeCalendarPayload(
  body: any,
  existing: SchoolAcademicCalendar | null,
  schoolId: string,
  schoolName: string,
  academicSession: string,
  term: string,
  actorEmail: string
): { ok: true; calendar: SchoolAcademicCalendar; error?: undefined } | { ok: false; error: string; calendar?: undefined } {
  const base = existing || buildDefaultCalendar(schoolId, academicSession, term, schoolName);
  const openingDate = body?.openingDate !== undefined ? String(body.openingDate || '').trim() : base.openingDate;
  const closingDate = body?.closingDate !== undefined ? String(body.closingDate || '').trim() : base.closingDate;

  if (openingDate && !isValidIsoDate(openingDate)) {
    return { ok: false, error: 'Opening date must be in YYYY-MM-DD format.' };
  }
  if (closingDate && !isValidIsoDate(closingDate)) {
    return { ok: false, error: 'Closing date must be in YYYY-MM-DD format.' };
  }
  if (openingDate && closingDate && closingDate < openingDate) {
    return { ok: false, error: 'Closing date cannot be earlier than opening date.' };
  }

  const rawWeekends = Array.isArray(body?.weekendDays) ? body.weekendDays : base.weekendDays;
  const weekendDays = Array.from(
    new Set<number>(
      rawWeekends
        .map((d: any) => Number(d))
        .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
    )
  ).sort((a, b) => a - b);

  const sanitizeHolidays = (arr: any) => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const out: Array<{ date: string; name: string }> = [];
    for (const item of arr) {
      const date = String(item?.date || item || '').trim();
      if (!isValidIsoDate(date) || seen.has(date)) continue;
      seen.add(date);
      const name = String(item?.name || 'Holiday').trim().slice(0, 120);
      out.push({ date, name });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  };

  const publicHolidays =
    body?.publicHolidays !== undefined ? sanitizeHolidays(body.publicHolidays) : base.publicHolidays;
  const schoolHolidays =
    body?.schoolHolidays !== undefined ? sanitizeHolidays(body.schoolHolidays) : base.schoolHolidays;
  const specialNonSchoolDays =
    body?.specialNonSchoolDays !== undefined ? sanitizeHolidays(body.specialNonSchoolDays) : base.specialNonSchoolDays;

  const allowStudentView =
    body?.allowStudentView !== undefined ? Boolean(body.allowStudentView) : base.allowStudentView !== false;
  const rawThreshold =
    body?.lowAttendanceThreshold !== undefined ? Number(body.lowAttendanceThreshold) : base.lowAttendanceThreshold;
  const lowAttendanceThreshold =
    Number.isFinite(rawThreshold) && rawThreshold >= 10 && rawThreshold <= 100 ? Math.round(rawThreshold) : 75;

  return {
    ok: true,
    calendar: {
      id: buildAttendanceCalendarKey(schoolId, academicSession, term),
      schoolId,
      schoolName: schoolName || base.schoolName || '',
      academicSession,
      term,
      openingDate,
      closingDate,
      weekendDays,
      publicHolidays,
      schoolHolidays,
      specialNonSchoolDays,
      allowStudentView,
      lowAttendanceThreshold,
      updatedBy: actorEmail,
      updatedAt: new Date().toISOString()
    }
  };
}

export function resolveClassCatalogForSchools(
  schoolsList: any[],
  classesList: any[],
  studentsList: any[]
): Array<{ id: string; name: string; code: string; schoolId: string; schoolName: string }> {
  const schoolById = new Map<string, any>();
  const schoolByName = new Map<string, any>();
  for (const s of schoolsList || []) {
    if (!s) continue;
    const sid = String(s.id || '').trim();
    const sname = String(s.name || '').trim();
    if (sid) schoolById.set(sid, s);
    if (sname) schoolByName.set(sname.toLowerCase(), s);
  }

  const result: Array<{ id: string; name: string; code: string; schoolId: string; schoolName: string }> = [];
  const seen = new Set<string>();

  const pushClass = (id: string, name: string, code: string, schoolId: string, schoolName: string) => {
    const token = normalizeClassToken(name || code || id);
    if (!token) return;
    const key = `${schoolId || 'default'}::${token}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({
      id: id || `${schoolId || 'default'}__${token}`,
      name: name || code || id,
      code: code || token,
      schoolId: schoolId || 'default',
      schoolName: schoolName || schoolById.get(schoolId)?.name || 'Main School'
    });
  };

  for (const c of classesList || []) {
    if (!c) continue;
    const cName = String(c.name || c.code || '').trim();
    if (!cName) continue;
    const cSchoolId = String(c.schoolId || '').trim();
    if (cSchoolId) {
      const sch = schoolById.get(cSchoolId);
      pushClass(String(c.id || cName), cName, String(c.code || ''), cSchoolId, String(sch?.name || ''));
    } else if (schoolsList.length > 0) {
      for (const sch of schoolsList) {
        pushClass(`${sch.id}_${cName}`, cName, String(c.code || ''), String(sch.id), String(sch.name || ''));
      }
    } else {
      pushClass(String(c.id || cName), cName, String(c.code || ''), 'default', 'Main School');
    }
  }

  for (const stu of studentsList || []) {
    if (!stu) continue;
    const level = String(stu.level || stu.classLevel || '').trim();
    if (!level) continue;
    let schId = String(stu.schoolId || '').trim();
    let schName = String(stu.schoolName || '').trim();
    if (!schId && schName) {
      const matched = schoolByName.get(schName.toLowerCase());
      if (matched) schId = String(matched.id || '');
    }
    if (!schId && schoolsList.length === 1) {
      schId = String(schoolsList[0].id || 'default');
      schName = String(schoolsList[0].name || '');
    }
    pushClass(`${schId || 'default'}_${normalizeClassToken(level)}`, level, normalizeClassToken(level), schId || 'default', schName);
  }

  // Ensure schools without explicit classes yet still expose standard education levels if needed
  for (const sch of schoolsList || []) {
    const schId = String(sch.id || '').trim();
    const hasAny = result.some((r) => r.schoolId === schId);
    if (!hasAny) {
      for (const lvl of ALL_EDUCATION_LEVELS) {
        pushClass(`${schId}_${normalizeClassToken(lvl)}`, lvl, normalizeClassToken(lvl), schId, String(sch.name || ''));
      }
    }
  }

  return result;
}

export function filterEnrolledStudentsForClass(
  studentsList: any[],
  schoolId: string,
  classIdOrName: string,
  schoolName = ''
): any[] {
  const targetToken = normalizeClassToken(classIdOrName);
  if (!targetToken) return [];
  const normSchoolId = String(schoolId || '').trim().toLowerCase();
  const normSchoolName = String(schoolName || '').trim().toLowerCase();

  return (studentsList || [])
    .filter((stu) => {
      if (!stu) return false;
      const prom = String(stu.promotionStatus || '').trim();
      if (prom === 'Graduated' || prom === 'Withdrawn' || prom === 'Transferred') {
        return false;
      }

      const stuLevel = normalizeClassToken(stu.level || stu.classLevel);
      if (stuLevel !== targetToken) return false;

      if (normSchoolId && normSchoolId !== 'default') {
        const stuSchId = String(stu.schoolId || '').trim().toLowerCase();
        const stuSchName = String(stu.schoolName || '').trim().toLowerCase();
        if (stuSchId) {
          return stuSchId === normSchoolId || (normSchoolName && stuSchId === normSchoolName);
        }
        if (stuSchName && normSchoolName) {
          return stuSchName === normSchoolName || stuSchName.includes(normSchoolName) || normSchoolName.includes(stuSchName);
        }
        return false;
      }

      return true;
    })
    .sort((a, b) => String(a.fullName || a.name || '').localeCompare(String(b.fullName || b.name || '')));
}

export function resolveUserAttendanceScope(params: {
  authCtx: AttendanceAuthInput;
  usersList: any[];
  staffList: any[];
  schoolsList: any[];
  classesList: any[];
  studentsList: any[];
  permissionsMap?: Record<string, AttendancePermission[]>;
}): AttendanceUserScope {
  const email = String(params.authCtx.email || '').toLowerCase().trim();
  const uid = String(params.authCtx.uid || '').trim();
  const role = String(params.authCtx.role || 'student').toLowerCase().trim();

  const matchingUserDocs = (params.usersList || []).filter(
    (u) => u && (String(u.email || '').toLowerCase().trim() === email || String(u.id || u.uid || '') === uid || String(u.firebaseUid || '') === uid)
  );
  const matchingStaffDocs = (params.staffList || []).filter(
    (s) => s && (String(s.email || '').toLowerCase().trim() === email || String(s.uid || s.id || '') === uid || String(s.firebaseUid || '') === uid)
  );
  const userDoc = matchingUserDocs[0];
  const staffDoc = matchingStaffDocs.find((s) => s.staffId && s.staffId !== 'TG/STF/2026/000001') || matchingStaffDocs[0];

  const name = String(staffDoc?.fullName || userDoc?.name || email || 'User');
  const isSuperAdmin = Boolean(params.authCtx.isSuperAdmin || email === 'tonygists@gmail.com' || role === 'super_admin' || role === 'owner');
  const isSchoolAdmin = !isSuperAdmin && (role === 'admin' || Boolean(params.authCtx.isAdmin));
  const isTeacher = !isSuperAdmin && !isSchoolAdmin && role !== 'student';
  const isStudent = !isSuperAdmin && !isSchoolAdmin && !isTeacher;

  const schoolsMapped = (params.schoolsList || []).map((s) => ({
    id: String(s.id || ''),
    name: String(s.name || 'School'),
    code: String(s.code || ''),
    logo: String(s.logo || s.logoUrl || ''),
    address: String(s.address || ''),
    principalName: String(s.principalName || '')
  }));

  const fullClassCatalog = resolveClassCatalogForSchools(params.schoolsList, params.classesList, params.studentsList);

  const customPerms = params.permissionsMap?.[email] || params.permissionsMap?.[uid];

  let permissions: AttendancePermission[] = [];
  if (isSuperAdmin) {
    permissions = [...ALL_ATTENDANCE_PERMISSIONS];
  } else if (isSchoolAdmin) {
    permissions = Array.isArray(customPerms) && customPerms.length > 0
      ? customPerms.filter((p) => ALL_ATTENDANCE_PERMISSIONS.includes(p))
      : [...DEFAULT_SCHOOL_ADMIN_ATTENDANCE_PERMISSIONS];
  } else if (isTeacher) {
    permissions = Array.isArray(customPerms) && customPerms.length > 0
      ? customPerms.filter((p) => ALL_ATTENDANCE_PERMISSIONS.includes(p))
      : [...DEFAULT_TEACHER_ATTENDANCE_PERMISSIONS];
  } else {
    permissions = ['view'];
  }

  if (isSuperAdmin) {
    return {
      uid,
      email,
      name,
      role,
      isSuperAdmin: true,
      isSchoolAdmin: false,
      isTeacher: false,
      isStudent: false,
      permissions,
      assignedSchoolIds: schoolsMapped.map((s) => s.id),
      assignedClassTokens: [],
      hasUnrestrictedSchools: true,
      hasUnrestrictedClasses: true,
      allowedSchools: schoolsMapped,
      allowedClasses: fullClassCatalog
    };
  }

  // School & class assignment scoping for Admins and Teachers (merge across any linked staff/user docs)
  const rawSchoolCandidates = [
    ...matchingStaffDocs.flatMap((s) => [s?.schoolId, s?.orgId]),
    ...matchingUserDocs.flatMap((u) => [u?.schoolId, u?.orgId]),
    params.authCtx.schoolId
  ]
    .map((v) => String(v || '').trim())
    .filter((v) => v && v !== 'default_org');

  const assignedSchoolIds: string[] = [];
  for (const cand of rawSchoolCandidates) {
    const matched = schoolsMapped.find(
      (s) =>
        s.id.toLowerCase() === cand.toLowerCase() ||
        s.name.toLowerCase() === cand.toLowerCase() ||
        (s.code && s.code.toLowerCase() === cand.toLowerCase())
    );
    if (matched && !assignedSchoolIds.includes(matched.id)) {
      assignedSchoolIds.push(matched.id);
    } else if (!matched && cand && !assignedSchoolIds.includes(cand)) {
      assignedSchoolIds.push(cand);
    }
  }

  const hasUnrestrictedSchools = isSchoolAdmin && assignedSchoolIds.length === 0;
  const allowedSchools = hasUnrestrictedSchools
    ? schoolsMapped
    : schoolsMapped.filter((s) => assignedSchoolIds.includes(s.id));

  const rawAssignedClasses: string[] = [];
  for (const s of matchingStaffDocs) {
    if (Array.isArray(s?.assignedClasses)) {
      rawAssignedClasses.push(...s.assignedClasses.map(String));
    }
  }
  for (const u of matchingUserDocs) {
    if (Array.isArray(u?.assignedClasses)) {
      rawAssignedClasses.push(...u.assignedClasses.map(String));
    }
  }
  const assignedClassTokens = Array.from(
    new Set(rawAssignedClasses.map((c) => normalizeClassToken(c)).filter(Boolean))
  );

  const hasUnrestrictedClasses = isSchoolAdmin;
  const schoolFilteredClasses = hasUnrestrictedSchools
    ? fullClassCatalog
    : fullClassCatalog.filter((c) => assignedSchoolIds.includes(c.schoolId));

  const allowedClasses = hasUnrestrictedClasses
    ? schoolFilteredClasses
    : assignedClassTokens.length > 0
    ? schoolFilteredClasses.filter((c) => assignedClassTokens.includes(normalizeClassToken(c.name || c.code || c.id)))
    : [];

  return {
    uid,
    email,
    name,
    role,
    isSuperAdmin: false,
    isSchoolAdmin,
    isTeacher,
    isStudent,
    permissions,
    assignedSchoolIds,
    assignedClassTokens,
    hasUnrestrictedSchools,
    hasUnrestrictedClasses,
    allowedSchools,
    allowedClasses
  };
}

export function verifyScopeAccessForTarget(
  scope: AttendanceUserScope,
  schoolId: string,
  classIdOrName?: string
): { ok: true; error?: undefined } | { ok: false; error: string } {
  if (scope.isSuperAdmin) return { ok: true };
  if (scope.isStudent) {
    return { ok: false, error: 'Students have read-only access to their own personal attendance summary only.' };
  }

  const normSch = String(schoolId || '').trim();
  if (!scope.hasUnrestrictedSchools) {
    if (!normSch || !scope.assignedSchoolIds.includes(normSch)) {
      return { ok: false, error: 'Access denied: you are not assigned to this school.' };
    }
  }

  if (classIdOrName && !scope.hasUnrestrictedClasses) {
    const targetToken = normalizeClassToken(classIdOrName);
    if (!targetToken || !scope.assignedClassTokens.includes(targetToken)) {
      return { ok: false, error: 'Access denied: you are only permitted to access classes assigned to you.' };
    }
  }

  return { ok: true };
}

export function recomputeSessionTotals(
  records: StudentAttendanceRecord[],
  totalEnrolled: number
): { totalPresent: number; totalAbsent: number; totalLate: number; totalExcused: number } {
  let totalPresent = 0;
  let totalAbsent = 0;
  let totalLate = 0;
  let totalExcused = 0;
  for (const r of records) {
    if (r.status === 'P') totalPresent++;
    else if (r.status === 'A') totalAbsent++;
    else if (r.status === 'L') totalLate++;
    else if (r.status === 'E') totalExcused++;
  }
  return {
    totalPresent,
    totalAbsent,
    totalLate,
    totalExcused
  };
}

export function assembleAttendanceAnalytics(params: {
  scope: AttendanceUserScope;
  studentsList: any[];
  recordsList: StudentAttendanceRecord[];
  sessionsList: StudentAttendanceSession[];
  calendarsList: SchoolAcademicCalendar[];
  schoolId?: string;
  classId?: string;
  academicSession?: string;
  term?: string;
  month?: string;
  studentId?: string;
  startDate?: string;
  endDate?: string;
  date?: string;
  todayStr: string;
}) {
  const { scope, todayStr } = params;
  const academicSession = params.academicSession || '';
  const term = params.term || '';
  const targetMonth = params.month || todayStr.slice(0, 7);
  const targetDate = isValidIsoDate(params.date) ? String(params.date) : todayStr;

  const calendarMap = new Map<string, SchoolAcademicCalendar>();
  for (const cal of params.calendarsList) {
    calendarMap.set(`${cal.schoolId}::${cal.academicSession}::${cal.term}`, cal);
  }

  const allowedSchoolIds = new Set(scope.allowedSchools.map((s) => s.id));
  const allowedClassTokensBySchool = new Map<string, Set<string>>();
  for (const cls of scope.allowedClasses) {
    let set = allowedClassTokensBySchool.get(cls.schoolId);
    if (!set) {
      set = new Set();
      allowedClassTokensBySchool.set(cls.schoolId, set);
    }
    set.add(normalizeClassToken(cls.name || cls.code || cls.id));
  }

  const isRowAllowed = (rowSchoolId: string, rowClassNameOrId: string) => {
    if (scope.isSuperAdmin) return true;
    if (!scope.hasUnrestrictedSchools && !allowedSchoolIds.has(rowSchoolId)) return false;
    if (!scope.hasUnrestrictedClasses) {
      const token = normalizeClassToken(rowClassNameOrId);
      const allowedSet = allowedClassTokensBySchool.get(rowSchoolId);
      if (!allowedSet || !allowedSet.has(token)) return false;
    }
    return true;
  };

  const targetSchoolObj = params.schoolId
    ? scope.allowedSchools.find((s) => s.id === params.schoolId) || null
    : null;
  const targetClassObj = params.classId
    ? scope.allowedClasses.find(
        (c) =>
          (!params.schoolId || c.schoolId === params.schoolId) &&
          (c.id === params.classId || normalizeClassToken(c.name) === normalizeClassToken(params.classId))
      ) || null
    : null;

  const classToken = targetClassObj
    ? normalizeClassToken(targetClassObj.name || targetClassObj.id)
    : params.classId
    ? normalizeClassToken(params.classId)
    : '';

  const scopedSessions = params.sessionsList.filter((s) => {
    if (!isRowAllowed(s.schoolId, s.className || s.classId)) return false;
    if (params.schoolId && s.schoolId !== params.schoolId) return false;
    if (classToken && normalizeClassToken(s.className || s.classId) !== classToken) return false;
    if (academicSession && s.academicSession !== academicSession) return false;
    if (term && s.term !== term) return false;
    return true;
  });

  const scopedRecords = params.recordsList.filter((r) => {
    if (!isRowAllowed(r.schoolId, r.className || r.classId)) return false;
    if (params.schoolId && r.schoolId !== params.schoolId) return false;
    if (classToken && normalizeClassToken(r.className || r.classId) !== classToken) return false;
    if (params.studentId && r.studentId !== params.studentId) return false;
    if (academicSession && r.academicSession !== academicSession) return false;
    if (term && r.term !== term) return false;
    return true;
  });

  const annualRecords = params.recordsList.filter((r) => {
    if (!isRowAllowed(r.schoolId, r.className || r.classId)) return false;
    if (params.schoolId && r.schoolId !== params.schoolId) return false;
    if (classToken && normalizeClassToken(r.className || r.classId) !== classToken) return false;
    if (params.studentId && r.studentId !== params.studentId) return false;
    if (academicSession && r.academicSession !== academicSession) return false;
    return true;
  });

  const resolvedSchoolId = params.schoolId || targetClassObj?.schoolId || scope.allowedSchools[0]?.id || 'default';
  const resolvedSchoolName = targetSchoolObj?.name || targetClassObj?.schoolName || scope.allowedSchools[0]?.name || 'School';
  const resolvedClassName = targetClassObj?.name || params.classId || '';
  const activeCalendar =
    calendarMap.get(`${resolvedSchoolId}::${academicSession}::${term}`) ||
    buildDefaultCalendar(resolvedSchoolId, academicSession, term, resolvedSchoolName);

  // Import-free pure computation via dynamic import replacement -> use top-level import
  return {
    resolvedSchoolId,
    resolvedSchoolName,
    resolvedClassId: targetClassObj?.id || params.classId || '',
    resolvedClassName,
    targetMonth,
    targetDate,
    academicSession,
    term,
    activeCalendar,
    calendarMap,
    scopedSessions,
    scopedRecords,
    annualRecords,
    enrolledStudentsForClass: resolvedClassName
      ? filterEnrolledStudentsForClass(params.studentsList, resolvedSchoolId, resolvedClassName, resolvedSchoolName)
      : params.studentsList.filter((stu) => {
          const prom = String(stu.promotionStatus || '').trim();
          if (prom === 'Graduated' || prom === 'Withdrawn' || prom === 'Transferred') return false;
          if (params.schoolId && String(stu.schoolId || '') !== params.schoolId) return false;
          if (!scope.hasUnrestrictedSchools && !allowedSchoolIds.has(String(stu.schoolId || ''))) return false;
          if (!scope.hasUnrestrictedClasses) {
            const set = allowedClassTokensBySchool.get(String(stu.schoolId || ''));
            if (!set || !set.has(normalizeClassToken(stu.level || stu.classLevel))) return false;
          }
          return true;
        })
  };
}

