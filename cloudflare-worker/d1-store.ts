/**
 * Cloudflare D1 Relational & Document Engine for Tony Gists SmartTest Hub
 *
 * Maps Firestore-style collection/document paths to the 22+ structured D1 tables
 * plus `generic_documents` fallback, preserving ALL existing records, roles,
 * registration numbers, and metadata_json fields.
 *
 * Strictly uses parameterized SQL (`?` + `.bind(...)`) with zero destructive DDL/reset calls.
 */

export interface D1PreparedStatement {
  bind(...values: any[]): D1PreparedStatement;
  first<T = any>(colName?: string): Promise<T | null>;
  all<T = any>(): Promise<{ results: T[]; success: boolean; meta: any }>;
  run(): Promise<{ success: boolean; meta: any }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch?(statements: D1PreparedStatement[]): Promise<any[]>;
  exec?(query: string): Promise<any>;
}

let supportTablesEnsured = false;

export async function ensureSupportTables(db: D1Database): Promise<void> {
  if (supportTablesEnsured) return;
  try {
    // Purely additive CREATE TABLE IF NOT EXISTS — never drops or modifies existing tables
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS account_deletions (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL DEFAULT '',
        role TEXT DEFAULT '',
        deleted_by TEXT DEFAULT '',
        deleted_at TEXT NOT NULL,
        reason TEXT DEFAULT 'admin_deleted',
        metadata_json TEXT
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS fee_transactions (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        receipt_number TEXT DEFAULT '',
        student_id TEXT DEFAULT '',
        student_email TEXT NOT NULL DEFAULT '',
        student_name TEXT DEFAULT '',
        school_id TEXT DEFAULT '',
        school_name TEXT DEFAULT '',
        academic_session TEXT DEFAULT '',
        term TEXT DEFAULT '',
        amount REAL NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'NGN',
        status TEXT NOT NULL DEFAULT 'PAID',
        payment_method TEXT DEFAULT '',
        paid_at TEXT NOT NULL,
        r2_object_key TEXT DEFAULT '',
        items_json TEXT DEFAULT '[]',
        metadata_json TEXT
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS fee_structures (
        id TEXT PRIMARY KEY,
        school_id TEXT DEFAULT '',
        school_name TEXT DEFAULT '',
        class_level TEXT DEFAULT '',
        academic_session TEXT DEFAULT '',
        term TEXT DEFAULT '',
        total_amount REAL NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'NGN',
        items_json TEXT DEFAULT '[]',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        metadata_json TEXT
      )
    `).run();

    supportTablesEnsured = true;
  } catch (err) {
    console.warn('[D1 STORE] ensureSupportTables warning:', err);
  }
}

function safeJsonParse(raw: any, fallback: any = {}): any {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function getNestedField(obj: any, path: string): any {
  if (!obj || !path) return undefined;
  return path.split('.').reduce((acc, part) => (acc !== null && acc !== undefined ? acc[part] : undefined), obj);
}

export function matchesConstraint(doc: any, constraint: any): boolean {
  const { field, op, value } = constraint;
  let val = getNestedField(doc, field);
  // Support common email/id aliases transparently
  if (val === undefined && field === 'uid') val = doc?.id;
  if (val === undefined && field === 'id') val = doc?.uid;

  if (op === '==' || op === '===') {
    if (field === 'email' && typeof val === 'string' && typeof value === 'string') {
      return val.toLowerCase().trim() === value.toLowerCase().trim();
    }
    return val === value;
  }
  if (op === '!=') return val !== value;
  if (op === '<') return val < value;
  if (op === '<=') return val <= value;
  if (op === '>') return val > value;
  if (op === '>=') return val >= value;
  if (op === 'in') return Array.isArray(value) && value.includes(val);
  if (op === 'array-contains') return Array.isArray(val) && val.includes(value);
  if (op === 'array-contains-any') {
    return Array.isArray(val) && Array.isArray(value) && val.some((x: any) => value.includes(x));
  }
  return false;
}

export function mergeDocData(existing: any, update: any): any {
  if (!existing) return { ...update };
  const result: Record<string, any> = { ...existing };
  for (const key of Object.keys(update || {})) {
    const val = update[key];
    if (val && typeof val === 'object' && val._type) {
      if (val._type === 'increment') {
        const currentNum = typeof result[key] === 'number' ? result[key] : 0;
        result[key] = currentNum + (Number(val.value) || 0);
      } else if (val._type === 'arrayUnion') {
        const currentArr = Array.isArray(result[key]) ? result[key] : [];
        const itemsToAdd = Array.isArray(val.items) ? val.items : [];
        const mergedArr = [...currentArr];
        itemsToAdd.forEach((item: any) => {
          if (!mergedArr.includes(item)) mergedArr.push(item);
        });
        result[key] = mergedArr;
      } else if (val._type === 'arrayRemove') {
        const currentArr = Array.isArray(result[key]) ? result[key] : [];
        const itemsToRemove = Array.isArray(val.items) ? val.items : [];
        result[key] = currentArr.filter((item: any) => !itemsToRemove.includes(item));
      }
    } else {
      result[key] = val;
    }
  }
  return result;
}

function rowToDoc(table: string, row: any): any {
  if (!row) return null;
  if (table === 'generic_documents') {
    const parsed = safeJsonParse(row.data_json, {});
    return { id: row.doc_id || parsed.id, ...parsed };
  }

  const meta = safeJsonParse(row.metadata_json, {});
  const pick = (colVal: any, metaVal: any) =>
    metaVal !== undefined && metaVal !== null && metaVal !== '' ? metaVal : colVal;

  switch (table) {
    case 'users':
      return {
        ...meta,
        id: row.id,
        uid: meta.uid || row.id,
        email: (row.email || meta.email || '').toLowerCase().trim(),
        name: pick(row.name, meta.name),
        role: row.role || meta.role || 'student',
        approvalStatus: row.approval_status || meta.approvalStatus || 'approved',
        department: pick(row.department, meta.department),
        schoolId: row.school_id !== undefined && row.school_id !== '' ? row.school_id : (meta.schoolId || ''),
        schoolName: row.school_name !== undefined && row.school_name !== '' ? row.school_name : (meta.schoolName || ''),
        regNumber: pick(row.reg_number, meta.regNumber),
        phone: pick(row.phone, meta.phone),
        avatarUrl: pick(row.avatar_url, meta.avatarUrl),
        authProvider: row.auth_provider || meta.authProvider || 'google',
        joinedAt: meta.joinedAt || row.joined_at || row.created_at,
        createdAt: meta.createdAt || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    case 'students':
      return {
        ...meta,
        id: row.id,
        studentId: pick(row.student_id, meta.studentId),
        regNumber: meta.regNumber || row.student_id || '',
        fullName: pick(row.full_name, meta.fullName),
        name: meta.name || row.full_name || meta.fullName || '',
        email: (row.email || meta.email || '').toLowerCase().trim(),
        department: pick(row.department, meta.department),
        level: meta.level || row.class_level || '',
        classLevel: row.class_level || meta.classLevel || meta.level || '',
        schoolId: row.school_id !== undefined ? row.school_id : (meta.schoolId || ''),
        schoolName: row.school_name !== undefined ? row.school_name : (meta.schoolName || ''),
        passportPhoto: pick(row.passport_photo, meta.passportPhoto),
        signature: pick(row.signature, meta.signature),
        barcodeValue: pick(row.barcode_value, meta.barcodeValue),
        createdAt: meta.createdAt || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    case 'staff':
      return {
        ...meta,
        id: row.id,
        uid: meta.uid || row.id,
        fullName: pick(row.full_name, meta.fullName),
        name: meta.name || row.full_name || meta.fullName || '',
        email: (row.email || meta.email || '').toLowerCase().trim(),
        role: row.role || meta.role || 'staff',
        department: pick(row.department, meta.department),
        phone: pick(row.phone, meta.phone),
        workplaceAddress: pick(row.workplace_address, meta.workplaceAddress),
        passportPhoto: pick(row.passport_photo, meta.passportPhoto),
        approvalStatus: meta.approvalStatus || 'approved',
        createdAt: meta.created_at || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    case 'schools':
      return {
        ...meta,
        id: row.id,
        name: pick(row.name, meta.name),
        code: pick(row.code, meta.code),
        address: pick(row.address, meta.address),
        logo: meta.logo || row.logo_url || '',
        logoUrl: meta.logoUrl || row.logo_url || meta.logo || '',
        email: meta.email || row.contact_email || '',
        contactEmail: row.contact_email || meta.contactEmail || meta.email || '',
        createdAt: meta.createdAt || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    case 'classes':
      return {
        ...meta,
        id: row.id,
        name: pick(row.name, meta.name),
        code: pick(row.code, meta.code),
        schoolId: row.school_id || meta.schoolId || '',
        createdAt: meta.createdAt || row.created_at
      };
    case 'access_pins':
      return {
        ...meta,
        id: row.id,
        pinCode: row.pin_code || meta.pinCode || row.id,
        assignedToType: row.assigned_to_type || meta.assignedToType || 'candidate',
        assignedToId: row.assigned_to_id ?? meta.assignedToId ?? '',
        assignedToEmail: row.assigned_to_email ?? meta.assignedToEmail ?? '',
        schoolId: row.school_id ?? meta.schoolId ?? '',
        usageLimit: row.usage_limit ?? meta.usageLimit ?? 1,
        usedCount: row.used_count ?? meta.usedCount ?? 0,
        status: row.status || meta.status || 'active',
        expiresAt: row.expires_at ?? meta.expiresAt ?? '',
        notes: row.notes ?? meta.notes ?? '',
        createdBy: row.created_by || meta.createdBy || 'tonygists@gmail.com',
        createdAt: row.created_at || meta.createdAt,
        updatedAt: row.updated_at || meta.updatedAt,
        usedBy: safeJsonParse(row.used_by_json, meta.usedBy || [])
      };
    case 'pin_redemptions':
      return {
        ...meta,
        id: row.id,
        pinCode: row.pin_code,
        userEmail: row.user_email,
        redeemedAt: row.redeemed_at,
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
        sessionId: row.session_id
      };
    case 'certificates':
      return {
        ...meta,
        id: row.id,
        certificateNumber: row.certificate_number || meta.certificateNumber,
        studentId: row.student_id || meta.studentId || '',
        studentName: row.student_name || meta.studentName || '',
        studentEmail: (row.student_email || meta.studentEmail || '').toLowerCase().trim(),
        courseTitle: row.course_title || meta.courseTitle || '',
        scorePercent: row.score_percent ?? meta.scorePercent ?? 0,
        grade: row.grade || meta.grade || 'Pass',
        issueDate: row.issue_date || meta.issueDate,
        issuedBy: row.issued_by || meta.issuedBy || 'tonygists@gmail.com',
        schoolId: row.school_id || meta.schoolId || '',
        schoolName: row.school_name || meta.schoolName || '',
        schoolAddress: row.school_address || meta.schoolAddress || '',
        remarks: row.remarks || meta.remarks || '',
        studentSignature: meta.studentSignature || row.student_signature_url || '',
        studentPassportPhoto: meta.studentPassportPhoto || row.student_passport_photo_url || '',
        certificatePdfUrl: row.certificate_pdf_url || meta.certificatePdfUrl || `/api/certificates/${row.id}/pdf`,
        r2ObjectKey: row.r2_object_key || meta.r2ObjectKey || '',
        status: row.status || meta.status || 'active',
        createdAt: meta.createdAt || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    case 'certificate_requests':
      return {
        ...meta,
        id: row.id,
        fullName: meta.fullName || row.candidate_name,
        candidateName: row.candidate_name || meta.candidateName,
        email: (meta.email || row.candidate_email || '').toLowerCase().trim(),
        candidateEmail: (row.candidate_email || meta.candidateEmail || '').toLowerCase().trim(),
        phone: meta.phone ?? row.phone ?? '',
        courseTitle: meta.courseTitle || row.course_title,
        scorePercent: meta.scorePercent ?? row.score_percent,
        grade: meta.grade ?? row.grade,
        remarks: meta.remarks ?? row.remarks,
        status: row.status || meta.status || 'Pending',
        assignedCertNumber: row.assigned_cert_number || meta.assignedCertNumber || '',
        createdAt: meta.createdAt || row.submitted_at,
        submittedAt: row.submitted_at || meta.submittedAt,
        reviewedAt: row.reviewed_at || meta.reviewedAt,
        reviewedBy: row.reviewed_by || meta.reviewedBy
      };
    case 'classrooms':
      return {
        ...meta,
        id: row.id,
        classroomId: meta.classroomId || row.id,
        code: row.code || meta.code,
        classroomCode: meta.classroomCode || row.code,
        title: row.title || meta.title,
        description: row.description ?? meta.description ?? '',
        subject: row.subject ?? meta.subject ?? '',
        level: meta.level || row.class_level || '',
        hostEmail: row.host_email || meta.hostEmail || meta.staffEmail || '',
        hostName: row.host_name || meta.hostName || meta.staffName || '',
        isLocked: Boolean(row.is_locked ?? meta.isLocked),
        status: row.status || meta.status || 'scheduled',
        isDeleted: Boolean(row.is_deleted || meta.isDeleted),
        createdAt: meta.createdAt || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    case 'classroom_tombstones':
      return {
        id: row.classroom_id,
        classroomId: row.classroom_id,
        classroomCode: row.classroom_code,
        title: row.title,
        deletedAt: row.deleted_at,
        deletedBy: row.deleted_by,
        isDeleted: Boolean(row.is_deleted)
      };
    case 'classroom_materials':
      return {
        ...meta,
        id: row.id,
        classroomId: row.classroom_id,
        title: row.title,
        description: row.description,
        fileUrl: row.file_url,
        fileType: row.file_type,
        content: row.content,
        linkedExamId: row.linked_exam_id,
        uploadedBy: row.uploaded_by,
        uploadedByName: row.uploaded_by_name,
        uploadedAt: row.uploaded_at
      };
    case 'classroom_participants':
      return {
        ...meta,
        id: row.id,
        classroomId: row.classroom_id,
        userId: row.user_id,
        userEmail: row.user_email,
        userName: row.user_name,
        userRole: row.role,
        status: row.status,
        joinedAt: row.joined_at,
        lastSeenAt: row.last_seen_at
      };
    case 'exams':
      return {
        ...meta,
        id: row.id,
        title: row.title || meta.title,
        subject: row.subject ?? meta.subject ?? '',
        classLevel: row.class_level ?? meta.classLevel ?? '',
        durationMinutes: row.duration_minutes ?? meta.durationMinutes ?? 60,
        passingScore: row.passing_score ?? meta.passingScore ?? 50,
        status: row.status || meta.status || 'published',
        createdBy: row.created_by ?? meta.createdBy ?? '',
        createdAt: meta.createdAt || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    case 'questions':
      return {
        ...meta,
        id: row.id,
        examId: row.exam_id || meta.examId || '',
        text: row.text || meta.text || '',
        type: row.type || meta.type || 'mcq',
        options: safeJsonParse(row.options_json, meta.options || []),
        correctOption: row.correct_option ?? meta.correctOption ?? '',
        correctAnswerText: row.correct_answer_text ?? meta.correctAnswerText ?? '',
        points: row.points ?? meta.points ?? 1,
        explanation: row.explanation ?? meta.explanation ?? '',
        createdAt: meta.createdAt || row.created_at
      };
    case 'exam_results':
      return {
        ...meta,
        id: row.id,
        examId: row.exam_id || meta.examId || '',
        studentId: row.student_id || meta.studentId || '',
        studentEmail: (row.student_email || meta.studentEmail || '').toLowerCase().trim(),
        studentName: row.student_name || meta.studentName || '',
        score: row.score ?? meta.score ?? 0,
        maxScore: row.max_score ?? meta.maxScore ?? 100,
        scorePercent: row.score_percent ?? meta.scorePercent ?? 0,
        passed: Boolean(row.passed ?? meta.passed),
        grade: row.grade || meta.grade || '',
        feedback: row.feedback || meta.feedback || '',
        completedAt: row.completed_at || meta.completedAt,
        responses: safeJsonParse(row.responses_json, meta.responses || {}),
        transcriptPdfUrl: row.transcript_pdf_url || meta.transcriptPdfUrl || ''
      };
    case 'attendance':
      return {
        ...meta,
        id: row.id,
        userId: row.user_id || meta.userId || '',
        userEmail: row.user_email || meta.userEmail || '',
        userName: row.user_name || meta.userName || '',
        action: row.action || meta.action || '',
        timestamp: row.timestamp || meta.timestamp,
        latitude: row.latitude ?? meta.latitude,
        longitude: row.longitude ?? meta.longitude,
        distanceMeters: row.distance_meters ?? meta.distanceMeters,
        locationStatus: row.location_status || meta.locationStatus || 'verified',
        deviceInfo: row.device_info || meta.deviceInfo || ''
      };
    case 'notifications':
      return {
        ...meta,
        id: row.id,
        title: row.title || meta.title || '',
        message: row.message || meta.message || '',
        type: row.type || meta.type || 'info',
        category: row.category || meta.category || 'general',
        sender: row.sender || meta.sender || 'system',
        target: row.target || meta.target || 'all',
        createdAt: meta.createdAt || row.created_at,
        readBy: safeJsonParse(row.read_by_json, meta.readBy || [])
      };
    case 'audit_logs':
      return {
        ...meta,
        id: row.id,
        actorEmail: row.actor_email || meta.actorEmail || '',
        action: row.action || meta.action || '',
        targetResource: row.target_resource || meta.targetResource || '',
        details: row.details || meta.details || '',
        ipAddress: row.ip_address || meta.ipAddress || '',
        timestamp: row.timestamp || meta.timestamp
      };
    case 'chats':
      return {
        ...meta,
        id: row.id,
        roomId: row.room_id || meta.roomId || '',
        senderEmail: row.sender_email || meta.senderEmail || '',
        senderName: row.sender_name || meta.senderName || '',
        message: row.message || meta.message || '',
        createdAt: meta.createdAt || row.created_at
      };
    case 'cbt_registrations':
      return {
        ...meta,
        id: row.id,
        candidateName: row.candidate_name || meta.candidateName || '',
        candidateEmail: row.candidate_email || meta.candidateEmail || '',
        phone: row.phone || meta.phone || '',
        examId: row.exam_id || meta.examId || '',
        subjectCombination: row.subject_combination || meta.subjectCombination || '',
        status: row.status || meta.status || 'registered',
        registeredAt: row.registered_at || meta.registeredAt
      };
    case 'account_deletions':
      return {
        ...meta,
        id: row.id,
        email: row.email,
        role: row.role,
        deletedBy: row.deleted_by,
        deletedAt: row.deleted_at,
        reason: row.reason
      };
    case 'fee_transactions':
      return {
        ...meta,
        id: row.id,
        reference: row.reference || meta.reference,
        receiptNumber: row.receipt_number || meta.receiptNumber,
        studentId: row.student_id || meta.studentId,
        studentEmail: row.student_email || meta.studentEmail,
        studentName: row.student_name || meta.studentName,
        schoolId: row.school_id || meta.schoolId,
        schoolName: row.school_name || meta.schoolName,
        academicSession: row.academic_session || meta.academicSession,
        term: row.term || meta.term,
        amount: row.amount ?? meta.amount ?? 0,
        currency: row.currency || meta.currency || 'NGN',
        status: row.status || meta.status || 'PAID',
        paymentMethod: row.payment_method || meta.paymentMethod || '',
        paidAt: row.paid_at || meta.paidAt,
        r2ObjectKey: row.r2_object_key || meta.r2ObjectKey || '',
        items: safeJsonParse(row.items_json, meta.items || [])
      };
    default:
      return { ...meta, id: row.id };
  }
}

export function resolvePathInfo(rawPath: string): {
  normalizedPath: string;
  segments: string[];
  table: string;
  docId: string;
  examSubId?: string;
} {
  const normalizedPath = rawPath.replace(/^\/+|\/+$/g, '').trim();
  const segments = normalizedPath.split('/').filter(Boolean);
  const rootCol = segments[0] || '';
  const docId = segments[segments.length - 1] || '';

  // Handle nested exams/{examId}/questions/{questionId}
  if (segments.length === 4 && segments[0] === 'exams' && segments[2] === 'questions') {
    return {
      normalizedPath,
      segments,
      table: 'questions',
      docId: segments[3],
      examSubId: segments[1]
    };
  }
  if (segments.length === 3 && segments[0] === 'exams' && segments[2] === 'questions') {
    return {
      normalizedPath,
      segments,
      table: 'questions',
      docId: '',
      examSubId: segments[1]
    };
  }

  const map: Record<string, string> = {
    users: 'users',
    students: 'students',
    staff: 'staff',
    schools: 'schools',
    classes: 'classes',
    accessPins: 'access_pins',
    pin_redemptions: 'pin_redemptions',
    certificates: 'certificates',
    certificate_requests: 'certificate_requests',
    classrooms: 'classrooms',
    classroom_tombstones: 'classroom_tombstones',
    classroom_materials: 'classroom_materials',
    classroom_participants: 'classroom_participants',
    exams: 'exams',
    questions: 'questions',
    exam_results: 'exam_results',
    attendance: 'attendance',
    notifications: 'notifications',
    audit_logs: 'audit_logs',
    chats: 'chats',
    cbt_registrations: 'cbt_registrations',
    account_deletions: 'account_deletions',
    feeTransactions: 'fee_transactions'
  };

  const table = segments.length <= 2 && map[rootCol] ? map[rootCol] : 'generic_documents';
  return { normalizedPath, segments, table, docId };
}

export async function getDocD1(db: D1Database, rawPath: string): Promise<any | null> {
  await ensureSupportTables(db);
  const info = resolvePathInfo(rawPath);
  if (!info.normalizedPath || !info.docId) return null;

  if (info.table === 'generic_documents') {
    const row = await db
      .prepare('SELECT * FROM generic_documents WHERE path = ?')
      .bind(info.normalizedPath)
      .first<any>();
    return rowToDoc('generic_documents', row);
  }

  if (info.table === 'classroom_tombstones') {
    const row = await db
      .prepare('SELECT * FROM classroom_tombstones WHERE classroom_id = ?')
      .bind(info.docId)
      .first<any>();
    return rowToDoc('classroom_tombstones', row);
  }

  let row = await db
    .prepare(`SELECT * FROM ${info.table} WHERE id = ?`)
    .bind(info.docId)
    .first<any>();

  // Fallback UID linkage for users (if Firebase UID changed or differs from canonical users.id)
  if (!row && info.table === 'users') {
    row = await db
      .prepare(
        `SELECT * FROM users WHERE json_extract(metadata_json, '$.firebaseUid') = ? OR json_extract(metadata_json, '$.uid') = ? LIMIT 1`
      )
      .bind(info.docId, info.docId)
      .first<any>();
  }

  return rowToDoc(info.table, row);
}

export async function queryCollectionD1(
  db: D1Database,
  colPath: string,
  constraints: any[] = []
): Promise<any[]> {
  await ensureSupportTables(db);
  const info = resolvePathInfo(colPath);
  const normalizedCol = info.normalizedPath;
  let rows: any[] = [];

  if (info.table === 'generic_documents') {
    const res = await db
      .prepare('SELECT * FROM generic_documents WHERE collection_name = ?')
      .bind(normalizedCol)
      .all<any>();
    rows = res.results || [];
  } else if (info.table === 'questions' && info.examSubId) {
    const res = await db
      .prepare('SELECT * FROM questions WHERE exam_id = ?')
      .bind(info.examSubId)
      .all<any>();
    rows = res.results || [];
  } else {
    // Push common equality filter to SQL when querying huge tables by email or id
    const emailEq = constraints.find(
      (c) => c.type === 'where' && c.op === '==' && c.field === 'email' && typeof c.value === 'string'
    );
    const examIdEq = constraints.find(
      (c) => c.type === 'where' && c.op === '==' && c.field === 'examId' && typeof c.value === 'string'
    );

    if (emailEq && (info.table === 'users' || info.table === 'students' || info.table === 'staff')) {
      const res = await db
        .prepare(`SELECT * FROM ${info.table} WHERE LOWER(email) = ?`)
        .bind(emailEq.value.toLowerCase().trim())
        .all<any>();
      rows = res.results || [];
    } else if (examIdEq && (info.table === 'questions' || info.table === 'exam_results')) {
      const res = await db
        .prepare(`SELECT * FROM ${info.table} WHERE exam_id = ?`)
        .bind(examIdEq.value)
        .all<any>();
      rows = res.results || [];
    } else {
      const res = await db.prepare(`SELECT * FROM ${info.table}`).all<any>();
      rows = res.results || [];
    }
  }

  let docs = rows.map((r) => rowToDoc(info.table, r)).filter(Boolean);

  // Apply where constraints in JS for full Firestore operator fidelity
  const wheres = constraints.filter((c) => c.type === 'where');
  for (const w of wheres) {
    docs = docs.filter((d) => matchesConstraint(d, w));
  }

  const orderBys = constraints.filter((c) => c.type === 'orderBy');
  for (const o of orderBys) {
    const { field, direction = 'asc' } = o;
    docs.sort((a, b) => {
      const valA = getNestedField(a, field);
      const valB = getNestedField(b, field);
      if (valA === undefined || valA === null) return direction === 'asc' ? 1 : -1;
      if (valB === undefined || valB === null) return direction === 'asc' ? -1 : 1;
      if (valA < valB) return direction === 'asc' ? -1 : 1;
      if (valA > valB) return direction === 'asc' ? 1 : -1;
      return 0;
    });
  }

  const limitVal = constraints.find((c) => c.type === 'limit');
  if (limitVal && typeof limitVal.value === 'number' && limitVal.value >= 0) {
    docs = docs.slice(0, limitVal.value);
  }

  return docs;
}

export async function upsertDocD1(
  db: D1Database,
  rawPath: string,
  data: any,
  merge: boolean = false
): Promise<any> {
  await ensureSupportTables(db);
  const info = resolvePathInfo(rawPath);
  if (!info.normalizedPath || !info.docId) {
    throw new Error('Invalid document path');
  }

  const now = new Date().toISOString();
  let canonicalId = info.docId;

  // Resolve canonical record without creating email duplicates or violating UNIQUE(email)
  let existing = await getDocD1(db, info.normalizedPath);
  if (!existing && (info.table === 'users' || info.table === 'students' || info.table === 'staff') && data?.email) {
    const emailNorm = String(data.email).toLowerCase().trim();
    const row = await db
      .prepare(`SELECT * FROM ${info.table} WHERE LOWER(email) = ? LIMIT 1`)
      .bind(emailNorm)
      .first<any>();
    if (row) {
      existing = rowToDoc(info.table, row);
      canonicalId = row.id;
    }
  }

  const payloadWithoutIdClash = { ...data };
  if (existing && canonicalId !== info.docId && info.table === 'users') {
    // Link new Firebase UID onto existing canonical user WITHOUT replacing canonical id/regNumber/role
    const existingLinks = Array.isArray(existing.linkedUids) ? existing.linkedUids : [];
    const linkedUids = Array.from(new Set([...existingLinks, canonicalId, info.docId]));
    payloadWithoutIdClash.firebaseUid = info.docId;
    payloadWithoutIdClash.linkedUids = linkedUids;
    delete payloadWithoutIdClash.uid;
    delete payloadWithoutIdClash.id;
  }

  const merged = merge && existing
    ? mergeDocData(existing, payloadWithoutIdClash)
    : { ...(existing || {}), ...payloadWithoutIdClash, id: canonicalId };

  if (!merged.id) merged.id = canonicalId;
  if (info.examSubId && !merged.examId) merged.examId = info.examSubId;
  const metaStr = JSON.stringify(merged);

  switch (info.table) {
    case 'users': {
      const email = String(merged.email || `${canonicalId}@local.sth`).toLowerCase().trim();
      const name = String(merged.name || merged.fullName || 'User');
      const role = String(merged.role || 'student');
      const approvalStatus = String(merged.approvalStatus || 'approved');
      const joinedAt = String(merged.joinedAt || merged.createdAt || now);
      const createdAt = String(merged.createdAt || joinedAt);

      await db.prepare(`
        INSERT INTO users (
          id, email, name, role, approval_status, department, school_id, school_name,
          reg_number, phone, avatar_url, password_hash, auth_provider, session_token,
          last_login_at, joined_at, created_at, updated_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          email = excluded.email,
          name = excluded.name,
          role = excluded.role,
          approval_status = excluded.approval_status,
          department = excluded.department,
          school_id = excluded.school_id,
          school_name = excluded.school_name,
          reg_number = excluded.reg_number,
          phone = excluded.phone,
          avatar_url = excluded.avatar_url,
          last_login_at = excluded.last_login_at,
          updated_at = excluded.updated_at,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        email,
        name,
        role,
        approvalStatus,
        String(merged.department || ''),
        String(merged.schoolId || ''),
        String(merged.schoolName || ''),
        String(merged.regNumber || merged.studentId || merged.staffId || ''),
        String(merged.phone || ''),
        String(merged.avatarUrl || merged.photoURL || ''),
        String(merged.passwordHash || ''),
        String(merged.authProvider || 'google'),
        String(merged.sessionToken || ''),
        String(merged.lastLoginAt || ''),
        joinedAt,
        createdAt,
        now,
        metaStr
      ).run();
      return { ...merged, id: canonicalId, uid: merged.uid || canonicalId };
    }

    case 'students': {
      const email = String(merged.email || `${canonicalId}@tonygistsmail.name.ng`).toLowerCase().trim();
      const fullName = String(merged.fullName || merged.name || 'Student');
      const createdAt = String(merged.createdAt || now);
      await db.prepare(`
        INSERT INTO students (
          id, student_id, full_name, email, department, class_level, school_id, school_name,
          passport_photo, signature, barcode_value, created_at, updated_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          student_id = excluded.student_id,
          full_name = excluded.full_name,
          email = excluded.email,
          department = excluded.department,
          class_level = excluded.class_level,
          school_id = excluded.school_id,
          school_name = excluded.school_name,
          passport_photo = excluded.passport_photo,
          signature = excluded.signature,
          barcode_value = excluded.barcode_value,
          updated_at = excluded.updated_at,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.studentId || merged.regNumber || ''),
        fullName,
        email,
        String(merged.department || ''),
        String(merged.level || merged.classLevel || ''),
        String(merged.schoolId || ''),
        String(merged.schoolName || ''),
        String(merged.passportPhoto || ''),
        String(merged.signature || ''),
        String(merged.barcodeValue || merged.studentId || ''),
        createdAt,
        now,
        metaStr
      ).run();
      return { ...merged, id: canonicalId };
    }

    case 'staff': {
      const email = String(merged.email || `${canonicalId}@local.sth`).toLowerCase().trim();
      const fullName = String(merged.fullName || merged.name || 'Staff Member');
      const createdAt = String(merged.createdAt || now);
      await db.prepare(`
        INSERT INTO staff (
          id, full_name, email, role, department, phone, workplace_address, passport_photo,
          created_at, updated_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          full_name = excluded.full_name,
          email = excluded.email,
          role = excluded.role,
          department = excluded.department,
          phone = excluded.phone,
          workplace_address = excluded.workplace_address,
          passport_photo = excluded.passport_photo,
          updated_at = excluded.updated_at,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        fullName,
        email,
        String(merged.role || 'staff'),
        String(merged.departmentName || merged.department || ''),
        String(merged.phone || ''),
        String(merged.workplaceAddress || merged.address || ''),
        String(merged.passportPhoto || ''),
        createdAt,
        now,
        metaStr
      ).run();
      return { ...merged, id: canonicalId };
    }

    case 'schools':
      await db.prepare(`
        INSERT INTO schools (id, name, code, address, logo_url, contact_email, created_at, updated_at, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          code = excluded.code,
          address = excluded.address,
          logo_url = excluded.logo_url,
          contact_email = excluded.contact_email,
          updated_at = excluded.updated_at,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.name || ''),
        String(merged.code || merged.schoolCode || ''),
        String(merged.address || ''),
        String(merged.logo || merged.logoUrl || ''),
        String(merged.email || merged.contactEmail || ''),
        String(merged.createdAt || now),
        now,
        metaStr
      ).run();
      return merged;

    case 'classes':
      await db.prepare(`
        INSERT INTO classes (id, name, code, school_id, created_at, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name, code = excluded.code, school_id = excluded.school_id, metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.name || canonicalId),
        String(merged.code || canonicalId),
        String(merged.schoolId || ''),
        String(merged.createdAt || now),
        metaStr
      ).run();
      return merged;

    case 'access_pins':
      await db.prepare(`
        INSERT INTO access_pins (
          id, pin_code, assigned_to_type, assigned_to_id, assigned_to_email, school_id,
          usage_limit, used_count, status, expires_at, notes, created_by, created_at,
          updated_at, used_by_json, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          pin_code = excluded.pin_code,
          assigned_to_type = excluded.assigned_to_type,
          assigned_to_id = excluded.assigned_to_id,
          assigned_to_email = excluded.assigned_to_email,
          school_id = excluded.school_id,
          usage_limit = excluded.usage_limit,
          used_count = excluded.used_count,
          status = excluded.status,
          expires_at = excluded.expires_at,
          notes = excluded.notes,
          updated_at = excluded.updated_at,
          used_by_json = excluded.used_by_json,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.pinCode || canonicalId).toUpperCase().trim(),
        String(merged.assignedToType || 'candidate'),
        String(merged.assignedToId || ''),
        String(merged.assignedToEmail || '').toLowerCase().trim(),
        String(merged.schoolId || ''),
        Number(merged.usageLimit) || 1,
        Number(merged.usedCount) || 0,
        String(merged.status || 'active'),
        String(merged.expiresAt || ''),
        String(merged.notes || ''),
        String(merged.createdBy || 'tonygists@gmail.com'),
        String(merged.createdAt || now),
        now,
        JSON.stringify(merged.usedBy || []),
        metaStr
      ).run();
      return merged;

    case 'certificates':
      await db.prepare(`
        INSERT INTO certificates (
          id, certificate_number, student_id, student_name, student_email, course_title,
          score_percent, grade, issue_date, issued_by, school_id, school_name, school_address,
          remarks, student_signature_url, student_passport_photo_url, certificate_pdf_url,
          r2_object_key, status, created_at, updated_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          certificate_number = excluded.certificate_number,
          student_id = excluded.student_id,
          student_name = excluded.student_name,
          student_email = excluded.student_email,
          course_title = excluded.course_title,
          score_percent = excluded.score_percent,
          grade = excluded.grade,
          issue_date = excluded.issue_date,
          school_id = excluded.school_id,
          school_name = excluded.school_name,
          school_address = excluded.school_address,
          remarks = excluded.remarks,
          student_signature_url = excluded.student_signature_url,
          student_passport_photo_url = excluded.student_passport_photo_url,
          certificate_pdf_url = excluded.certificate_pdf_url,
          r2_object_key = excluded.r2_object_key,
          status = excluded.status,
          updated_at = excluded.updated_at,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.certificateNumber || `TGH-${canonicalId}`).toUpperCase().trim(),
        String(merged.studentId || ''),
        String(merged.studentName || 'Candidate'),
        String(merged.studentEmail || '').toLowerCase().trim(),
        String(merged.courseTitle || 'Examination'),
        Number(merged.scorePercent) || 0,
        String(merged.grade || 'Pass'),
        String(merged.issueDate || now),
        String(merged.issuedBy || 'tonygists@gmail.com'),
        String(merged.schoolId || ''),
        String(merged.schoolName || ''),
        String(merged.schoolAddress || ''),
        String(merged.remarks || ''),
        String(merged.studentSignature || ''),
        String(merged.studentPassportPhoto || ''),
        String(merged.certificatePdfUrl || `/api/certificates/${canonicalId}/pdf`),
        String(merged.r2ObjectKey || merged.studentPassportPhotoMetadata?.objectKey || ''),
        String(merged.status || 'active'),
        String(merged.createdAt || now),
        now,
        metaStr
      ).run();
      return merged;

    case 'certificate_requests':
      await db.prepare(`
        INSERT INTO certificate_requests (
          id, candidate_name, candidate_email, phone, course_title, score_percent, grade,
          remarks, status, assigned_cert_number, submitted_at, reviewed_at, reviewed_by, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          candidate_name = excluded.candidate_name,
          candidate_email = excluded.candidate_email,
          phone = excluded.phone,
          course_title = excluded.course_title,
          score_percent = excluded.score_percent,
          grade = excluded.grade,
          remarks = excluded.remarks,
          status = excluded.status,
          assigned_cert_number = excluded.assigned_cert_number,
          reviewed_at = excluded.reviewed_at,
          reviewed_by = excluded.reviewed_by,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.fullName || merged.candidateName || 'Candidate'),
        String(merged.email || merged.candidateEmail || '').toLowerCase().trim(),
        String(merged.phone || ''),
        String(merged.courseTitle || ''),
        Number(merged.scorePercent) || 0,
        String(merged.grade || 'Pass'),
        String(merged.remarks || ''),
        String(merged.status || 'Pending'),
        String(merged.assignedCertNumber || ''),
        String(merged.createdAt || merged.submittedAt || now),
        String(merged.reviewedAt || ''),
        String(merged.reviewedBy || ''),
        metaStr
      ).run();
      return merged;

    case 'classrooms':
      await db.prepare(`
        INSERT INTO classrooms (
          id, code, title, description, subject, class_level, host_email, host_name,
          is_locked, status, is_deleted, scheduled_at, started_at, ended_at, deleted_at,
          deleted_by, created_at, updated_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          code = excluded.code,
          title = excluded.title,
          description = excluded.description,
          subject = excluded.subject,
          class_level = excluded.class_level,
          host_email = excluded.host_email,
          host_name = excluded.host_name,
          is_locked = excluded.is_locked,
          status = excluded.status,
          is_deleted = excluded.is_deleted,
          started_at = excluded.started_at,
          ended_at = excluded.ended_at,
          deleted_at = excluded.deleted_at,
          deleted_by = excluded.deleted_by,
          updated_at = excluded.updated_at,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.code || merged.classroomCode || `CLS-${canonicalId.slice(-4)}`).toUpperCase(),
        String(merged.title || 'Classroom'),
        String(merged.description || ''),
        String(merged.subject || ''),
        String(merged.level || merged.classLevel || ''),
        String(merged.hostEmail || merged.staffEmail || ''),
        String(merged.hostName || merged.staffName || ''),
        merged.isLocked ? 1 : 0,
        String(merged.status || 'scheduled'),
        merged.isDeleted ? 1 : 0,
        String(merged.scheduledAt || ''),
        String(merged.startedAt || ''),
        String(merged.endedAt || ''),
        String(merged.deletedAt || ''),
        String(merged.deletedBy || ''),
        String(merged.createdAt || now),
        now,
        metaStr
      ).run();
      return merged;

    case 'classroom_tombstones':
      await db.prepare(`
        INSERT OR REPLACE INTO classroom_tombstones (classroom_id, classroom_code, title, deleted_at, deleted_by, is_deleted)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.classroomCode || ''),
        String(merged.title || ''),
        String(merged.deletedAt || now),
        String(merged.deletedBy || 'Admin'),
        merged.isDeleted === false ? 0 : 1
      ).run();
      return merged;

    case 'classroom_materials':
      await db.prepare(`
        INSERT OR REPLACE INTO classroom_materials (
          id, classroom_id, title, description, file_url, file_type, content, linked_exam_id,
          uploaded_by, uploaded_by_name, uploaded_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.classroomId || ''),
        String(merged.title || 'Material'),
        String(merged.description || ''),
        String(merged.fileUrl || ''),
        String(merged.fileType || 'note'),
        String(merged.content || ''),
        String(merged.linkedExamId || ''),
        String(merged.uploadedBy || 'host'),
        String(merged.uploadedByName || 'Host'),
        String(merged.uploadedAt || now),
        metaStr
      ).run();
      return merged;

    case 'classroom_participants':
      await db.prepare(`
        INSERT OR REPLACE INTO classroom_participants (
          id, classroom_id, user_id, user_email, user_name, role, status, joined_at, last_seen_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.classroomId || ''),
        String(merged.userId || ''),
        String(merged.userEmail || ''),
        String(merged.userName || 'Participant'),
        String(merged.userRole || merged.role || 'student'),
        String(merged.status || 'online'),
        String(merged.joinedAt || now),
        String(merged.lastSeenAt || now),
        metaStr
      ).run();
      return merged;

    case 'exams':
      await db.prepare(`
        INSERT INTO exams (id, title, subject, class_level, duration_minutes, passing_score, status, created_by, created_at, updated_at, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          subject = excluded.subject,
          class_level = excluded.class_level,
          duration_minutes = excluded.duration_minutes,
          passing_score = excluded.passing_score,
          status = excluded.status,
          updated_at = excluded.updated_at,
          metadata_json = excluded.metadata_json
      `).bind(
        canonicalId,
        String(merged.title || 'Untitled Exam'),
        String(merged.subject || ''),
        String(merged.classLevel || merged.level || ''),
        Number(merged.durationMinutes) || 60,
        Number(merged.passingScore) || 50,
        String(merged.status || 'published'),
        String(merged.createdBy || ''),
        String(merged.createdAt || now),
        now,
        metaStr
      ).run();
      return merged;

    case 'questions':
      await db.prepare(`
        INSERT OR REPLACE INTO questions (
          id, exam_id, text, type, options_json, correct_option, correct_answer_text,
          points, explanation, created_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.examId || info.examSubId || ''),
        String(merged.text || ''),
        String(merged.type || 'mcq'),
        JSON.stringify(merged.options || []),
        String(merged.correctOption || ''),
        String(merged.correctAnswerText || ''),
        Number(merged.points) || 1,
        String(merged.explanation || ''),
        String(merged.createdAt || now),
        metaStr
      ).run();
      return merged;

    case 'exam_results':
      await db.prepare(`
        INSERT OR REPLACE INTO exam_results (
          id, exam_id, student_id, student_email, student_name, score, max_score,
          score_percent, passed, grade, feedback, completed_at, responses_json,
          transcript_pdf_url, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.examId || ''),
        String(merged.studentId || ''),
        String(merged.studentEmail || '').toLowerCase().trim(),
        String(merged.studentName || ''),
        Number(merged.score) || 0,
        Number(merged.maxScore) || 100,
        Number(merged.scorePercent) || 0,
        merged.passed ? 1 : 0,
        String(merged.grade || ''),
        String(merged.feedback || ''),
        String(merged.completedAt || now),
        JSON.stringify(merged.responses || {}),
        String(merged.transcriptPdfUrl || ''),
        metaStr
      ).run();
      return merged;

    case 'attendance':
      await db.prepare(`
        INSERT OR REPLACE INTO attendance (
          id, user_id, user_email, user_name, action, timestamp, latitude, longitude,
          distance_meters, location_status, device_info, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.userId || ''),
        String(merged.userEmail || ''),
        String(merged.userName || ''),
        String(merged.action || 'check-in'),
        String(merged.timestamp || now),
        merged.latitude ?? null,
        merged.longitude ?? null,
        merged.distanceMeters ?? null,
        String(merged.locationStatus || 'verified'),
        String(merged.deviceInfo || ''),
        metaStr
      ).run();
      return merged;

    case 'notifications':
      await db.prepare(`
        INSERT OR REPLACE INTO notifications (
          id, title, message, type, category, sender, target, created_at, read_by_json, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.title || 'Notification'),
        String(merged.message || ''),
        String(merged.type || 'info'),
        String(merged.category || 'general'),
        String(merged.sender || merged.senderId || 'system'),
        String(merged.target || merged.recipientId || merged.recipientEmail || 'all'),
        String(merged.createdAt || now),
        JSON.stringify(merged.readBy || []),
        metaStr
      ).run();
      return merged;

    case 'audit_logs':
      await db.prepare(`
        INSERT OR REPLACE INTO audit_logs (id, actor_email, action, target_resource, details, ip_address, timestamp, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.actorEmail || ''),
        String(merged.action || ''),
        String(merged.targetResource || ''),
        String(merged.details || ''),
        String(merged.ipAddress || ''),
        String(merged.timestamp || now),
        metaStr
      ).run();
      return merged;

    case 'chats':
      await db.prepare(`
        INSERT OR REPLACE INTO chats (id, room_id, sender_email, sender_name, message, created_at, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.roomId || 'global'),
        String(merged.senderEmail || ''),
        String(merged.senderName || 'User'),
        String(merged.message || merged.text || ''),
        String(merged.createdAt || now),
        metaStr
      ).run();
      return merged;

    case 'cbt_registrations':
      await db.prepare(`
        INSERT OR REPLACE INTO cbt_registrations (id, candidate_name, candidate_email, phone, exam_id, subject_combination, status, registered_at, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.candidateName || merged.fullName || ''),
        String(merged.candidateEmail || merged.email || ''),
        String(merged.phone || ''),
        String(merged.examId || ''),
        String(merged.subjectCombination || ''),
        String(merged.status || 'registered'),
        String(merged.registeredAt || merged.createdAt || now),
        metaStr
      ).run();
      return merged;

    case 'account_deletions':
      await db.prepare(`
        INSERT OR REPLACE INTO account_deletions (id, email, role, deleted_by, deleted_at, reason, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.email || '').toLowerCase().trim(),
        String(merged.role || ''),
        String(merged.deletedBy || 'admin'),
        String(merged.deletedAt || now),
        String(merged.reason || 'admin_deleted'),
        metaStr
      ).run();
      return merged;

    case 'fee_transactions':
      await db.prepare(`
        INSERT OR REPLACE INTO fee_transactions (
          id, reference, receipt_number, student_id, student_email, student_name,
          school_id, school_name, academic_session, term, amount, currency, status,
          payment_method, paid_at, r2_object_key, items_json, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.reference || canonicalId),
        String(merged.receiptNumber || ''),
        String(merged.studentId || merged.studentIdentifier || ''),
        String(merged.studentEmail || '').toLowerCase().trim(),
        String(merged.studentName || ''),
        String(merged.schoolId || merged.schoolIdentifier || ''),
        String(merged.schoolName || ''),
        String(merged.academicSession || ''),
        String(merged.term || ''),
        Number(merged.amount || merged.amountPaid) || 0,
        String(merged.currency || 'NGN'),
        String(merged.status || 'PAID'),
        String(merged.paymentMethod || ''),
        String(merged.paidAt || merged.createdAt || now),
        String(merged.r2ObjectKey || ''),
        JSON.stringify(merged.items || []),
        metaStr
      ).run();
      return merged;

    default: {
      const colName = info.segments.slice(0, -1).join('/');
      await db.prepare(`
        INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(info.normalizedPath, colName, canonicalId, metaStr, now).run();
      return merged;
    }
  }
}

export async function deleteDocD1(
  db: D1Database,
  rawPath: string,
  deletedBy: string = 'admin'
): Promise<boolean> {
  await ensureSupportTables(db);
  const info = resolvePathInfo(rawPath);
  if (!info.normalizedPath || !info.docId) return false;

  if (info.table === 'users') {
    const existing = await getDocD1(db, info.normalizedPath);
    if (existing?.email && existing.email.toLowerCase().trim() === 'tonygists@gmail.com') {
      throw new Error('Super Admin account cannot be deleted.');
    }
    if (existing) {
      await db.prepare(`
        INSERT OR REPLACE INTO account_deletions (id, email, role, deleted_by, deleted_at, reason, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        existing.id || info.docId,
        String(existing.email || '').toLowerCase().trim(),
        String(existing.role || ''),
        deletedBy,
        new Date().toISOString(),
        'admin_deleted',
        JSON.stringify({ deletedPath: info.normalizedPath, uid: existing.uid || existing.id })
      ).run();
    }
  }

  if (info.table === 'generic_documents') {
    const res = await db.prepare('DELETE FROM generic_documents WHERE path = ?').bind(info.normalizedPath).run();
    return Boolean(res.success && (res.meta?.changes || 0) > 0);
  }

  if (info.table === 'classroom_tombstones') {
    const res = await db.prepare('DELETE FROM classroom_tombstones WHERE classroom_id = ?').bind(info.docId).run();
    return Boolean(res.success && (res.meta?.changes || 0) > 0);
  }

  const res = await db.prepare(`DELETE FROM ${info.table} WHERE id = ?`).bind(info.docId).run();
  return Boolean(res.success && (res.meta?.changes || 0) > 0);
}
