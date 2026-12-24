/**
 * Cloudflare D1 Relational & Document Engine for Tony Gists SmartTest Hub
 *
 * Maps Firestore-style collection/document paths to the 22+ structured D1 tables
 * plus `generic_documents` fallback, preserving ALL existing records, roles,
 * registration numbers, and metadata_json fields.
 *
 * Strictly uses parameterized SQL (`?` + `.bind(...)`) with zero destructive DDL/reset calls.
 */

import { CANONICAL_COLLECTION_SEEDS_B64 } from './canonical-seed';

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

const supportTablesEnsuredDbs = new WeakSet<object>();

export async function ensureSupportTables(db: D1Database): Promise<void> {
  if (supportTablesEnsuredDbs.has(db)) return;
  try {
    // Purely additive CREATE TABLE IF NOT EXISTS — never drops or modifies existing tables
    const stmts = [
      db.prepare(`
        CREATE TABLE IF NOT EXISTS account_deletions (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL DEFAULT '',
          role TEXT DEFAULT '',
          deleted_by TEXT DEFAULT '',
          deleted_at TEXT NOT NULL,
          reason TEXT DEFAULT 'admin_deleted',
          metadata_json TEXT
        )
      `),
      db.prepare(`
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
      `),
      db.prepare(`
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
      `),
      db.prepare(`
        CREATE TABLE IF NOT EXISTS email_delivery_logs (
          id TEXT PRIMARY KEY,
          message_id TEXT DEFAULT '',
          recipient TEXT NOT NULL,
          subject TEXT NOT NULL,
          category TEXT NOT NULL,
          status TEXT NOT NULL,
          error TEXT DEFAULT '',
          retry_count INTEGER DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          payload_json TEXT DEFAULT '{}'
        )
      `),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_logs_status ON email_delivery_logs(status)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_logs_created ON email_delivery_logs(created_at)`),
      db.prepare(`
        CREATE TABLE IF NOT EXISTS countdown_events (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT DEFAULT '',
          category TEXT DEFAULT 'custom',
          target_date TEXT NOT NULL,
          timezone TEXT DEFAULT 'UTC',
          completion_message TEXT DEFAULT '',
          background_image_url TEXT DEFAULT '',
          theme TEXT DEFAULT 'dark',
          color_preset TEXT DEFAULT 'royal_aurora',
          custom_colors_json TEXT DEFAULT '{}',
          show_branding INTEGER DEFAULT 1,
          branding_text TEXT DEFAULT 'Powered by Tonygists',
          branding_url TEXT DEFAULT 'https://sth.tonygists.name.ng',
          status TEXT DEFAULT 'draft',
          is_active INTEGER DEFAULT 0,
          is_default INTEGER DEFAULT 0,
          publish_at TEXT DEFAULT '',
          target_domains_json TEXT DEFAULT '["*"]',
          layout_style TEXT DEFAULT 'hero_banner',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          created_by TEXT DEFAULT '',
          updated_by TEXT DEFAULT '',
          metadata_json TEXT DEFAULT '{}'
        )
      `),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_countdown_status ON countdown_events(status, is_active)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_countdown_default ON countdown_events(is_default)`),
      db.prepare(`
        CREATE TABLE IF NOT EXISTS promotional_popups (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          business_name TEXT NOT NULL DEFAULT '',
          headline TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          banner_image TEXT NOT NULL DEFAULT '',
          logo TEXT NOT NULL DEFAULT '',
          button_text TEXT NOT NULL DEFAULT 'Learn More',
          button_action_type TEXT NOT NULL DEFAULT 'WEBSITE',
          button_destination TEXT NOT NULL DEFAULT '',
          popup_status TEXT NOT NULL DEFAULT 'draft',
          is_enabled INTEGER NOT NULL DEFAULT 1,
          display_delay INTEGER NOT NULL DEFAULT 1500,
          display_frequency TEXT NOT NULL DEFAULT 'once_per_session',
          start_date TEXT DEFAULT '',
          end_date TEXT DEFAULT '',
          background_color TEXT NOT NULL DEFAULT '#FFFFFF',
          button_color TEXT NOT NULL DEFAULT '#DC2626',
          button_text_color TEXT NOT NULL DEFAULT '#FFFFFF',
          text_color TEXT NOT NULL DEFAULT '#0F172A',
          font_family TEXT NOT NULL DEFAULT 'Plus Jakarta Sans',
          max_width INTEGER NOT NULL DEFAULT 560,
          min_height INTEGER NOT NULL DEFAULT 0,
          border_radius INTEGER NOT NULL DEFAULT 18,
          open_in_new_tab INTEGER NOT NULL DEFAULT 1,
          priority INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          created_by TEXT DEFAULT '',
          updated_by TEXT DEFAULT ''
        )
      `),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_promotional_popups_status ON promotional_popups(popup_status, is_enabled, start_date, end_date)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_promotional_popups_updated ON promotional_popups(priority DESC, updated_at DESC)`),
      db.prepare(`
        CREATE TABLE IF NOT EXISTS student_attendance_sessions (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL DEFAULT '',
          school_name TEXT DEFAULT '',
          class_id TEXT NOT NULL DEFAULT '',
          class_name TEXT NOT NULL DEFAULT '',
          academic_session TEXT NOT NULL DEFAULT '',
          term TEXT NOT NULL DEFAULT '',
          attendance_date TEXT NOT NULL,
          teacher_id TEXT DEFAULT '',
          marked_by_email TEXT NOT NULL DEFAULT '',
          marked_by_name TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'submitted',
          submitted_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          total_enrolled INTEGER NOT NULL DEFAULT 0,
          total_present INTEGER NOT NULL DEFAULT 0,
          total_absent INTEGER NOT NULL DEFAULT 0,
          total_late INTEGER NOT NULL DEFAULT 0,
          total_excused INTEGER NOT NULL DEFAULT 0,
          notes TEXT DEFAULT '',
          metadata_json TEXT DEFAULT '{}',
          UNIQUE(school_id, class_id, academic_session, term, attendance_date)
        )
      `),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_stu_att_sess_lookup ON student_attendance_sessions(school_id, class_id, attendance_date)`),
      db.prepare(`
        CREATE TABLE IF NOT EXISTS student_attendance_records (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL DEFAULT '',
          school_id TEXT NOT NULL DEFAULT '',
          school_name TEXT DEFAULT '',
          class_id TEXT NOT NULL DEFAULT '',
          class_name TEXT NOT NULL DEFAULT '',
          academic_session TEXT NOT NULL DEFAULT '',
          term TEXT NOT NULL DEFAULT '',
          attendance_date TEXT NOT NULL,
          student_id TEXT NOT NULL,
          student_reg_number TEXT DEFAULT '',
          student_name TEXT NOT NULL DEFAULT '',
          student_email TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'P',
          remarks TEXT DEFAULT '',
          marked_by TEXT NOT NULL DEFAULT '',
          marked_by_name TEXT DEFAULT '',
          updated_by TEXT DEFAULT '',
          updated_by_name TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          client_mutation_id TEXT DEFAULT '',
          metadata_json TEXT DEFAULT '{}',
          UNIQUE(school_id, class_id, academic_session, term, attendance_date, student_id)
        )
      `),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_stu_att_rec_class_date ON student_attendance_records(school_id, class_id, attendance_date)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_stu_att_rec_student ON student_attendance_records(student_id, attendance_date)`),
      db.prepare(`
        CREATE TABLE IF NOT EXISTS student_attendance_audit_logs (
          id TEXT PRIMARY KEY,
          record_id TEXT NOT NULL DEFAULT '',
          session_id TEXT NOT NULL DEFAULT '',
          school_id TEXT NOT NULL DEFAULT '',
          class_id TEXT NOT NULL DEFAULT '',
          academic_session TEXT NOT NULL DEFAULT '',
          term TEXT NOT NULL DEFAULT '',
          attendance_date TEXT NOT NULL DEFAULT '',
          student_id TEXT NOT NULL DEFAULT '',
          student_name TEXT DEFAULT '',
          student_reg_number TEXT DEFAULT '',
          previous_status TEXT,
          new_status TEXT NOT NULL,
          corrected_by_email TEXT NOT NULL DEFAULT '',
          corrected_by_name TEXT DEFAULT '',
          corrected_at TEXT NOT NULL,
          reason TEXT DEFAULT '',
          action_type TEXT NOT NULL DEFAULT 'correct',
          metadata_json TEXT DEFAULT '{}'
        )
      `),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_stu_att_audit_lookup ON student_attendance_audit_logs(school_id, class_id, corrected_at)`),
      db.prepare(`
        CREATE TABLE IF NOT EXISTS school_academic_calendars (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL DEFAULT '',
          school_name TEXT DEFAULT '',
          academic_session TEXT NOT NULL DEFAULT '',
          term TEXT NOT NULL DEFAULT '',
          opening_date TEXT DEFAULT '',
          closing_date TEXT DEFAULT '',
          weekend_days_json TEXT DEFAULT '[0,6]',
          public_holidays_json TEXT DEFAULT '[]',
          school_holidays_json TEXT DEFAULT '[]',
          special_non_school_days_json TEXT DEFAULT '[]',
          allow_student_view INTEGER NOT NULL DEFAULT 1,
          low_attendance_threshold REAL NOT NULL DEFAULT 75,
          updated_by TEXT DEFAULT '',
          updated_at TEXT NOT NULL,
          metadata_json TEXT DEFAULT '{}',
          UNIQUE(school_id, academic_session, term)
        )
      `)
    ];

    if (typeof db.batch === 'function') {
      await db.batch(stmts);
    } else {
      for (const s of stmts) {
        await s.run();
      }
    }

    supportTablesEnsuredDbs.add(db);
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

export function normalizePinExpiryIso(rawExpires: any): string {
  if (!rawExpires) return '';
  const trimmed = String(rawExpires).trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59.999Z`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString();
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

function unwrapSeedMeta(rawMeta: any, rowId?: string): { meta: any; wasWrapped: boolean } {
  if (
    rawMeta &&
    typeof rawMeta === 'object' &&
    !Array.isArray(rawMeta) &&
    rawMeta.data &&
    typeof rawMeta.data === 'object' &&
    !Array.isArray(rawMeta.data) &&
    Object.keys(rawMeta).every((k) => k === 'id' || k === 'data')
  ) {
    const inner = rawMeta.data;
    return {
      meta: { ...inner, id: inner.id || rawMeta.id || rowId },
      wasWrapped: true
    };
  }
  return { meta: rawMeta && typeof rawMeta === 'object' ? rawMeta : {}, wasWrapped: false };
}

function rowToDoc(table: string, row: any): any {
  if (!row) return null;
  if (table === 'generic_documents') {
    const rawParsed = safeJsonParse(row.data_json, {});
    const { meta: parsed } = unwrapSeedMeta(rawParsed, row.doc_id);
    return { id: row.doc_id || parsed.id, ...parsed };
  }

  const { meta, wasWrapped } = unwrapSeedMeta(safeJsonParse(row.metadata_json, {}), row.id);
  const pick = (colVal: any, metaVal: any) =>
    metaVal !== undefined && metaVal !== null && metaVal !== '' ? metaVal : colVal;
  const isPlaceholderEmail = (em: any) =>
    typeof em === 'string' && (em.endsWith('@local.sth') || em === `${row.id}@tonygistsmail.name.ng`);

  switch (table) {
    case 'users': {
      const resolvedUserId = row.id || row.uid || meta.id || meta.uid || '';
      return {
        ...meta,
        id: resolvedUserId,
        uid: meta.uid || row.uid || resolvedUserId,
        email: (wasWrapped || isPlaceholderEmail(row.email) ? (meta.email || row.email || '') : (row.email || meta.email || '')).toLowerCase().trim(),
        name: pick(row.name === 'User' && meta.name ? meta.name : row.name, meta.name),
        role: wasWrapped && meta.role ? meta.role : (row.role || meta.role || 'student'),
        approvalStatus: wasWrapped && meta.approvalStatus ? meta.approvalStatus : (row.approval_status || meta.approvalStatus || 'approved'),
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
    }
    case 'students':
      return {
        ...meta,
        id: row.id,
        studentId: pick(row.student_id, meta.studentId),
        regNumber: meta.regNumber || row.student_id || '',
        fullName: pick(row.full_name === 'Candidate' && meta.fullName ? meta.fullName : row.full_name, meta.fullName),
        name: meta.name || meta.fullName || (row.full_name !== 'Candidate' ? row.full_name : '') || '',
        email: (wasWrapped || isPlaceholderEmail(row.email) ? (meta.email || row.email || '') : (row.email || meta.email || '')).toLowerCase().trim(),
        department: pick(row.department, meta.department),
        level: meta.level || row.class_level || '',
        classLevel: row.class_level || meta.classLevel || meta.level || '',
        schoolId: pick(row.school_id, meta.schoolId) || '',
        schoolName: pick(row.school_name, meta.schoolName) || '',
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
        fullName: pick(row.full_name === 'Staff Member' && meta.fullName ? meta.fullName : row.full_name, meta.fullName),
        name: meta.name || meta.fullName || (row.full_name !== 'Staff Member' ? row.full_name : '') || '',
        email: (wasWrapped || isPlaceholderEmail(row.email) ? (meta.email || row.email || '') : (row.email || meta.email || '')).toLowerCase().trim(),
        role: wasWrapped && meta.role ? meta.role : (row.role || meta.role || 'staff'),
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
        name: pick(row.name === 'School' && meta.name ? meta.name : row.name, meta.name),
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
        pinCode: (wasWrapped && meta.pinCode ? meta.pinCode : (row.pin_code || meta.pinCode || row.id)),
        assignedToType: (wasWrapped && meta.assignedToType ? meta.assignedToType : (row.assigned_to_type || meta.assignedToType || 'candidate')),
        assignedToId: pick(row.assigned_to_id, meta.assignedToId) ?? '',
        assignedToEmail: pick(row.assigned_to_email, meta.assignedToEmail) ?? '',
        schoolId: pick(row.school_id, meta.schoolId) ?? '',
        usageLimit: Number(wasWrapped ? (meta.usageLimit ?? row.usage_limit) : (row.usage_limit ?? meta.usageLimit ?? 1)) || 1,
        usedCount: Number(wasWrapped ? (meta.usedCount ?? row.used_count) : (row.used_count ?? meta.usedCount ?? 0)) || 0,
        status: wasWrapped && meta.status ? meta.status : (row.status || meta.status || 'active'),
        expiresAt: pick(row.expires_at, meta.expiresAt) ?? '',
        notes: pick(row.notes, meta.notes) ?? '',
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
    case 'exams': {
      const resolvedStatus = wasWrapped && meta.status ? meta.status : (row.status || meta.status || 'published');
      const resolvedIsActive =
        meta.isActive !== undefined
          ? Boolean(meta.isActive)
          : resolvedStatus !== 'inactive' && resolvedStatus !== 'draft';
      return {
        ...meta,
        id: row.id,
        title: pick(row.title === 'Examination' && meta.title ? meta.title : row.title, meta.title),
        subject: row.subject ?? meta.subject ?? '',
        classLevel: row.class_level ?? meta.classLevel ?? '',
        durationMinutes: row.duration_minutes ?? meta.durationMinutes ?? 60,
        passingScore: row.passing_score ?? meta.passingScore ?? 50,
        status: resolvedStatus,
        isActive: resolvedIsActive,
        createdBy: row.created_by ?? meta.createdBy ?? '',
        createdAt: meta.createdAt || row.created_at,
        updatedAt: row.updated_at || meta.updatedAt
      };
    }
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
    case 'exam_results': {
      const resolvedPercent = meta.percentage ?? meta.scorePercent ?? row.score_percent ?? 0;
      const resolvedTime = meta.submittedAt || meta.completedAt || row.completed_at;
      return {
        ...meta,
        id: row.id,
        examId: row.exam_id || meta.examId || '',
        studentId: row.student_id || meta.studentId || '',
        studentEmail: (row.student_email || meta.studentEmail || '').toLowerCase().trim(),
        studentName: row.student_name || meta.studentName || '',
        score: meta.score ?? row.score ?? 0,
        maxScore: meta.maxScore ?? row.max_score ?? 100,
        scorePercent: resolvedPercent,
        percentage: resolvedPercent,
        passed: Boolean(meta.passed ?? row.passed),
        grade: meta.grade || row.grade || '',
        feedback: meta.feedback || row.feedback || '',
        completedAt: resolvedTime,
        submittedAt: resolvedTime,
        responses: safeJsonParse(row.responses_json, meta.responses || {}),
        transcriptPdfUrl: row.transcript_pdf_url || meta.transcriptPdfUrl || ''
      };
    }
    case 'attendance':
      return {
        ...meta,
        id: row.id,
        userId: row.user_id || meta.userId || meta.studentId || '',
        studentId: meta.studentId || row.user_id || meta.userId || '',
        userEmail: row.user_email || meta.userEmail || meta.studentEmail || '',
        studentEmail: (meta.studentEmail || row.user_email || meta.userEmail || '').toLowerCase().trim(),
        userName: row.user_name || meta.userName || meta.studentName || '',
        studentName: meta.studentName || row.user_name || meta.userName || '',
        action: row.action || meta.action || meta.status || '',
        status: meta.status || row.action || 'present',
        userType: meta.userType || meta.role || 'student',
        role: meta.role || meta.userType || 'student',
        timestamp: meta.timestamp || meta.signInTime || row.timestamp,
        signInTime: meta.signInTime || meta.timestamp || row.timestamp,
        date: meta.date || (row.timestamp ? String(row.timestamp).slice(0, 10) : ''),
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
    access_pins: 'access_pins',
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
    results: 'exam_results',
    attendance: 'attendance',
    notifications: 'notifications',
    audit_logs: 'audit_logs',
    chats: 'chats',
    cbt_registrations: 'cbt_registrations',
    account_deletions: 'account_deletions',
    feeTransactions: 'fee_transactions',
    fee_transactions: 'fee_transactions'
  };

  const table = segments.length <= 2 && map[rootCol] ? map[rootCol] : 'generic_documents';
  return { normalizedPath, segments, table, docId };
}

const SINGLE_TABLE_DDL: Record<string, string> = {
  users: `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student', approval_status TEXT NOT NULL DEFAULT 'pending', department TEXT, school_id TEXT, school_name TEXT, reg_number TEXT, phone TEXT, avatar_url TEXT, password_hash TEXT, auth_provider TEXT DEFAULT 'google', session_token TEXT, last_login_at TEXT, joined_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata_json TEXT)`,
  access_pins: `CREATE TABLE IF NOT EXISTS access_pins (id TEXT PRIMARY KEY, pin_code TEXT UNIQUE NOT NULL, assigned_to_type TEXT NOT NULL DEFAULT 'candidate', assigned_to_id TEXT DEFAULT '', assigned_to_email TEXT DEFAULT '', school_id TEXT DEFAULT '', usage_limit INTEGER NOT NULL DEFAULT 1, used_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', expires_at TEXT DEFAULT '', notes TEXT DEFAULT '', created_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, used_by_json TEXT DEFAULT '[]', metadata_json TEXT)`,
  pin_redemptions: `CREATE TABLE IF NOT EXISTS pin_redemptions (id TEXT PRIMARY KEY, pin_code TEXT NOT NULL, user_email TEXT NOT NULL, redeemed_at TEXT NOT NULL, ip_address TEXT DEFAULT '', user_agent TEXT DEFAULT '', session_id TEXT DEFAULT '', metadata_json TEXT)`,
  certificates: `CREATE TABLE IF NOT EXISTS certificates (id TEXT PRIMARY KEY, certificate_number TEXT UNIQUE NOT NULL, student_id TEXT DEFAULT '', student_name TEXT NOT NULL, student_email TEXT NOT NULL, course_title TEXT NOT NULL, score_percent REAL DEFAULT 0, grade TEXT DEFAULT 'Pass', issue_date TEXT NOT NULL, issued_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com', school_id TEXT DEFAULT '', school_name TEXT DEFAULT '', school_address TEXT DEFAULT '', remarks TEXT DEFAULT '', student_signature_url TEXT DEFAULT '', student_passport_photo_url TEXT DEFAULT '', certificate_pdf_url TEXT DEFAULT '', r2_object_key TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata_json TEXT)`,
  certificate_requests: `CREATE TABLE IF NOT EXISTS certificate_requests (id TEXT PRIMARY KEY, candidate_name TEXT NOT NULL, candidate_email TEXT NOT NULL, phone TEXT DEFAULT '', course_title TEXT NOT NULL, score_percent REAL, grade TEXT, remarks TEXT, status TEXT NOT NULL DEFAULT 'pending', assigned_cert_number TEXT DEFAULT '', submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewed_by TEXT, metadata_json TEXT)`,
  classrooms: `CREATE TABLE IF NOT EXISTS classrooms (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, title TEXT NOT NULL, description TEXT DEFAULT '', subject TEXT DEFAULT '', class_level TEXT DEFAULT '', host_email TEXT DEFAULT '', host_name TEXT DEFAULT '', is_locked INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'scheduled', is_deleted INTEGER NOT NULL DEFAULT 0, scheduled_at TEXT DEFAULT '', started_at TEXT DEFAULT '', ended_at TEXT DEFAULT '', deleted_at TEXT DEFAULT '', deleted_by TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata_json TEXT)`,
  classroom_tombstones: `CREATE TABLE IF NOT EXISTS classroom_tombstones (classroom_id TEXT PRIMARY KEY, classroom_code TEXT DEFAULT '', title TEXT DEFAULT '', deleted_at TEXT NOT NULL, deleted_by TEXT DEFAULT '', is_deleted INTEGER NOT NULL DEFAULT 1)`,
  classroom_materials: `CREATE TABLE IF NOT EXISTS classroom_materials (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT DEFAULT '', file_url TEXT DEFAULT '', file_type TEXT DEFAULT 'note', content TEXT DEFAULT '', linked_exam_id TEXT DEFAULT '', uploaded_by TEXT DEFAULT 'host', uploaded_by_name TEXT DEFAULT 'Host', uploaded_at TEXT NOT NULL, metadata_json TEXT)`,
  classroom_participants: `CREATE TABLE IF NOT EXISTS classroom_participants (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, user_id TEXT DEFAULT '', user_email TEXT NOT NULL, user_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student', status TEXT NOT NULL DEFAULT 'active', joined_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, metadata_json TEXT)`,
  schools: `CREATE TABLE IF NOT EXISTS schools (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT DEFAULT '', address TEXT DEFAULT '', logo_url TEXT DEFAULT '', contact_email TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
  classes: `CREATE TABLE IF NOT EXISTS classes (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL, school_id TEXT DEFAULT '', created_at TEXT DEFAULT '', metadata_json TEXT)`,
  students: `CREATE TABLE IF NOT EXISTS students (id TEXT PRIMARY KEY, student_id TEXT DEFAULT '', full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, department TEXT DEFAULT '', class_level TEXT DEFAULT '', school_id TEXT DEFAULT '', school_name TEXT DEFAULT '', passport_photo TEXT DEFAULT '', signature TEXT DEFAULT '', barcode_value TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
  staff: `CREATE TABLE IF NOT EXISTS staff (id TEXT PRIMARY KEY, full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, role TEXT DEFAULT 'staff', department TEXT DEFAULT '', phone TEXT DEFAULT '', workplace_address TEXT DEFAULT '', passport_photo TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
  exams: `CREATE TABLE IF NOT EXISTS exams (id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT DEFAULT '', class_level TEXT DEFAULT '', duration_minutes INTEGER DEFAULT 60, passing_score INTEGER DEFAULT 50, status TEXT DEFAULT 'published', created_by TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
  questions: `CREATE TABLE IF NOT EXISTS questions (id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, text TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'mcq', options_json TEXT DEFAULT '[]', correct_option TEXT DEFAULT '', correct_answer_text TEXT DEFAULT '', points REAL DEFAULT 1, explanation TEXT DEFAULT '', created_at TEXT NOT NULL, metadata_json TEXT)`,
  exam_results: `CREATE TABLE IF NOT EXISTS exam_results (id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, student_id TEXT DEFAULT '', student_email TEXT NOT NULL, student_name TEXT DEFAULT '', score REAL DEFAULT 0, max_score REAL DEFAULT 100, score_percent REAL DEFAULT 0, passed INTEGER DEFAULT 0, grade TEXT DEFAULT '', feedback TEXT DEFAULT '', completed_at TEXT NOT NULL, responses_json TEXT DEFAULT '{}', transcript_pdf_url TEXT DEFAULT '', metadata_json TEXT)`,
  attendance: `CREATE TABLE IF NOT EXISTS attendance (id TEXT PRIMARY KEY, user_id TEXT DEFAULT '', user_email TEXT NOT NULL, user_name TEXT DEFAULT '', action TEXT NOT NULL, timestamp TEXT NOT NULL, latitude REAL, longitude REAL, distance_meters REAL, location_status TEXT DEFAULT 'verified', device_info TEXT DEFAULT '', metadata_json TEXT)`,
  notifications: `CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, title TEXT NOT NULL, message TEXT NOT NULL, type TEXT DEFAULT 'info', category TEXT DEFAULT 'general', sender TEXT DEFAULT 'system', target TEXT DEFAULT 'all', created_at TEXT NOT NULL, read_by_json TEXT DEFAULT '[]', metadata_json TEXT)`,
  audit_logs: `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, actor_email TEXT NOT NULL, action TEXT NOT NULL, target_resource TEXT DEFAULT '', details TEXT DEFAULT '', ip_address TEXT DEFAULT '', timestamp TEXT NOT NULL, metadata_json TEXT)`,
  chats: `CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, sender_email TEXT NOT NULL, sender_name TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, metadata_json TEXT)`,
  cbt_registrations: `CREATE TABLE IF NOT EXISTS cbt_registrations (id TEXT PRIMARY KEY, candidate_name TEXT NOT NULL, candidate_email TEXT NOT NULL, phone TEXT DEFAULT '', exam_id TEXT DEFAULT '', subject_combination TEXT DEFAULT '', status TEXT DEFAULT 'registered', registered_at TEXT NOT NULL, metadata_json TEXT)`,
  account_deletions: `CREATE TABLE IF NOT EXISTS account_deletions (id TEXT PRIMARY KEY, email TEXT NOT NULL DEFAULT '', role TEXT DEFAULT '', deleted_by TEXT DEFAULT '', deleted_at TEXT NOT NULL, reason TEXT DEFAULT 'admin_deleted', metadata_json TEXT)`,
  fee_transactions: `CREATE TABLE IF NOT EXISTS fee_transactions (id TEXT PRIMARY KEY, reference TEXT UNIQUE NOT NULL, receipt_number TEXT DEFAULT '', student_id TEXT DEFAULT '', student_email TEXT NOT NULL DEFAULT '', student_name TEXT DEFAULT '', school_id TEXT DEFAULT '', school_name TEXT DEFAULT '', academic_session TEXT DEFAULT '', term TEXT DEFAULT '', amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'NGN', status TEXT NOT NULL DEFAULT 'PAID', payment_method TEXT DEFAULT '', paid_at TEXT NOT NULL, r2_object_key TEXT DEFAULT '', items_json TEXT DEFAULT '[]', metadata_json TEXT)`,
  fee_structures: `CREATE TABLE IF NOT EXISTS fee_structures (id TEXT PRIMARY KEY, school_id TEXT DEFAULT '', school_name TEXT DEFAULT '', class_level TEXT DEFAULT '', academic_session TEXT DEFAULT '', term TEXT DEFAULT '', total_amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'NGN', items_json TEXT DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata_json TEXT)`,
  email_delivery_logs: `CREATE TABLE IF NOT EXISTS email_delivery_logs (id TEXT PRIMARY KEY, message_id TEXT DEFAULT '', recipient TEXT NOT NULL, subject TEXT NOT NULL, category TEXT NOT NULL, status TEXT NOT NULL, error TEXT DEFAULT '', retry_count INTEGER DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, payload_json TEXT DEFAULT '{}')`,
  generic_documents: `CREATE TABLE IF NOT EXISTS generic_documents (path TEXT PRIMARY KEY, collection_name TEXT NOT NULL, doc_id TEXT NOT NULL, data_json TEXT NOT NULL, updated_at TEXT NOT NULL)`
};

function isMissingSchemaError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('no such table') || msg.includes('no such column') || msg.includes('has no column named');
}

async function ensureSingleTableWithColumnsD1(db: D1Database, tableName: string): Promise<void> {
  const ddl = SINGLE_TABLE_DDL[tableName];
  if (ddl) {
    await db.prepare(ddl).run().catch(() => {});
  }
  const cols = TABLE_ADDITIVE_COLUMNS[tableName];
  if (!cols || cols.length === 0) return;
  try {
    const infoRes = await db.prepare(`PRAGMA table_info(${tableName})`).all<any>();
    const existingCols = new Set((infoRes.results || []).map((r: any) => String(r.name || '').toLowerCase()));
    const missingAlters = cols
      .filter(([colName]) => !existingCols.has(colName.toLowerCase()))
      .map(([colName, colDef]) => db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef}`));
    if (missingAlters.length > 0) {
      if (typeof db.batch === 'function') {
        await db.batch(missingAlters).catch(() => {});
      } else {
        for (const s of missingAlters) {
          await s.run().catch(() => {});
        }
      }
    }
  } catch {}
}

export async function getDocD1(
  db: D1Database,
  rawPath: string,
  allowLazySeed: boolean = false
): Promise<any | null> {
  if (allowLazySeed) {
    await ensureCollectionSeededD1(db, rawPath);
  }
  const info = resolvePathInfo(rawPath);
  if (!info.normalizedPath || !info.docId) return null;

  const runGetDoc = async () => {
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

    let row: any = null;
    if (info.table === 'users') {
      try {
        row = await db
          .prepare(`SELECT * FROM users WHERE id = ? OR uid = ? LIMIT 1`)
          .bind(info.docId, info.docId)
          .first<any>();
      } catch {
        row = await db
          .prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
          .bind(info.docId)
          .first<any>()
          .catch(async () => {
            return await db.prepare(`SELECT * FROM users WHERE uid = ? LIMIT 1`).bind(info.docId).first<any>().catch(() => null);
          });
      }
    } else {
      row = await db
        .prepare(`SELECT * FROM ${info.table} WHERE id = ?`)
        .bind(info.docId)
        .first<any>();
    }

    // Fallback UID linkage for users (if Firebase UID changed or differs from canonical users.id)
    if (!row && info.table === 'users') {
      row = await db
        .prepare(
          `SELECT * FROM users WHERE json_extract(metadata_json, '$.firebaseUid') = ? OR json_extract(metadata_json, '$.uid') = ? LIMIT 1`
        )
        .bind(info.docId, info.docId)
        .first<any>()
        .catch(() => null);
    }

    return rowToDoc(info.table, row);
  };

  try {
    return await runGetDoc();
  } catch (err: any) {
    if (isMissingSchemaError(err)) {
      await ensureSingleTableWithColumnsD1(db, info.table);
      return await runGetDoc().catch(() => null);
    }
    throw err;
  }
}

export async function queryCollectionD1(
  db: D1Database,
  colPath: string,
  constraints: any[] = [],
  allowLazySeed: boolean = false
): Promise<any[]> {
  if (allowLazySeed) {
    await ensureCollectionSeededD1(db, colPath);
  }
  const info = resolvePathInfo(colPath);
  const normalizedCol = info.normalizedPath;
  return await _executeQueryCollectionD1(db, info, normalizedCol, constraints);
}

async function _executeQueryCollectionD1(
  db: D1Database,
  info: ReturnType<typeof resolvePathInfo>,
  normalizedCol: string,
  constraints: any[]
): Promise<any[]> {
  return await (async () => {
    const execQueryRows = async (): Promise<any[]> => {
      if (info.table === 'generic_documents') {
        const res = await db
          .prepare('SELECT * FROM generic_documents WHERE collection_name = ?')
          .bind(normalizedCol)
          .all<any>();
        return res.results || [];
      }
      if (info.table === 'questions' && info.examSubId) {
        const res = await db
          .prepare('SELECT * FROM questions WHERE exam_id = ?')
          .bind(info.examSubId)
          .all<any>();
        return res.results || [];
      }

      const wheres = constraints.filter((c) => c.type === 'where' && c.op === '==');
      const findEq = (fields: string[]) =>
        wheres.find((w) => fields.includes(w.field) && w.value !== undefined && w.value !== null && w.value !== '');

      const emailEq = findEq(['email']);
      const stuEmailEq = findEq(['studentEmail', 'student_email']);
      const assignedEmailEq = findEq(['assignedToEmail', 'assigned_to_email']);
      const stuIdEq = findEq(['studentId', 'regNumber', 'student_id']);
      const certNumEq = findEq(['certificateNumber', 'certificate_number']);
      const pinCodeEq = findEq(['pinCode', 'pin_code']);
      const examIdEq = findEq(['examId', 'exam_id']);
      const schoolIdEq = findEq(['schoolId', 'school_id']);
      const roomIdEq = findEq(['roomId', 'classroomId']);

      if (emailEq && (info.table === 'users' || info.table === 'students' || info.table === 'staff')) {
        const res = await db
          .prepare(`SELECT * FROM ${info.table} WHERE LOWER(email) = ?`)
          .bind(String(emailEq.value).toLowerCase().trim())
          .all<any>();
        return res.results || [];
      }
      if (stuEmailEq && (info.table === 'certificates' || info.table === 'exam_results' || info.table === 'fee_transactions')) {
        const res = await db
          .prepare(`SELECT * FROM ${info.table} WHERE LOWER(student_email) = ?`)
          .bind(String(stuEmailEq.value).toLowerCase().trim())
          .all<any>();
        return res.results || [];
      }
      if (stuIdEq && info.table === 'students') {
        const normSid = String(stuIdEq.value).toUpperCase().trim();
        const res = await db
          .prepare(`SELECT * FROM students WHERE UPPER(TRIM(student_id)) = ? OR id = ?`)
          .bind(normSid, String(stuIdEq.value).trim())
          .all<any>();
        return res.results || [];
      }
      if (stuIdEq && (info.table === 'exam_results' || info.table === 'certificates' || info.table === 'fee_transactions')) {
        const res = await db
          .prepare(`SELECT * FROM ${info.table} WHERE student_id = ?`)
          .bind(String(stuIdEq.value).trim())
          .all<any>();
        return res.results || [];
      }
      if (certNumEq && info.table === 'certificates') {
        const res = await db
          .prepare(`SELECT * FROM certificates WHERE UPPER(TRIM(certificate_number)) = ?`)
          .bind(String(certNumEq.value).toUpperCase().trim())
          .all<any>();
        return res.results || [];
      }
      if (pinCodeEq && info.table === 'access_pins') {
        const res = await db
          .prepare(`SELECT * FROM access_pins WHERE UPPER(TRIM(pin_code)) = ?`)
          .bind(String(pinCodeEq.value).toUpperCase().trim())
          .all<any>();
        return res.results || [];
      }
      if (assignedEmailEq && info.table === 'access_pins') {
        const res = await db
          .prepare(`SELECT * FROM access_pins WHERE LOWER(assigned_to_email) = ?`)
          .bind(String(assignedEmailEq.value).toLowerCase().trim())
          .all<any>();
        return res.results || [];
      }
      if (examIdEq && (info.table === 'questions' || info.table === 'exam_results')) {
        const res = await db
          .prepare(`SELECT * FROM ${info.table} WHERE exam_id = ?`)
          .bind(String(examIdEq.value).trim())
          .all<any>();
        return res.results || [];
      }
      if (roomIdEq && info.table === 'chats') {
        const res = await db
          .prepare(`SELECT * FROM chats WHERE room_id = ?`)
          .bind(String(roomIdEq.value).trim())
          .all<any>();
        return res.results || [];
      }
      if (schoolIdEq && (info.table === 'students' || info.table === 'classes' || info.table === 'fee_transactions')) {
        const res = await db
          .prepare(`SELECT * FROM ${info.table} WHERE school_id = ?`)
          .bind(String(schoolIdEq.value).trim())
          .all<any>();
        return res.results || [];
      }

      const res = await db.prepare(`SELECT * FROM ${info.table}`).all<any>();
      return res.results || [];
    };

    let rows: any[] = [];
    try {
      rows = await execQueryRows();
    } catch (err: any) {
      if (isMissingSchemaError(err)) {
        await ensureSingleTableWithColumnsD1(db, info.table);
        rows = await execQueryRows().catch(() => []);
      } else {
        throw err;
      }
    }

    let docs = rows.map((r) => rowToDoc(info.table, r)).filter(Boolean);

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
  })();
}

export async function upsertDocD1(
  db: D1Database,
  rawPath: string,
  data: any,
  merge: boolean = false,
  _skipSeedCheck: boolean = false
): Promise<any> {
  const info = resolvePathInfo(rawPath);
  if (!info.normalizedPath || !info.docId) {
    throw new Error('Invalid document path');
  }

  const now = new Date().toISOString();
  let canonicalId = info.docId;

  // Resolve canonical record safely without triggering full-schema DDL
  let existing = await getDocD1(db, info.normalizedPath, false).catch(async (err) => {
    if (isMissingSchemaError(err)) {
      await ensureSingleTableWithColumnsD1(db, info.table);
      return await getDocD1(db, info.normalizedPath, false);
    }
    throw err;
  });
  if (!existing && (info.table === 'users' || info.table === 'students' || info.table === 'staff') && data?.email) {
    const emailNorm = String(data.email).toLowerCase().trim();
    const row = await db
      .prepare(`SELECT * FROM ${info.table} WHERE LOWER(email) = ? LIMIT 1`)
      .bind(emailNorm)
      .first<any>();
    if (row) {
      existing = rowToDoc(info.table, row);
      canonicalId = row.id || row.uid || canonicalId;
    }
  }
  if (!existing && info.table === 'students' && (data?.studentId || data?.regNumber)) {
    const sidNorm = String(data.studentId || data.regNumber).toUpperCase().trim();
    if (sidNorm) {
      const row = await db
        .prepare(`SELECT * FROM students WHERE UPPER(TRIM(student_id)) = ? LIMIT 1`)
        .bind(sidNorm)
        .first<any>();
      if (row) {
        existing = rowToDoc('students', row);
        canonicalId = row.id;
      }
    }
  }

  const payloadWithoutIdClash = { ...data };
  // Remove undefined values cleanly so partial merges never blank existing fields
  for (const k of Object.keys(payloadWithoutIdClash)) {
    if (payloadWithoutIdClash[k] === undefined) {
      delete payloadWithoutIdClash[k];
    }
  }

  if (existing && canonicalId !== info.docId && info.table === 'users') {
    // Link new Firebase UID onto existing canonical user WITHOUT replacing canonical id/regNumber/role
    const existingLinks = Array.isArray(existing.linkedUids) ? existing.linkedUids : [];
    const linkedUids = Array.from(new Set([...existingLinks, canonicalId, info.docId]));
    payloadWithoutIdClash.firebaseUid = info.docId;
    payloadWithoutIdClash.linkedUids = linkedUids;
    delete payloadWithoutIdClash.uid;
    delete payloadWithoutIdClash.id;
  }

  if (existing && info.table === 'students') {
    if (payloadWithoutIdClash.passportPhoto === '') delete payloadWithoutIdClash.passportPhoto;
    if (payloadWithoutIdClash.signature === '') delete payloadWithoutIdClash.signature;
    if (payloadWithoutIdClash.studentId === '') delete payloadWithoutIdClash.studentId;
    if (!payloadWithoutIdClash.passportPhotoMetadata && existing.passportPhotoMetadata) {
      payloadWithoutIdClash.passportPhotoMetadata = existing.passportPhotoMetadata;
    }
    if (!payloadWithoutIdClash.signatureMetadata && existing.signatureMetadata) {
      payloadWithoutIdClash.signatureMetadata = existing.signatureMetadata;
    }
  }

  const merged = merge && existing
    ? mergeDocData(existing, payloadWithoutIdClash)
    : { ...(existing || {}), ...payloadWithoutIdClash, id: canonicalId };

  if (!merged.id) merged.id = canonicalId;
  if (info.examSubId && !merged.examId) merged.examId = info.examSubId;
  const metaStr = JSON.stringify(merged);

  const runUpsert = async (): Promise<any> => {
  switch (info.table) {
    case 'users': {
      const email = String(merged.email || `${canonicalId}@local.sth`).toLowerCase().trim();
      const name = String(merged.name || merged.fullName || 'User');
      const role = String(merged.role || 'student');
      const approvalStatus = String(merged.approvalStatus || 'approved');
      const joinedAt = String(merged.joinedAt || merged.createdAt || now);
      const createdAt = String(merged.createdAt || joinedAt);

      try {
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
      } catch {
        const updateRes = await db.prepare(`
          UPDATE users SET
            email = ?, name = ?, role = ?, approval_status = ?,
            department = ?, school_id = ?, school_name = ?, reg_number = ?,
            phone = ?, avatar_url = ?, updated_at = ?, metadata_json = ?
          WHERE id = ? OR uid = ?
        `).bind(
          email, name, role, approvalStatus,
          String(merged.department || ''), String(merged.schoolId || ''), String(merged.schoolName || ''), String(merged.regNumber || merged.studentId || merged.staffId || ''),
          String(merged.phone || ''), String(merged.avatarUrl || merged.photoURL || ''), now, metaStr,
          canonicalId, canonicalId
        ).run().catch(() => ({ meta: { changes: 0 } }));

        if (!updateRes || !updateRes.meta || updateRes.meta.changes === 0) {
          await db.prepare(`
            INSERT INTO users (id, uid, email, name, role) VALUES (?, ?, ?, ?, ?)
          `).bind(canonicalId, canonicalId, email, name, role).run().catch(async () => {
            await db.prepare(`
              INSERT INTO users (uid, email, name, role) VALUES (?, ?, ?, ?)
            `).bind(canonicalId, email, name, role).run().catch(() => {});
          });
        }
      }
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

    case 'access_pins': {
      const pinCodeVal = String(merged.pinCode || canonicalId).toUpperCase().trim();
      const normalizedExpires = normalizePinExpiryIso(merged.expiresAt);
      merged.expiresAt = normalizedExpires;
      merged.pinCode = pinCodeVal;
      merged.usageLimit = Math.max(1, Number(merged.usageLimit) || 1);
      merged.usedCount = Math.max(0, Number(merged.usedCount) || 0);
      merged.usedBy = Array.isArray(merged.usedBy) ? merged.usedBy : [];
      merged.status = String(merged.status || 'active');
      merged.assignedToType = String(merged.assignedToType || 'general');
      merged.assignedToEmail = String(merged.assignedToEmail || '').toLowerCase().trim();
      merged.notes = String(merged.notes || '');
      merged.createdBy = String(merged.createdBy || 'tonygists@gmail.com').toLowerCase().trim();
      merged.createdAt = String(merged.createdAt || now);
      merged.updatedAt = String(merged.updatedAt || now);
      const pinMetaStr = JSON.stringify(merged);

      const executeAccessPinUpsert = async () => {
        if (!existing || existing.pinCode !== pinCodeVal) {
          await db.prepare('DELETE FROM access_pins WHERE (id = ? OR pin_code = ?) AND id != ?')
            .bind(canonicalId, pinCodeVal, canonicalId)
            .run()
            .catch(() => {});
        }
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
            created_by = excluded.created_by,
            updated_at = excluded.updated_at,
            used_by_json = excluded.used_by_json,
            metadata_json = excluded.metadata_json
        `).bind(
          canonicalId,
          pinCodeVal,
          merged.assignedToType,
          String(merged.assignedToId || ''),
          merged.assignedToEmail,
          String(merged.schoolId || ''),
          merged.usageLimit,
          merged.usedCount,
          merged.status,
          normalizedExpires,
          merged.notes,
          merged.createdBy,
          merged.createdAt,
          merged.updatedAt,
          JSON.stringify(merged.usedBy),
          pinMetaStr
        ).run();
      };

      try {
        await executeAccessPinUpsert();
      } catch (pinErr: any) {
        if (isMissingSchemaError(pinErr)) {
          await ensureSingleTableWithColumnsD1(db, 'access_pins');
          await executeAccessPinUpsert();
        } else {
          throw pinErr;
        }
      }
      return { ...merged, id: canonicalId, pinCode: pinCodeVal };
    }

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
        INSERT INTO questions (
          id, exam_id, text, type, options_json, correct_option, correct_answer_text,
          points, explanation, created_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          exam_id = excluded.exam_id,
          text = excluded.text,
          type = excluded.type,
          options_json = excluded.options_json,
          correct_option = excluded.correct_option,
          correct_answer_text = excluded.correct_answer_text,
          points = excluded.points,
          explanation = excluded.explanation,
          metadata_json = excluded.metadata_json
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

    case 'exam_results': {
      const scorePercentVal = Number(merged.scorePercent ?? merged.percentage) || 0;
      const completedAtVal = String(merged.completedAt || merged.submittedAt || merged.date || now);
      merged.scorePercent = scorePercentVal;
      merged.percentage = scorePercentVal;
      merged.completedAt = completedAtVal;
      merged.submittedAt = merged.submittedAt || completedAtVal;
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
        scorePercentVal,
        merged.passed ? 1 : 0,
        String(merged.grade || ''),
        String(merged.feedback || merged.remarks || ''),
        completedAtVal,
        JSON.stringify(merged.responses || {}),
        String(merged.transcriptPdfUrl || ''),
        JSON.stringify(merged)
      ).run();
      return merged;
    }

    case 'attendance':
      await db.prepare(`
        INSERT OR REPLACE INTO attendance (
          id, user_id, user_email, user_name, action, timestamp, latitude, longitude,
          distance_meters, location_status, device_info, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        canonicalId,
        String(merged.userId || merged.studentId || ''),
        String(merged.userEmail || merged.studentEmail || merged.email || '').toLowerCase().trim(),
        String(merged.userName || merged.studentName || merged.name || ''),
        String(merged.action || merged.status || 'check-in'),
        String(merged.timestamp || merged.signInTime || merged.date || now),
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
  };

  try {
    return await runUpsert();
  } catch (upsertErr: any) {
    if (isMissingSchemaError(upsertErr)) {
      await ensureSingleTableWithColumnsD1(db, info.table);
      return await runUpsert();
    }
    throw upsertErr;
  }
}

export async function deleteDocD1(
  db: D1Database,
  rawPath: string,
  deletedBy: string = 'admin'
): Promise<boolean> {
  const info = resolvePathInfo(rawPath);
  if (!info.normalizedPath || !info.docId) return false;

  if (info.table === 'users') {
    const existing = await getDocD1(db, info.normalizedPath);
    if (existing?.email && existing.email.toLowerCase().trim() === 'tonygists@gmail.com') {
      throw new Error('Super Admin account cannot be deleted.');
    }
    if (existing) {
      const insertDeletion = () =>
        db.prepare(`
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
      await insertDeletion().catch(async (err) => {
        if (isMissingSchemaError(err)) {
          await ensureSingleTableWithColumnsD1(db, 'account_deletions');
          await insertDeletion();
        }
      });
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

async function ensureAccessPinsColumnsD1(db: D1Database): Promise<void> {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS access_pins (id TEXT PRIMARY KEY, pin_code TEXT UNIQUE NOT NULL, assigned_to_type TEXT NOT NULL DEFAULT 'candidate', assigned_to_id TEXT DEFAULT '', assigned_to_email TEXT DEFAULT '', school_id TEXT DEFAULT '', usage_limit INTEGER NOT NULL DEFAULT 1, used_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', expires_at TEXT DEFAULT '', notes TEXT DEFAULT '', created_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, used_by_json TEXT DEFAULT '[]', metadata_json TEXT)`
  ).run();

  const alterColumns = [
    `ALTER TABLE access_pins ADD COLUMN assigned_to_type TEXT NOT NULL DEFAULT 'candidate'`,
    `ALTER TABLE access_pins ADD COLUMN assigned_to_id TEXT DEFAULT ''`,
    `ALTER TABLE access_pins ADD COLUMN assigned_to_email TEXT DEFAULT ''`,
    `ALTER TABLE access_pins ADD COLUMN school_id TEXT DEFAULT ''`,
    `ALTER TABLE access_pins ADD COLUMN usage_limit INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE access_pins ADD COLUMN used_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE access_pins ADD COLUMN status TEXT NOT NULL DEFAULT 'active'`,
    `ALTER TABLE access_pins ADD COLUMN expires_at TEXT DEFAULT ''`,
    `ALTER TABLE access_pins ADD COLUMN notes TEXT DEFAULT ''`,
    `ALTER TABLE access_pins ADD COLUMN created_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com'`,
    `ALTER TABLE access_pins ADD COLUMN created_at TEXT DEFAULT ''`,
    `ALTER TABLE access_pins ADD COLUMN updated_at TEXT DEFAULT ''`,
    `ALTER TABLE access_pins ADD COLUMN used_by_json TEXT DEFAULT '[]'`,
    `ALTER TABLE access_pins ADD COLUMN metadata_json TEXT`
  ];
  for (const stmt of alterColumns) {
    await db.prepare(stmt).run().catch(() => {});
  }
}

const TABLE_ADDITIVE_COLUMNS: Record<string, Array<[string, string]>> = {
  users: [
    ['id', `TEXT DEFAULT ''`],
    ['uid', `TEXT DEFAULT ''`],
    ['approval_status', `TEXT NOT NULL DEFAULT 'pending'`],
    ['department', 'TEXT'],
    ['school_id', 'TEXT'],
    ['school_name', 'TEXT'],
    ['reg_number', 'TEXT'],
    ['phone', 'TEXT'],
    ['avatar_url', 'TEXT'],
    ['password_hash', 'TEXT'],
    ['auth_provider', `TEXT DEFAULT 'google'`],
    ['session_token', 'TEXT'],
    ['last_login_at', 'TEXT'],
    ['joined_at', 'TEXT'],
    ['created_at', `TEXT DEFAULT ''`],
    ['updated_at', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  access_pins: [
    ['assigned_to_type', `TEXT NOT NULL DEFAULT 'candidate'`],
    ['assigned_to_id', `TEXT DEFAULT ''`],
    ['assigned_to_email', `TEXT DEFAULT ''`],
    ['school_id', `TEXT DEFAULT ''`],
    ['usage_limit', 'INTEGER NOT NULL DEFAULT 1'],
    ['used_count', 'INTEGER NOT NULL DEFAULT 0'],
    ['status', `TEXT NOT NULL DEFAULT 'active'`],
    ['expires_at', `TEXT DEFAULT ''`],
    ['notes', `TEXT DEFAULT ''`],
    ['created_by', `TEXT NOT NULL DEFAULT 'tonygists@gmail.com'`],
    ['created_at', `TEXT DEFAULT ''`],
    ['updated_at', `TEXT DEFAULT ''`],
    ['used_by_json', `TEXT DEFAULT '[]'`],
    ['metadata_json', 'TEXT']
  ],
  students: [
    ['student_id', `TEXT DEFAULT ''`],
    ['full_name', `TEXT DEFAULT ''`],
    ['email', `TEXT DEFAULT ''`],
    ['department', `TEXT DEFAULT ''`],
    ['class_level', `TEXT DEFAULT ''`],
    ['school_id', `TEXT DEFAULT ''`],
    ['school_name', `TEXT DEFAULT ''`],
    ['passport_photo', `TEXT DEFAULT ''`],
    ['signature', `TEXT DEFAULT ''`],
    ['barcode_value', `TEXT DEFAULT ''`],
    ['created_at', `TEXT DEFAULT ''`],
    ['updated_at', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  staff: [
    ['full_name', `TEXT DEFAULT ''`],
    ['email', `TEXT DEFAULT ''`],
    ['role', `TEXT DEFAULT 'staff'`],
    ['department', `TEXT DEFAULT ''`],
    ['phone', `TEXT DEFAULT ''`],
    ['workplace_address', `TEXT DEFAULT ''`],
    ['passport_photo', `TEXT DEFAULT ''`],
    ['created_at', `TEXT DEFAULT ''`],
    ['updated_at', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  certificates: [
    ['certificate_number', `TEXT DEFAULT ''`],
    ['student_id', `TEXT DEFAULT ''`],
    ['student_name', `TEXT DEFAULT ''`],
    ['student_email', `TEXT DEFAULT ''`],
    ['course_title', `TEXT DEFAULT ''`],
    ['score_percent', 'REAL DEFAULT 0'],
    ['grade', `TEXT DEFAULT 'Pass'`],
    ['issue_date', `TEXT DEFAULT ''`],
    ['issued_by', `TEXT DEFAULT 'tonygists@gmail.com'`],
    ['school_id', `TEXT DEFAULT ''`],
    ['school_name', `TEXT DEFAULT ''`],
    ['school_address', `TEXT DEFAULT ''`],
    ['remarks', `TEXT DEFAULT ''`],
    ['student_signature_url', `TEXT DEFAULT ''`],
    ['student_passport_photo_url', `TEXT DEFAULT ''`],
    ['certificate_pdf_url', `TEXT DEFAULT ''`],
    ['r2_object_key', `TEXT DEFAULT ''`],
    ['status', `TEXT NOT NULL DEFAULT 'active'`],
    ['created_at', `TEXT DEFAULT ''`],
    ['updated_at', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  exams: [
    ['title', `TEXT DEFAULT ''`],
    ['subject', `TEXT DEFAULT ''`],
    ['class_level', `TEXT DEFAULT ''`],
    ['duration_minutes', 'INTEGER DEFAULT 60'],
    ['passing_score', 'INTEGER DEFAULT 50'],
    ['status', `TEXT DEFAULT 'published'`],
    ['created_by', `TEXT DEFAULT ''`],
    ['created_at', `TEXT DEFAULT ''`],
    ['updated_at', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  questions: [
    ['exam_id', `TEXT NOT NULL DEFAULT ''`],
    ['text', `TEXT DEFAULT ''`],
    ['type', `TEXT NOT NULL DEFAULT 'mcq'`],
    ['options_json', `TEXT DEFAULT '[]'`],
    ['correct_option', `TEXT DEFAULT ''`],
    ['correct_answer_text', `TEXT DEFAULT ''`],
    ['points', 'REAL DEFAULT 1'],
    ['explanation', `TEXT DEFAULT ''`],
    ['created_at', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  exam_results: [
    ['exam_id', `TEXT DEFAULT ''`],
    ['student_id', `TEXT DEFAULT ''`],
    ['student_email', `TEXT DEFAULT ''`],
    ['student_name', `TEXT DEFAULT ''`],
    ['score', 'REAL DEFAULT 0'],
    ['max_score', 'REAL DEFAULT 100'],
    ['score_percent', 'REAL DEFAULT 0'],
    ['passed', 'INTEGER DEFAULT 0'],
    ['grade', `TEXT DEFAULT ''`],
    ['feedback', `TEXT DEFAULT ''`],
    ['completed_at', `TEXT DEFAULT ''`],
    ['responses_json', `TEXT DEFAULT '{}'`],
    ['transcript_pdf_url', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  schools: [
    ['name', `TEXT DEFAULT ''`],
    ['code', `TEXT DEFAULT ''`],
    ['address', `TEXT DEFAULT ''`],
    ['logo_url', `TEXT DEFAULT ''`],
    ['contact_email', `TEXT DEFAULT ''`],
    ['created_at', `TEXT DEFAULT ''`],
    ['updated_at', `TEXT DEFAULT ''`],
    ['metadata_json', 'TEXT']
  ],
  fee_transactions: [
    ['r2_object_key', `TEXT DEFAULT ''`],
    ['items_json', `TEXT DEFAULT '[]'`],
    ['metadata_json', 'TEXT']
  ]
};

async function verifyAdditiveColumnsD1(db: D1Database): Promise<void> {
  const entries = Object.entries(TABLE_ADDITIVE_COLUMNS);
  try {
    let tableInfoRows: Array<{ tableName: string; results: any[] }> = [];
    if (typeof db.batch === 'function') {
      const pragmaResults = await db.batch(entries.map(([t]) => db.prepare(`PRAGMA table_info(${t})`)));
      tableInfoRows = entries.map(([t], idx) => ({
        tableName: t,
        results: pragmaResults?.[idx]?.results || []
      }));
    } else {
      for (const [t] of entries) {
        const infoRes = await db.prepare(`PRAGMA table_info(${t})`).all<any>();
        tableInfoRows.push({ tableName: t, results: infoRes.results || [] });
      }
    }

    const alterStmts: D1PreparedStatement[] = [];
    let hasUsersTable = false;
    for (let i = 0; i < tableInfoRows.length; i++) {
      const { tableName, results } = tableInfoRows[i];
      const existingCols = new Set(results.map((r: any) => String(r.name || '').toLowerCase()));
      if (existingCols.size === 0) continue;
      if (tableName === 'users') hasUsersTable = true;
      const columns = entries[i][1];
      for (const [colName, colDef] of columns) {
        if (!existingCols.has(colName.toLowerCase())) {
          alterStmts.push(db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef}`));
        }
      }
    }

    if (hasUsersTable) {
      alterStmts.push(
        db.prepare(`UPDATE users SET id = uid WHERE (id IS NULL OR id = '') AND uid IS NOT NULL AND uid != ''`),
        db.prepare(`UPDATE users SET uid = id WHERE (uid IS NULL OR uid = '') AND id IS NOT NULL AND id != ''`),
        db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_id ON users(id)`)
      );
    }

    if (alterStmts.length > 0) {
      if (typeof db.batch === 'function') {
        await db.batch(alterStmts).catch(() => {});
      } else {
        for (const stmt of alterStmts) {
          await stmt.run().catch(() => {});
        }
      }
    }
  } catch {
    // Non-fatal additive check
  }
}

const fullSchemaEnsuredDbs = new WeakSet<object>();

export async function ensureFullD1Schema(db: D1Database): Promise<void> {
  await ensureSupportTables(db);
  if (fullSchemaEnsuredDbs.has(db)) return;

  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student', approval_status TEXT NOT NULL DEFAULT 'pending', department TEXT, school_id TEXT, school_name TEXT, reg_number TEXT, phone TEXT, avatar_url TEXT, password_hash TEXT, auth_provider TEXT DEFAULT 'google', session_token TEXT, last_login_at TEXT, joined_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS access_pins (id TEXT PRIMARY KEY, pin_code TEXT UNIQUE NOT NULL, assigned_to_type TEXT NOT NULL DEFAULT 'candidate', assigned_to_id TEXT DEFAULT '', assigned_to_email TEXT DEFAULT '', school_id TEXT DEFAULT '', usage_limit INTEGER NOT NULL DEFAULT 1, used_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', expires_at TEXT DEFAULT '', notes TEXT DEFAULT '', created_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, used_by_json TEXT DEFAULT '[]', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS pin_redemptions (id TEXT PRIMARY KEY, pin_code TEXT NOT NULL, user_email TEXT NOT NULL, redeemed_at TEXT NOT NULL, ip_address TEXT DEFAULT '', user_agent TEXT DEFAULT '', session_id TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS certificates (id TEXT PRIMARY KEY, certificate_number TEXT UNIQUE NOT NULL, student_id TEXT DEFAULT '', student_name TEXT NOT NULL, student_email TEXT NOT NULL, course_title TEXT NOT NULL, score_percent REAL DEFAULT 0, grade TEXT DEFAULT 'Pass', issue_date TEXT NOT NULL, issued_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com', school_id TEXT DEFAULT '', school_name TEXT DEFAULT '', school_address TEXT DEFAULT '', remarks TEXT DEFAULT '', student_signature_url TEXT DEFAULT '', student_passport_photo_url TEXT DEFAULT '', certificate_pdf_url TEXT DEFAULT '', r2_object_key TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS certificate_requests (id TEXT PRIMARY KEY, candidate_name TEXT NOT NULL, candidate_email TEXT NOT NULL, phone TEXT DEFAULT '', course_title TEXT NOT NULL, score_percent REAL, grade TEXT, remarks TEXT, status TEXT NOT NULL DEFAULT 'pending', assigned_cert_number TEXT DEFAULT '', submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewed_by TEXT, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS classrooms (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, title TEXT NOT NULL, description TEXT DEFAULT '', subject TEXT DEFAULT '', class_level TEXT DEFAULT '', host_email TEXT DEFAULT '', host_name TEXT DEFAULT '', is_locked INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'scheduled', is_deleted INTEGER NOT NULL DEFAULT 0, scheduled_at TEXT DEFAULT '', started_at TEXT DEFAULT '', ended_at TEXT DEFAULT '', deleted_at TEXT DEFAULT '', deleted_by TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS classroom_tombstones (classroom_id TEXT PRIMARY KEY, classroom_code TEXT DEFAULT '', title TEXT DEFAULT '', deleted_at TEXT NOT NULL, deleted_by TEXT DEFAULT '', is_deleted INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS classroom_materials (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT DEFAULT '', file_url TEXT DEFAULT '', file_type TEXT DEFAULT 'note', content TEXT DEFAULT '', linked_exam_id TEXT DEFAULT '', uploaded_by TEXT DEFAULT 'host', uploaded_by_name TEXT DEFAULT 'Host', uploaded_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS classroom_participants (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, user_id TEXT DEFAULT '', user_email TEXT NOT NULL, user_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student', status TEXT NOT NULL DEFAULT 'active', joined_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS schools (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT DEFAULT '', address TEXT DEFAULT '', logo_url TEXT DEFAULT '', contact_email TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS classes (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL, school_id TEXT DEFAULT '', created_at TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS students (id TEXT PRIMARY KEY, student_id TEXT DEFAULT '', full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, department TEXT DEFAULT '', class_level TEXT DEFAULT '', school_id TEXT DEFAULT '', school_name TEXT DEFAULT '', passport_photo TEXT DEFAULT '', signature TEXT DEFAULT '', barcode_value TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS staff (id TEXT PRIMARY KEY, full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, role TEXT DEFAULT 'staff', department TEXT DEFAULT '', phone TEXT DEFAULT '', workplace_address TEXT DEFAULT '', passport_photo TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS exams (id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT DEFAULT '', class_level TEXT DEFAULT '', duration_minutes INTEGER DEFAULT 60, passing_score INTEGER DEFAULT 50, status TEXT DEFAULT 'published', created_by TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS questions (id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, text TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'mcq', options_json TEXT DEFAULT '[]', correct_option TEXT DEFAULT '', correct_answer_text TEXT DEFAULT '', points REAL DEFAULT 1, explanation TEXT DEFAULT '', created_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS exam_results (id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, student_id TEXT DEFAULT '', student_email TEXT NOT NULL, student_name TEXT DEFAULT '', score REAL DEFAULT 0, max_score REAL DEFAULT 100, score_percent REAL DEFAULT 0, passed INTEGER DEFAULT 0, grade TEXT DEFAULT '', feedback TEXT DEFAULT '', completed_at TEXT NOT NULL, responses_json TEXT DEFAULT '{}', transcript_pdf_url TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS attendance (id TEXT PRIMARY KEY, user_id TEXT DEFAULT '', user_email TEXT NOT NULL, user_name TEXT DEFAULT '', action TEXT NOT NULL, timestamp TEXT NOT NULL, latitude REAL, longitude REAL, distance_meters REAL, location_status TEXT DEFAULT 'verified', device_info TEXT DEFAULT '', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, title TEXT NOT NULL, message TEXT NOT NULL, type TEXT DEFAULT 'info', category TEXT DEFAULT 'general', sender TEXT DEFAULT 'system', target TEXT DEFAULT 'all', created_at TEXT NOT NULL, read_by_json TEXT DEFAULT '[]', metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, actor_email TEXT NOT NULL, action TEXT NOT NULL, target_resource TEXT DEFAULT '', details TEXT DEFAULT '', ip_address TEXT DEFAULT '', timestamp TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, sender_email TEXT NOT NULL, sender_name TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS cbt_registrations (id TEXT PRIMARY KEY, candidate_name TEXT NOT NULL, candidate_email TEXT NOT NULL, phone TEXT DEFAULT '', exam_id TEXT DEFAULT '', subject_combination TEXT DEFAULT '', status TEXT DEFAULT 'registered', registered_at TEXT NOT NULL, metadata_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS generic_documents (path TEXT PRIMARY KEY, collection_name TEXT NOT NULL, doc_id TEXT NOT NULL, data_json TEXT NOT NULL, updated_at TEXT NOT NULL)`
  ];

  const prepared = ddlStatements.map((sql) => db.prepare(sql));
  if (typeof db.batch === 'function') {
    await db.batch(prepared);
  } else {
    for (const stmt of prepared) {
      await stmt.run();
    }
  }
  await verifyAdditiveColumnsD1(db);
  fullSchemaEnsuredDbs.add(db);
}

async function decodeCollectionSeed(colKey: string): Promise<Record<string, any>> {
  const b64 = CANONICAL_COLLECTION_SEEDS_B64[colKey];
  if (!b64) return {};
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    }
  }).pipeThrough(new (DecompressionStream as any)('gzip'));
  const jsonText = await new Response(stream).text();
  return JSON.parse(jsonText);
}

async function insertMultiRowBatchDetailed(
  db: D1Database,
  table: string,
  columns: string[],
  rows: any[][]
): Promise<{ inserted: number; failed: number; errors: string[] }> {
  if (rows.length === 0) return { inserted: 0, failed: 0, errors: [] };
  // Cloudflare D1 allows at most 100 bound parameters per SQL statement
  const maxParamsPerStmt = 90;
  const rowsPerStmt = Math.max(1, Math.floor(maxParamsPerStmt / columns.length));
  const colList = columns.join(', ');
  const rowPlaceholder = '(' + columns.map(() => '?').join(', ') + ')';

  const stmts: { sql: string; binds: any[]; rows: any[][] }[] = [];
  for (let i = 0; i < rows.length; i += rowsPerStmt) {
    const chunk = rows.slice(i, i + rowsPerStmt);
    const placeholders = new Array(chunk.length).fill(rowPlaceholder).join(', ');
    const sql = `INSERT OR IGNORE INTO ${table} (${colList}) VALUES ${placeholders}`;
    const binds: any[] = [];
    for (const r of chunk) {
      for (const v of r) binds.push(v);
    }
    stmts.push({ sql, binds, rows: chunk });
  }

  let inserted = 0;
  let failed = 0;
  const errors: string[] = [];
  const batchChunkSize = 60;
  for (let i = 0; i < stmts.length; i += batchChunkSize) {
    const slice = stmts.slice(i, i + batchChunkSize);
    try {
      if (typeof db.batch === 'function') {
        const results = await db.batch(slice.map((s) => db.prepare(s.sql).bind(...s.binds)));
        for (const res of results || []) {
          inserted += Number(res?.meta?.changes || 0);
        }
      } else {
        for (const s of slice) {
          const res = await db.prepare(s.sql).bind(...s.binds).run();
          inserted += Number(res?.meta?.changes || 0);
        }
      }
    } catch (batchErr: any) {
      if (isMissingSchemaError(batchErr)) {
        throw batchErr;
      }
      // Safe per-row fallback so one conflicting/malformed row never aborts remaining rows
      const singleSql = `INSERT OR IGNORE INTO ${table} (${colList}) VALUES ${rowPlaceholder}`;
      for (const s of slice) {
        for (const r of s.rows) {
          try {
            const res = await db.prepare(singleSql).bind(...r).run();
            inserted += Number(res?.meta?.changes || 0);
          } catch (rowErr: any) {
            failed++;
            if (errors.length < 15) {
              errors.push(`${table}: ${String(rowErr?.message || 'row insert failed').slice(0, 120)}`);
            }
          }
        }
      }
    }
  }
  return { inserted, failed, errors };
}

async function insertMultiRowBatch(
  db: D1Database,
  table: string,
  columns: string[],
  rows: any[][]
): Promise<number> {
  const res = await insertMultiRowBatchDetailed(db, table, columns, rows);
  return res.inserted;
}

const TABLE_TO_SEED_KEY: Record<string, string> = {
  users: 'users',
  students: 'students',
  staff: 'staff',
  schools: 'schools',
  classes: 'classes',
  access_pins: 'accessPins',
  pin_redemptions: 'pin_redemptions',
  certificates: 'certificates',
  certificate_requests: 'certificate_requests',
  classrooms: 'classrooms',
  classroom_tombstones: 'classroom_tombstones',
  exams: 'exams',
  questions: 'questions',
  exam_results: 'exam_results',
  attendance: 'attendance',
  notifications: 'notifications',
  audit_logs: 'audit_logs',
  chats: 'chats',
  cbt_registrations: 'cbt_registrations',
  fee_transactions: 'feeTransactions'
};

const SEED_KEY_TO_TABLE: Record<string, string> = Object.fromEntries(
  Object.entries(TABLE_TO_SEED_KEY).map(([tbl, key]) => [key, tbl])
);

export function collectionSeedKeyFromPath(rawPath: string): string | null {
  const info = resolvePathInfo(rawPath);
  if (info.table === 'generic_documents') {
    const rootCol = info.normalizedPath.split('/')[0] || '';
    return rootCol && CANONICAL_COLLECTION_SEEDS_B64[rootCol] ? rootCol : null;
  }
  const key = TABLE_TO_SEED_KEY[info.table];
  return key && CANONICAL_COLLECTION_SEEDS_B64[key] ? key : null;
}

const CANONICAL_EMAILS = new Set(['tonygists@gmail.com', 'tonygists2@gmail.com', 'tonygiststv@gmail.com']);

async function getDeletedEmailsSet(db: D1Database): Promise<Set<string>> {
  const deletedEmails = new Set<string>();
  try {
    const delRows = await db.prepare('SELECT email FROM account_deletions').all<any>();
    for (const r of delRows.results || []) {
      const em = String(r.email || '').toLowerCase().trim();
      if (em && !CANONICAL_EMAILS.has(em)) deletedEmails.add(em);
    }
  } catch {}
  return deletedEmails;
}

async function getTombstonedClassroomsSet(db: D1Database): Promise<Set<string>> {
  const tombstoned = new Set<string>();
  try {
    const tombRows = await db.prepare('SELECT classroom_id FROM classroom_tombstones WHERE is_deleted = 1').all<any>();
    for (const r of tombRows.results || []) {
      if (r.classroom_id) tombstoned.add(String(r.classroom_id));
    }
  } catch {}
  return tombstoned;
}

function normalizeSeedRecords(seedDocs: any): Array<{ id: string; d: any }> {
  if (!seedDocs) return [];
  const list: Array<{ id: string; d: any }> = [];
  if (Array.isArray(seedDocs)) {
    for (let i = 0; i < seedDocs.length; i++) {
      const item = seedDocs[i];
      if (!item) continue;
      const inner = item.data && typeof item.data === 'object' ? item.data : item;
      const id = String(inner.id || item.id || i);
      list.push({ id, d: { ...inner, id } });
    }
  } else if (typeof seedDocs === 'object') {
    for (const [key, value] of Object.entries(seedDocs)) {
      if (!value) continue;
      const inner = (value as any).data && typeof (value as any).data === 'object' ? (value as any).data : value;
      const id = String((inner as any).id || key);
      list.push({ id, d: { ...(inner as any), id } });
    }
  }
  return list;
}

function buildCollectionInsertPayload(
  seedColKey: string,
  seedDocs: Record<string, any>,
  deletedEmails: Set<string>,
  tombstonedClassrooms: Set<string>,
  now: string
): { table: string; columns: string[]; rows: any[][] } | null {
  const normalized = normalizeSeedRecords(seedDocs);
  if (normalized.length === 0) return null;
  const entries: Array<[string, any]> = normalized.map(({ id, d }) => [id, d]);

  switch (seedColKey) {
    case 'schools':
      return {
        table: 'schools',
        columns: ['id', 'name', 'code', 'address', 'logo_url', 'contact_email', 'created_at', 'updated_at', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.name || 'School'), String(d.code || d.schoolCode || ''), String(d.address || ''),
            String(d.logo || d.logoUrl || ''), String(d.contactEmail || d.email || ''),
            String(d.createdAt || now), String(d.updatedAt || d.createdAt || now), JSON.stringify(d)
          ];
        })
      };
    case 'classes':
      return {
        table: 'classes',
        columns: ['id', 'name', 'code', 'school_id', 'created_at', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [id, String(d.name || id), String(d.code || id), String(d.schoolId || ''), String(d.createdAt || now), JSON.stringify(d)];
        })
      };
    case 'users': {
      const rows: any[][] = [];
      for (const [docId, d] of entries) {
        const id = String(d.id || d.uid || docId);
        const em = String(d.email || '').toLowerCase().trim();
        if (em && deletedEmails.has(em)) continue;
        rows.push([
          id, em || `${id}@local.sth`, String(d.name || d.fullName || 'User'), String(d.role || 'student'),
          String(d.approvalStatus || 'approved'), String(d.department || ''), String(d.schoolId || ''),
          String(d.schoolName || ''), String(d.regNumber || d.studentId || ''), String(d.phone || ''),
          String(d.avatarUrl || d.photoURL || ''), '', String(d.authProvider || 'google'), '',
          String(d.lastLoginAt || ''), String(d.joinedAt || d.createdAt || now), String(d.createdAt || d.joinedAt || now),
          String(d.updatedAt || now), JSON.stringify(d)
        ]);
      }
      return {
        table: 'users',
        columns: ['id', 'email', 'name', 'role', 'approval_status', 'department', 'school_id', 'school_name', 'reg_number', 'phone', 'avatar_url', 'password_hash', 'auth_provider', 'session_token', 'last_login_at', 'joined_at', 'created_at', 'updated_at', 'metadata_json'],
        rows
      };
    }
    case 'students': {
      const rows: any[][] = [];
      for (const [docId, d] of entries) {
        const id = String(d.id || docId);
        const em = String(d.email || '').toLowerCase().trim();
        if (em && deletedEmails.has(em)) continue;
        const studentId = String(d.studentId || d.regNumber || '');
        rows.push([
          id, studentId, String(d.fullName || d.name || 'Candidate'), em || `${id}@tonygistsmail.name.ng`,
          String(d.department || ''), String(d.classLevel || d.level || ''), String(d.schoolId || ''),
          String(d.schoolName || ''), String(d.passportPhoto || ''), String(d.signature || ''),
          String(d.barcodeValue || studentId), String(d.createdAt || now), String(d.updatedAt || d.createdAt || now),
          JSON.stringify(d)
        ]);
      }
      return {
        table: 'students',
        columns: ['id', 'student_id', 'full_name', 'email', 'department', 'class_level', 'school_id', 'school_name', 'passport_photo', 'signature', 'barcode_value', 'created_at', 'updated_at', 'metadata_json'],
        rows
      };
    }
    case 'staff': {
      const rows: any[][] = [];
      for (const [docId, d] of entries) {
        const id = String(d.id || docId);
        const em = String(d.email || '').toLowerCase().trim();
        if (em && deletedEmails.has(em)) continue;
        rows.push([
          id, String(d.fullName || d.name || 'Staff Member'), em || `${id}@local.sth`, String(d.role || 'staff'),
          String(d.department || d.departmentName || ''), String(d.phone || ''), String(d.workplaceAddress || ''),
          String(d.passportPhoto || ''), String(d.createdAt || now), String(d.updatedAt || d.createdAt || now),
          JSON.stringify(d)
        ]);
      }
      return {
        table: 'staff',
        columns: ['id', 'full_name', 'email', 'role', 'department', 'phone', 'workplace_address', 'passport_photo', 'created_at', 'updated_at', 'metadata_json'],
        rows
      };
    }
    case 'accessPins':
      return {
        table: 'access_pins',
        columns: ['id', 'pin_code', 'assigned_to_type', 'assigned_to_id', 'assigned_to_email', 'school_id', 'usage_limit', 'used_count', 'status', 'expires_at', 'notes', 'created_by', 'created_at', 'updated_at', 'used_by_json', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          const pinCode = String(d.pinCode || id).toUpperCase().trim();
          return [
            id, pinCode, String(d.assignedToType || 'candidate'), String(d.assignedToId || ''),
            String(d.assignedToEmail || '').toLowerCase().trim(), String(d.schoolId || ''),
            Number(d.usageLimit) || 1, Number(d.usedCount) || 0, String(d.status || 'active'),
            String(d.expiresAt || ''), String(d.notes || ''), String(d.createdBy || 'tonygists@gmail.com'),
            String(d.createdAt || now), String(d.updatedAt || now), JSON.stringify(d.usedBy || []), JSON.stringify(d)
          ];
        })
      };
    case 'pin_redemptions':
      return {
        table: 'pin_redemptions',
        columns: ['id', 'pin_code', 'user_email', 'redeemed_at', 'ip_address', 'user_agent', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.pinCode || '').toUpperCase().trim(), String(d.userEmail || '').toLowerCase().trim(),
            String(d.redeemedAt || now), String(d.ipAddress || ''), String(d.userAgent || ''), JSON.stringify(d)
          ];
        })
      };
    case 'certificates':
      return {
        table: 'certificates',
        columns: ['id', 'certificate_number', 'student_id', 'student_name', 'student_email', 'course_title', 'score_percent', 'grade', 'issue_date', 'issued_by', 'school_id', 'school_name', 'school_address', 'remarks', 'student_signature_url', 'student_passport_photo_url', 'certificate_pdf_url', 'r2_object_key', 'status', 'created_at', 'updated_at', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.certificateNumber || `TGH-${id}`).toUpperCase().trim(), String(d.studentId || ''),
            String(d.studentName || 'Candidate'), String(d.studentEmail || '').toLowerCase().trim(),
            String(d.courseTitle || 'Examination Assessment'), Number(d.scorePercent) || 0,
            String(d.grade || 'Pass'), String(d.issueDate || now), String(d.issuedBy || 'tonygists@gmail.com'),
            String(d.schoolId || ''), String(d.schoolName || ''), String(d.schoolAddress || ''),
            String(d.remarks || ''), String(d.studentSignature || ''), String(d.studentPassportPhoto || ''),
            String(d.certificatePdfUrl || `/api/certificates/${id}/pdf`),
            String(d.r2ObjectKey || d.studentPassportPhotoMetadata?.objectKey || ''),
            String(d.status || 'active'), String(d.createdAt || d.issueDate || now), String(d.updatedAt || now),
            JSON.stringify(d)
          ];
        })
      };
    case 'certificate_requests':
      return {
        table: 'certificate_requests',
        columns: ['id', 'candidate_name', 'candidate_email', 'phone', 'course_title', 'score_percent', 'grade', 'remarks', 'status', 'assigned_cert_number', 'submitted_at', 'reviewed_at', 'reviewed_by', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.name || d.fullName || d.candidateName || 'Candidate'),
            String(d.email || d.candidateEmail || '').toLowerCase().trim(), String(d.phone || ''),
            String(d.courseTitle || 'Assessment'), Number(d.scorePercent) || 0, String(d.grade || 'Pass'),
            String(d.remarks || ''), String(d.status || 'pending'),
            String(d.assignedCertNumber || d.certificateNumber || ''), String(d.submittedAt || d.createdAt || now),
            String(d.reviewedAt || ''), String(d.reviewedBy || ''), JSON.stringify(d)
          ];
        })
      };
    case 'classroom_tombstones':
      return {
        table: 'classroom_tombstones',
        columns: ['classroom_id', 'classroom_code', 'title', 'deleted_at', 'deleted_by', 'is_deleted'],
        rows: entries.map(([docId, d]) => {
          const cId = String(d.classroomId || docId);
          return [
            cId, String(d.classroomCode || '').toUpperCase().trim(), String(d.title || ''),
            String(d.deletedAt || now), String(d.deletedBy || 'Admin'), 1
          ];
        })
      };
    case 'classrooms': {
      const rows: any[][] = [];
      for (const [docId, d] of entries) {
        const id = String(d.id || d.classroomId || docId);
        if (tombstonedClassrooms.has(id)) continue;
        rows.push([
          id, String(d.code || d.classroomCode || id).toUpperCase().trim(), String(d.title || 'Live Virtual Classroom'),
          String(d.description || ''), String(d.subject || ''), String(d.classLevel || ''),
          String(d.hostEmail || d.staffEmail || '').toLowerCase().trim(), String(d.hostName || d.staffName || ''),
          d.isLocked ? 1 : 0, String(d.status || 'scheduled'), d.isDeleted ? 1 : 0,
          String(d.scheduledAt || ''), String(d.startedAt || ''), String(d.endedAt || ''),
          String(d.deletedAt || ''), String(d.deletedBy || ''), String(d.createdAt || now), String(d.updatedAt || now),
          JSON.stringify(d)
        ]);
      }
      return {
        table: 'classrooms',
        columns: ['id', 'code', 'title', 'description', 'subject', 'class_level', 'host_email', 'host_name', 'is_locked', 'status', 'is_deleted', 'scheduled_at', 'started_at', 'ended_at', 'deleted_at', 'deleted_by', 'created_at', 'updated_at', 'metadata_json'],
        rows
      };
    }
    case 'exams':
      return {
        table: 'exams',
        columns: ['id', 'title', 'subject', 'class_level', 'duration_minutes', 'passing_score', 'status', 'created_by', 'created_at', 'updated_at', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.title || 'Examination'), String(d.subject || ''), String(d.classLevel || d.level || ''),
            Number(d.durationMinutes) || 60, Number(d.passingScore) || 50,
            String(d.status || (d.isActive === false ? 'inactive' : 'published')),
            String(d.createdBy || d.creatorId || ''), String(d.createdAt || now), String(d.updatedAt || d.createdAt || now),
            JSON.stringify(d)
          ];
        })
      };
    case 'questions':
      return {
        table: 'questions',
        columns: ['id', 'exam_id', 'text', 'type', 'options_json', 'correct_option', 'correct_answer_text', 'points', 'explanation', 'created_at', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.examId || ''), String(d.text || d.question || ''), String(d.type || 'mcq'),
            JSON.stringify(d.options || []), String(d.correctOption || ''), String(d.correctAnswerText || ''),
            Number(d.points) || 1, String(d.explanation || ''), String(d.createdAt || now), JSON.stringify(d)
          ];
        })
      };
    case 'exam_results':
      return {
        table: 'exam_results',
        columns: ['id', 'exam_id', 'student_id', 'student_email', 'student_name', 'score', 'max_score', 'score_percent', 'passed', 'grade', 'feedback', 'completed_at', 'responses_json', 'transcript_pdf_url', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.examId || ''), String(d.studentId || ''), String(d.studentEmail || '').toLowerCase().trim(),
            String(d.studentName || ''), Number(d.score) || 0, Number(d.maxScore) || 100,
            Number(d.scorePercent ?? d.percentage) || 0, d.passed ? 1 : 0, String(d.grade || ''),
            String(d.feedback || d.remarks || ''), String(d.completedAt || d.submittedAt || d.date || now),
            JSON.stringify(d.responses || {}), String(d.transcriptPdfUrl || ''), JSON.stringify(d)
          ];
        })
      };
    case 'attendance':
      return {
        table: 'attendance',
        columns: ['id', 'user_id', 'user_email', 'user_name', 'action', 'timestamp', 'latitude', 'longitude', 'distance_meters', 'location_status', 'device_info', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.userId || d.studentId || ''),
            String(d.userEmail || d.studentEmail || d.email || '').toLowerCase().trim(),
            String(d.userName || d.studentName || d.name || ''), String(d.action || d.status || 'clock_in'),
            String(d.timestamp || d.signInTime || d.date || now), d.latitude ?? null, d.longitude ?? null,
            d.distanceMeters ?? null, String(d.locationStatus || 'verified'), String(d.deviceInfo || ''), JSON.stringify(d)
          ];
        })
      };
    case 'notifications':
      return {
        table: 'notifications',
        columns: ['id', 'title', 'message', 'type', 'category', 'sender', 'target', 'created_at', 'read_by_json', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.title || 'Notification'), String(d.message || ''), String(d.type || 'info'),
            String(d.category || 'general'), String(d.sender || d.senderId || 'system'),
            String(d.target || d.recipientId || d.recipientEmail || 'all'), String(d.createdAt || now),
            JSON.stringify(d.readBy || []), JSON.stringify(d)
          ];
        })
      };
    case 'audit_logs':
      return {
        table: 'audit_logs',
        columns: ['id', 'actor_email', 'action', 'target_resource', 'details', 'ip_address', 'timestamp', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.actorEmail || d.email || 'system').toLowerCase().trim(), String(d.action || 'system_event'),
            String(d.targetResource || d.resource || ''), String(d.details || d.message || ''),
            String(d.ipAddress || ''), String(d.timestamp || now), JSON.stringify(d)
          ];
        })
      };
    case 'chats':
      return {
        table: 'chats',
        columns: ['id', 'room_id', 'sender_email', 'sender_name', 'message', 'created_at', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.roomId || d.classroomId || 'general'), String(d.senderEmail || d.email || '').toLowerCase().trim(),
            String(d.senderName || d.name || 'User'), String(d.message || d.text || ''), String(d.createdAt || now),
            JSON.stringify(d)
          ];
        })
      };
    case 'cbt_registrations':
      return {
        table: 'cbt_registrations',
        columns: ['id', 'candidate_name', 'candidate_email', 'phone', 'exam_id', 'subject_combination', 'status', 'registered_at', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.name || d.candidateName || 'Candidate'), String(d.email || d.candidateEmail || '').toLowerCase().trim(),
            String(d.phone || ''), String(d.examId || ''), String(d.subjectCombination || ''),
            String(d.status || 'registered'), String(d.registeredAt || d.createdAt || now), JSON.stringify(d)
          ];
        })
      };
    case 'feeTransactions':
      return {
        table: 'fee_transactions',
        columns: ['id', 'reference', 'receipt_number', 'student_id', 'student_email', 'student_name', 'school_id', 'school_name', 'academic_session', 'term', 'amount', 'currency', 'status', 'payment_method', 'paid_at', 'r2_object_key', 'items_json', 'metadata_json'],
        rows: entries.map(([docId, d]) => {
          const id = String(d.id || docId);
          return [
            id, String(d.reference || id), String(d.receiptNumber || ''), String(d.studentId || d.studentIdentifier || ''),
            String(d.studentEmail || '').toLowerCase().trim(), String(d.studentName || ''),
            String(d.schoolId || d.schoolIdentifier || ''), String(d.schoolName || ''),
            String(d.academicSession || ''), String(d.term || ''), Number(d.amount ?? d.amountPaid) || 0,
            String(d.currency || 'NGN'), String(d.status || 'PAID'), String(d.paymentMethod || ''),
            String(d.paidAt || d.verifiedAt || d.createdAt || now), String(d.r2ObjectKey || ''),
            JSON.stringify(d.items || []), JSON.stringify(d)
          ];
        })
      };
    default:
      return {
        table: 'generic_documents',
        columns: ['path', 'collection_name', 'doc_id', 'data_json', 'updated_at'],
        rows: entries.map(([docId, d]) => [
          `${seedColKey}/${docId}`,
          seedColKey,
          docId,
          JSON.stringify(d),
          String((d as any)?.updatedAt || (d as any)?.createdAt || now)
        ])
      };
  }
}

async function repairWrappedRowsInTableD1(
  db: D1Database,
  table: string,
  seedColKey: string,
  deletedEmails: Set<string>,
  tombstonedClassrooms: Set<string>
): Promise<number> {
  if (table === 'classroom_tombstones') return 0;
  try {
    const jsonCol = table === 'generic_documents' ? 'data_json' : 'metadata_json';
    const query =
      table === 'generic_documents'
        ? db.prepare(`SELECT path, doc_id, data_json FROM generic_documents WHERE collection_name = ? AND data_json LIKE '{"id":%,"data":%'`).bind(seedColKey)
        : db.prepare(`SELECT id, ${jsonCol} FROM ${table} WHERE ${jsonCol} LIKE '{"id":%,"data":%'`);
    const badRes = await query.all<any>();
    const badRows = badRes.results || [];
    if (badRows.length === 0) return 0;

    const batchStmts: D1PreparedStatement[] = [];
    for (const r of badRows) {
      const rowId = String(table === 'generic_documents' ? r.doc_id : r.id);
      const rawJson = table === 'generic_documents' ? r.data_json : r.metadata_json;
      const { meta, wasWrapped } = unwrapSeedMeta(safeJsonParse(rawJson, {}), rowId);
      if (!wasWrapped) continue;

      const em = String(meta.email || '').toLowerCase().trim();
      if ((seedColKey === 'users' || seedColKey === 'students' || seedColKey === 'staff') && em && deletedEmails.has(em)) {
        continue;
      }
      if (seedColKey === 'classrooms' && tombstonedClassrooms.has(rowId)) {
        continue;
      }
      const cleanStr = JSON.stringify(meta);
      if (table === 'generic_documents') {
        batchStmts.push(
          db.prepare('UPDATE generic_documents SET data_json = ? WHERE path = ?').bind(cleanStr, String(r.path || `${seedColKey}/${rowId}`))
        );
      } else {
        batchStmts.push(
          db.prepare(`UPDATE ${table} SET ${jsonCol} = ? WHERE id = ?`).bind(cleanStr, rowId)
        );
      }
    }

    if (batchStmts.length === 0) return 0;
    for (let i = 0; i < batchStmts.length; i += 60) {
      const slice = batchStmts.slice(i, i + 60);
      if (typeof db.batch === 'function') {
        await db.batch(slice).catch(() => {});
      } else {
        for (const s of slice) await s.run().catch(() => {});
      }
    }
    return batchStmts.length;
  } catch {
    return 0;
  }
}

async function restoreSingleCollectionDetailedD1(
  db: D1Database,
  seedColKey: string,
  shared?: { deletedEmails?: Set<string>; tombstones?: Set<string>; now?: string }
): Promise<{ restored: number; skippedDuplicates: number; failed: number; errors: string[] }> {
  if (!CANONICAL_COLLECTION_SEEDS_B64[seedColKey]) {
    return { restored: 0, skippedDuplicates: 0, failed: 0, errors: [] };
  }

  const needDeletedCheck = seedColKey === 'users' || seedColKey === 'students' || seedColKey === 'staff';
  const needTombstoneCheck = seedColKey === 'classrooms';

  const deletedEmails = needDeletedCheck
    ? shared?.deletedEmails || (await getDeletedEmailsSet(db))
    : new Set<string>();
  const tombstones = needTombstoneCheck
    ? shared?.tombstones || (await getTombstonedClassroomsSet(db))
    : new Set<string>();

  const table = SEED_KEY_TO_TABLE[seedColKey] || 'generic_documents';
  const repaired = await repairWrappedRowsInTableD1(db, table, seedColKey, deletedEmails, tombstones);

  const seedDocs = await decodeCollectionSeed(seedColKey);
  const payload = buildCollectionInsertPayload(
    seedColKey,
    seedDocs,
    deletedEmails,
    tombstones,
    shared?.now || new Date().toISOString()
  );
  if (!payload || payload.rows.length === 0) {
    return { restored: repaired, skippedDuplicates: 0, failed: 0, errors: [] };
  }

  let res: { inserted: number; failed: number; errors: string[] };
  try {
    res = await insertMultiRowBatchDetailed(db, payload.table, payload.columns, payload.rows);
  } catch (err) {
    if (isMissingSchemaError(err)) {
      await ensureSingleTableWithColumnsD1(db, payload.table);
      res = await insertMultiRowBatchDetailed(db, payload.table, payload.columns, payload.rows);
    } else {
      throw err;
    }
  }
  const skippedDuplicates = Math.max(0, payload.rows.length - res.inserted - res.failed);
  return {
    restored: res.inserted + repaired,
    skippedDuplicates,
    failed: res.failed,
    errors: res.errors
  };
}

async function restoreSingleCollectionD1(
  db: D1Database,
  seedColKey: string,
  shared?: { deletedEmails?: Set<string>; tombstones?: Set<string>; now?: string }
): Promise<number> {
  const res = await restoreSingleCollectionDetailedD1(db, seedColKey, shared);
  return res.restored;
}

const checkedCollectionsByDb = new WeakMap<object, Set<string>>();
const inFlightCollectionRestoresByDb = new WeakMap<object, Map<string, Promise<void>>>();
const SEED_MARKER_PREFIX = '_system/seed_v2_';

function getCheckedCollectionsSet(db: D1Database): Set<string> {
  let set = checkedCollectionsByDb.get(db);
  if (!set) {
    set = new Set<string>();
    checkedCollectionsByDb.set(db, set);
  }
  return set;
}

function getInFlightRestoresMap(db: D1Database): Map<string, Promise<void>> {
  let map = inFlightCollectionRestoresByDb.get(db);
  if (!map) {
    map = new Map<string, Promise<void>>();
    inFlightCollectionRestoresByDb.set(db, map);
  }
  return map;
}

/**
 * Per-collection lazy self-healing for Cloudflare D1.
 * Keeps each Worker request under 1-4 D1 queries and <3ms CPU while guaranteeing
 * every collection has its canonical records populated and repaired once via
 * non-destructive INSERT OR IGNORE (preserving all user-created and deleted records).
 */
export async function ensureCollectionSeededD1(db: D1Database, colPath: string): Promise<void> {
  const seedColKey = collectionSeedKeyFromPath(colPath);
  if (!seedColKey) return;
  const checkedSet = getCheckedCollectionsSet(db);
  if (checkedSet.has(seedColKey)) return;

  const inFlightMap = getInFlightRestoresMap(db);
  const existingPromise = inFlightMap.get(seedColKey);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    try {
      const table = SEED_KEY_TO_TABLE[seedColKey] || 'generic_documents';
      const markerPath = `${SEED_MARKER_PREFIX}${seedColKey}`;
      let cnt = 0;
      let hasSeedV2Marker = false;

      try {
        const countSql =
          table === 'generic_documents'
            ? db.prepare(
                `SELECT
                  (SELECT COUNT(*) FROM generic_documents WHERE collection_name = ?) AS cnt,
                  (SELECT COUNT(*) FROM generic_documents WHERE path = ?) AS marker`
              ).bind(seedColKey, markerPath)
            : db.prepare(
                `SELECT
                  (SELECT COUNT(*) FROM ${table}) AS cnt,
                  (SELECT COUNT(*) FROM generic_documents WHERE path = ?) AS marker`
              ).bind(markerPath);
        const row = await countSql.first<any>();
        cnt = Number(row?.cnt || 0);
        hasSeedV2Marker = Number(row?.marker || 0) > 0;
      } catch {
        await ensureFullD1Schema(db);
        cnt = 0;
        hasSeedV2Marker = false;
      }

      if (hasSeedV2Marker && cnt > 0) {
        checkedSet.add(seedColKey);
        return;
      }

      if (seedColKey === 'pin_redemptions') {
        await ensureCollectionSeededD1(db, 'accessPins');
      } else if (seedColKey === 'classrooms') {
        await ensureCollectionSeededD1(db, 'classroom_tombstones');
      }

      await restoreSingleCollectionD1(db, seedColKey);

      await db.prepare(
        `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at) VALUES (?, '_system', ?, ?, ?)`
      ).bind(
        markerPath,
        `seed_v2_${seedColKey}`,
        JSON.stringify({ collection: seedColKey, repairedAt: new Date().toISOString() }),
        new Date().toISOString()
      ).run().catch(() => {});

      checkedSet.add(seedColKey);
    } catch (err) {
      console.warn(`[D1 STORE] Lazy seed check warning for ${seedColKey}:`, err);
    } finally {
      inFlightMap.delete(seedColKey);
    }
  })();

  inFlightMap.set(seedColKey, run);
  return run;
}

export function getSeedCollectionKeys(): string[] {
  const orderedKeys = [
    'schools', 'classes', 'accessPins', 'pin_redemptions',
    'classroom_tombstones', 'classrooms', 'users', 'students', 'staff',
    'certificates', 'certificate_requests', 'exams', 'questions',
    'exam_results', 'attendance', 'notifications', 'audit_logs',
    'chats', 'cbt_registrations', 'feeTransactions'
  ];
  const seenKeys = new Set(orderedKeys);
  return [
    ...orderedKeys.filter((k) => Boolean(CANONICAL_COLLECTION_SEEDS_B64[k])),
    ...Object.keys(CANONICAL_COLLECTION_SEEDS_B64).filter((k) => !seenKeys.has(k))
  ];
}

/**
 * Purely additive, non-destructive restoration across canonical collections.
 * Supports `collections` filter so Admin UI or CLI can restore safely in chunks
 * without exceeding Cloudflare Worker subrequest limits.
 */
export async function restoreMissingSeedDataD1(
  db: D1Database,
  options: { forceFullScan?: boolean; collections?: string[] } = {}
): Promise<{
  skipped: boolean;
  restoredByCollection: Record<string, number>;
  totalRestored: number;
  skippedDuplicates: number;
  failedCount: number;
  errors: string[];
}> {
  const forceFullScan = Boolean(options.forceFullScan);
  const targetFilter = Array.isArray(options.collections) && options.collections.length > 0
    ? new Set(options.collections)
    : null;
  if (!targetFilter) {
    await ensureFullD1Schema(db);
  }

  const countMap: Record<string, number> = {};
  const completedMarkers = new Set<string>();
  if (!forceFullScan && !targetFilter) {
    try {
      const markerRows = await db
        .prepare(`SELECT doc_id FROM generic_documents WHERE collection_name = '_system' AND path LIKE ?`)
        .bind(`${SEED_MARKER_PREFIX}%`)
        .all<any>();
      for (const r of markerRows.results || []) {
        const docId = String(r.doc_id || '');
        if (docId.startsWith('seed_v2_')) completedMarkers.add(docId.slice('seed_v2_'.length));
      }

      const unionSql = `
        SELECT 'users' AS k, COUNT(*) AS cnt FROM users
        UNION ALL SELECT 'students', COUNT(*) FROM students
        UNION ALL SELECT 'staff', COUNT(*) FROM staff
        UNION ALL SELECT 'schools', COUNT(*) FROM schools
        UNION ALL SELECT 'classes', COUNT(*) FROM classes
        UNION ALL SELECT 'accessPins', COUNT(*) FROM access_pins
        UNION ALL SELECT 'certificates', COUNT(*) FROM certificates
        UNION ALL SELECT 'certificate_requests', COUNT(*) FROM certificate_requests
        UNION ALL SELECT 'exams', COUNT(*) FROM exams
        UNION ALL SELECT 'questions', COUNT(*) FROM questions
        UNION ALL SELECT 'exam_results', COUNT(*) FROM exam_results
        UNION ALL SELECT 'attendance', COUNT(*) FROM attendance
        UNION ALL SELECT 'notifications', COUNT(*) FROM notifications
        UNION ALL SELECT 'chats', COUNT(*) FROM chats
        UNION ALL SELECT 'feeTransactions', COUNT(*) FROM fee_transactions
      `;
      const res = await db.prepare(unionSql).all<any>();
      for (const r of res.results || []) {
        countMap[String(r.k)] = Number(r.cnt || 0);
      }
      const needsAny = Object.keys(CANONICAL_COLLECTION_SEEDS_B64).some(
        (k) => !completedMarkers.has(k) || (countMap[k] !== undefined && countMap[k] === 0)
      );
      if (!needsAny) {
        return { skipped: true, restoredByCollection: {}, totalRestored: 0, skippedDuplicates: 0, failedCount: 0, errors: [] };
      }
    } catch {}
  }

  const now = new Date().toISOString();
  const allKeys = getSeedCollectionKeys().filter((k) => !targetFilter || targetFilter.has(k));

  const needDeletedCheck = allKeys.some((k) => k === 'users' || k === 'students' || k === 'staff');
  const needTombstoneCheck = allKeys.includes('classrooms');

  const [deletedEmails, tombstones] = await Promise.all([
    needDeletedCheck ? getDeletedEmailsSet(db) : Promise.resolve(new Set<string>()),
    needTombstoneCheck ? getTombstonedClassroomsSet(db) : Promise.resolve(new Set<string>())
  ]);

  const restoredByCollection: Record<string, number> = {};
  let skippedDuplicates = 0;
  let failedCount = 0;
  const errors: string[] = [];
  const checkedSet = getCheckedCollectionsSet(db);
  for (const colKey of allKeys) {
    if (!forceFullScan && !targetFilter && completedMarkers.has(colKey) && countMap[colKey] !== undefined && countMap[colKey] > 0) {
      checkedSet.add(colKey);
      continue;
    }
    try {
      const res = await restoreSingleCollectionDetailedD1(db, colKey, { deletedEmails, tombstones, now });
      if (res.restored > 0) restoredByCollection[colKey] = res.restored;
      skippedDuplicates += res.skippedDuplicates;
      failedCount += res.failed;
      for (const e of res.errors) {
        if (errors.length < 25) errors.push(e);
      }
    } catch (colErr: any) {
      failedCount++;
      if (errors.length < 25) {
        errors.push(`${colKey}: ${String(colErr?.message || 'collection restore failed').slice(0, 140)}`);
      }
    }

    await db.prepare(
      `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at) VALUES (?, '_system', ?, ?, ?)`
    ).bind(
      `${SEED_MARKER_PREFIX}${colKey}`,
      `seed_v2_${colKey}`,
      JSON.stringify({ collection: colKey, repairedAt: now }),
      now
    ).run().catch(() => {});

    checkedSet.add(colKey);
  }

  const totalRestored = Object.values(restoredByCollection).reduce((sum, n) => sum + n, 0);
  return { skipped: false, restoredByCollection, totalRestored, skippedDuplicates, failedCount, errors };
}

/**
 * Batched canonical account reconciliation across users, students, and staff.
 * Runs in O(1) D1 queries + batched inserts/updates instead of N+1 loops,
 * staying well within Cloudflare Worker subrequest limits even with thousands of records.
 */
export async function syncCanonicalAccountsBatchD1(db: D1Database): Promise<{
  totalUsers: number;
  totalStudents: number;
  totalStaff: number;
  restoredCount: number;
  synchronizedCount: number;
}> {
  await ensureSupportTables(db);
  const [usersRes, studentsRes, staffRes] = await Promise.all([
    db.prepare('SELECT * FROM users').all<any>(),
    db.prepare('SELECT * FROM students').all<any>(),
    db.prepare('SELECT * FROM staff').all<any>()
  ]);

  const usersList = (usersRes.results || []).map((r) => rowToDoc('users', r)).filter(Boolean);
  const studentsList = (studentsRes.results || []).map((r) => rowToDoc('students', r)).filter(Boolean);
  const staffList = (staffRes.results || []).map((r) => rowToDoc('staff', r)).filter(Boolean);

  const usersByEmail = new Map<string, any>();
  const usersById = new Map<string, any>();
  for (const u of usersList) {
    if (u.id) usersById.set(String(u.id), u);
    const em = String(u.email || '').toLowerCase().trim();
    if (em && !usersByEmail.has(em)) usersByEmail.set(em, u);
  }

  const now = new Date().toISOString();
  const updateStmts: D1PreparedStatement[] = [];
  const newUserRows: any[][] = [];
  let synchronizedCount = 0;

  for (const u of usersList) {
    const em = String(u.email || '').toLowerCase().trim();
    if (!em) continue;

    let nextRole = u.role || 'student';
    let nextApproval = u.approvalStatus || 'approved';
    let nextReg = u.regNumber || '';
    let nextDept = u.department || '';
    let nextName = u.name || '';
    let changed = false;

    if (em === 'tonygists@gmail.com') {
      if (nextRole !== 'admin') { nextRole = 'admin'; changed = true; }
      if (nextApproval !== 'approved') { nextApproval = 'approved'; changed = true; }
      if (!nextReg || String(nextReg).toUpperCase().startsWith('TG/STU/')) { nextReg = 'TG/ADMIN/012'; changed = true; }
      if (!nextDept || nextDept === 'Computer Science') { nextDept = 'STUDENT AFFAIRS'; changed = true; }
      if (!nextName || nextName === 'Tony Gists') { nextName = 'Tony Gists (Super Admin)'; changed = true; }
    } else if (em === 'tonygists2@gmail.com' && nextRole !== 'student') {
      nextRole = 'student';
      changed = true;
    } else if (em === 'tonygiststv@gmail.com' && nextRole !== 'staff') {
      nextRole = 'staff';
      changed = true;
    }

    if (!u.approvalStatus) {
      nextApproval = 'approved';
      changed = true;
    }

    if (changed) {
      const mergedMeta = {
        ...u,
        role: nextRole,
        approvalStatus: nextApproval,
        regNumber: nextReg,
        department: nextDept,
        name: nextName,
        updatedAt: now
      };
      updateStmts.push(
        db.prepare(
          `UPDATE users SET role = ?, approval_status = ?, reg_number = ?, department = ?, name = ?, updated_at = ?, metadata_json = ? WHERE id = ?`
        ).bind(nextRole, nextApproval, nextReg, nextDept, nextName, now, JSON.stringify(mergedMeta), u.id)
      );
      synchronizedCount++;
    }
  }

  // Reconstruct any missing users from staff & students
  const ensureUserForSource = (src: any, defaultRole: 'staff' | 'student') => {
    const em = String(src.email || '').toLowerCase().trim();
    const id = String(src.uid || src.id || '').trim();
    if (!em || em === 'tonygists@gmail.com') return;
    if (usersByEmail.has(em) || (id && usersById.has(id))) return;

    const assignedRole =
      em === 'tonygiststv@gmail.com'
        ? 'staff'
        : em === 'tonygists2@gmail.com'
          ? 'student'
          : (src.role || defaultRole);
    const canonicalId = id || `${defaultRole}_${Math.random().toString(36).slice(2, 10)}`;
    const regNum = src.studentId || src.staffId || src.regNumber || '';
    const fullName = src.fullName || src.name || em.split('@')[0];
    const docObj = {
      id: canonicalId,
      uid: canonicalId,
      email: em,
      name: fullName,
      role: assignedRole,
      approvalStatus: src.approvalStatus || 'approved',
      regNumber: regNum,
      staffId: src.staffId || '',
      studentId: src.studentId || '',
      department: src.department || src.departmentName || '',
      schoolId: src.schoolId || '',
      schoolName: src.schoolName || '',
      joinedAt: src.createdAt || now
    };
    usersByEmail.set(em, docObj);
    usersById.set(canonicalId, docObj);

    newUserRows.push([
      canonicalId,
      em,
      fullName,
      assignedRole,
      docObj.approvalStatus,
      docObj.department,
      docObj.schoolId,
      docObj.schoolName,
      regNum,
      String(src.phone || ''),
      String(src.passportPhoto || ''),
      '',
      'google',
      '',
      '',
      docObj.joinedAt,
      docObj.joinedAt,
      now,
      JSON.stringify(docObj)
    ]);
  };

  for (const stf of staffList) ensureUserForSource(stf, 'staff');
  for (const stu of studentsList) ensureUserForSource(stu, 'student');

  // Clear false-positive deletion tombstones for active canonical emails in 1 query
  await db.prepare(
    `DELETE FROM account_deletions WHERE LOWER(email) IN ('tonygists@gmail.com', 'tonygists2@gmail.com', 'tonygiststv@gmail.com')`
  ).run().catch(() => {});

  for (let i = 0; i < updateStmts.length; i += 60) {
    const slice = updateStmts.slice(i, i + 60);
    if (typeof db.batch === 'function') {
      await db.batch(slice).catch(() => {});
    } else {
      for (const s of slice) await s.run().catch(() => {});
    }
  }

  let restoredCount = 0;
  if (newUserRows.length > 0) {
    restoredCount = await insertMultiRowBatch(
      db,
      'users',
      ['id', 'email', 'name', 'role', 'approval_status', 'department', 'school_id', 'school_name', 'reg_number', 'phone', 'avatar_url', 'password_hash', 'auth_provider', 'session_token', 'last_login_at', 'joined_at', 'created_at', 'updated_at', 'metadata_json'],
      newUserRows
    );
  }

  return {
    totalUsers: usersList.length + restoredCount,
    totalStudents: studentsList.length,
    totalStaff: staffList.length,
    restoredCount,
    synchronizedCount
  };
}

export async function inspectD1SchemaAndCounts(db: D1Database): Promise<{
  tableCount: number;
  tables: string[];
  recordsByTable: Record<string, number>;
}> {
  const masterRes = await db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name`
    )
    .all<any>();
  const tables = (masterRes.results || [])
    .map((r: any) => String(r.name || '').trim())
    .filter((n: string) => /^[a-zA-Z0-9_]+$/.test(n));

  const recordsByTable: Record<string, number> = {};
  for (let i = 0; i < tables.length; i += 15) {
    const slice = tables.slice(i, i + 15);
    const unionSql = slice.map((t) => `SELECT '${t}' AS tbl, COUNT(*) AS cnt FROM "${t}"`).join(' UNION ALL ');
    try {
      const res = await db.prepare(unionSql).all<any>();
      for (const r of res.results || []) {
        recordsByTable[String(r.tbl)] = Number(r.cnt || 0);
      }
    } catch {
      for (const t of slice) {
        const single = await db.prepare(`SELECT COUNT(*) AS cnt FROM "${t}"`).first<any>().catch(() => null);
        recordsByTable[t] = Number(single?.cnt || 0);
      }
    }
  }

  return {
    tableCount: tables.length,
    tables,
    recordsByTable
  };
}

export async function createPreRestoreBackupD1(
  db: D1Database,
  actorEmail: string
): Promise<{ backupId: string; timestamp: string; tableCount: number; totalRecords: number }> {
  const timestamp = new Date().toISOString();
  const backupId = `pre_restore_${Date.now()}`;
  const schemaInfo = await inspectD1SchemaAndCounts(db);
  const totalRecords = Object.values(schemaInfo.recordsByTable).reduce((s, n) => s + Number(n || 0), 0);

  await db.prepare(SINGLE_TABLE_DDL.generic_documents).run().catch(() => {});
  const checkpointPayload = {
    id: backupId,
    type: 'pre_restore_checkpoint',
    timestamp,
    createdBy: actorEmail || 'admin',
    tableCount: schemaInfo.tableCount,
    totalRecords,
    recordsByTable: schemaInfo.recordsByTable
  };
  await db
    .prepare(
      `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at) VALUES (?, 'backups', ?, ?, ?)`
    )
    .bind(`backups/${backupId}`, backupId, JSON.stringify(checkpointPayload), timestamp)
    .run()
    .catch(() => {});

  return {
    backupId,
    timestamp,
    tableCount: schemaInfo.tableCount,
    totalRecords
  };
}

export function extractR2ObjectKey(raw: any): string {
  const val = String(raw || '').trim();
  if (!val || val.startsWith('data:') || val.startsWith('blob:')) return '';
  if (val.startsWith('http://') || val.startsWith('https://')) {
    try {
      const u = new URL(val);
      const host = u.hostname.toLowerCase();
      if (host === 'files.sth.tonygists.name.ng' || host === 'sth.tonygists.name.ng') {
        return decodeURIComponent(u.pathname)
          .replace(/^\/api\/r2\/(file|download)\//, '')
          .replace(/^\/(file|download)\//, '')
          .replace(/^\/+/, '');
      }
      if (host.endsWith('.r2.cloudflarestorage.com')) {
        return decodeURIComponent(u.pathname).replace(/^\/+/, '');
      }
      return '';
    } catch {
      return '';
    }
  }
  if (val.startsWith('/api/r2/file/') || val.startsWith('/api/r2/download/') || val.startsWith('/file/') || val.startsWith('/download/')) {
    return decodeURIComponent(val)
      .replace(/^\/api\/r2\/(file|download)\//, '')
      .replace(/^\/(file|download)\//, '')
      .replace(/^\/+/, '');
  }
  if (/^(students|staff|schools|certificates|transcripts|exams|questions|uploads|learning-materials|reports)\//i.test(val)) {
    return val.replace(/^\/+/, '');
  }
  return '';
}

export async function collectReferencedR2KeysD1(db: D1Database): Promise<string[]> {
  const keys = new Set<string>();
  const addRef = (v: any) => {
    const k = extractR2ObjectKey(v);
    if (k) keys.add(k);
  };

  const queries = [
    db.prepare('SELECT passport_photo AS a, signature AS b FROM students').all<any>().catch(() => ({ results: [] })),
    db.prepare('SELECT passport_photo AS a, metadata_json AS b FROM staff').all<any>().catch(() => ({ results: [] })),
    db.prepare('SELECT r2_object_key AS a, student_passport_photo_url AS b, student_signature_url AS c FROM certificates').all<any>().catch(() => ({ results: [] })),
    db.prepare('SELECT logo_url AS a FROM schools').all<any>().catch(() => ({ results: [] })),
    db.prepare('SELECT r2_object_key AS a FROM fee_transactions').all<any>().catch(() => ({ results: [] }))
  ];
  const [stuRes, stfRes, certRes, schRes, feeRes] = await Promise.all(queries);

  for (const r of stuRes.results || []) { addRef(r.a); addRef(r.b); }
  for (const r of stfRes.results || []) {
    addRef(r.a);
    const meta = safeJsonParse(r.b, {});
    addRef(meta.profilePhoto);
    addRef(meta.profilePhotoUrl);
    addRef(meta.signature);
  }
  for (const r of certRes.results || []) { addRef(r.a); addRef(r.b); addRef(r.c); }
  for (const r of schRes.results || []) { addRef(r.a); }
  for (const r of feeRes.results || []) { addRef(r.a); }

  return Array.from(keys);
}

export async function saveRecoveryReportD1(db: D1Database, report: Record<string, any>): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare(SINGLE_TABLE_DDL.generic_documents).run().catch(() => {});
  await db
    .prepare(
      `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at) VALUES ('_system/last_recovery_report', '_system', 'last_recovery_report', ?, ?)`
    )
    .bind(JSON.stringify(report), now)
    .run()
    .catch(() => {});
}

export async function getLastRecoveryReportD1(db: D1Database): Promise<Record<string, any> | null> {
  try {
    const row = await db
      .prepare(`SELECT data_json FROM generic_documents WHERE path = '_system/last_recovery_report' LIMIT 1`)
      .first<any>();
    return row?.data_json ? safeJsonParse(row.data_json, null) : null;
  } catch {
    return null;
  }
}

export interface EmailDeliveryRecord {
  id: string;
  messageId?: string;
  recipient: string;
  subject: string;
  category: string;
  status: 'Sent to SMTP' | 'Failed' | 'Pending' | 'Retry Scheduled';
  error?: string;
  retryCount?: number;
  createdAt: string;
  updatedAt: string;
  payloadJson?: string;
}

export async function recordEmailLogD1(
  db: D1Database,
  entry: {
    recipient: string;
    subject: string;
    category: string;
    status: 'Sent to SMTP' | 'Failed' | 'Pending' | 'Retry Scheduled';
    messageId?: string;
    error?: string;
    payload?: any;
  }
): Promise<string> {
  await ensureSupportTables(db);
  const id = 'eml_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
  const now = new Date().toISOString();
  const payloadJson = entry.payload ? JSON.stringify(entry.payload) : '{}';

  try {
    await db
      .prepare(
        `INSERT INTO email_delivery_logs (id, message_id, recipient, subject, category, status, error, retry_count, created_at, updated_at, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .bind(
        id,
        entry.messageId || '',
        entry.recipient.toLowerCase().trim(),
        entry.subject,
        entry.category || 'general',
        entry.status,
        entry.error || '',
        now,
        now,
        payloadJson
      )
      .run();
  } catch (err) {
    console.warn('[D1 EMAIL LOG INSERT WARNING]', err);
  }
  return id;
}

export async function getEmailLogsD1(
  db: D1Database,
  options: { limit?: number; offset?: number; status?: string; search?: string } = {}
): Promise<{
  logs: EmailDeliveryRecord[];
  stats: { delivered: number; failed: number; pending: number; total: number };
}> {
  await ensureSupportTables(db);
  const limit = Math.min(100, Math.max(1, options.limit || 50));
  const offset = Math.max(0, options.offset || 0);

  let delivered = 0;
  let failed = 0;
  let pending = 0;
  let total = 0;

  try {
    const statsRes = await db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'Sent to SMTP' THEN 1 ELSE 0 END) AS delivered,
          SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) AS failed,
          SUM(CASE WHEN status = 'Pending' OR status = 'Retry Scheduled' THEN 1 ELSE 0 END) AS pending
         FROM email_delivery_logs`
      )
      .first<any>();
    if (statsRes) {
      total = Number(statsRes.total || 0);
      delivered = Number(statsRes.delivered || 0);
      failed = Number(statsRes.failed || 0);
      pending = Number(statsRes.pending || 0);
    }
  } catch {}

  const conds: string[] = [];
  const params: any[] = [];

  if (options.status && options.status !== 'all') {
    conds.push('status = ?');
    params.push(options.status);
  }
  if (options.search && options.search.trim()) {
    const q = `%${options.search.trim().toLowerCase()}%`;
    conds.push('(LOWER(recipient) LIKE ? OR LOWER(subject) LIKE ? OR LOWER(category) LIKE ?)');
    params.push(q, q, q);
  }

  const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const query = `SELECT id, message_id, recipient, subject, category, status, error, retry_count, created_at, updated_at, payload_json
                 FROM email_delivery_logs ${whereClause}
                 ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  const logs: EmailDeliveryRecord[] = [];
  try {
    const res = await db.prepare(query).bind(...params).all<any>();
    for (const r of res.results || []) {
      logs.push({
        id: r.id,
        messageId: r.message_id || '',
        recipient: r.recipient,
        subject: r.subject,
        category: r.category,
        status: r.status,
        error: r.error || '',
        retryCount: Number(r.retry_count || 0),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        payloadJson: r.payload_json
      });
    }
  } catch (err) {
    console.warn('[D1 EMAIL LOG QUERY WARNING]', err);
  }

  return {
    logs,
    stats: { delivered, failed, pending, total }
  };
}

export async function getEmailLogByIdD1(db: D1Database, id: string): Promise<EmailDeliveryRecord | null> {
  await ensureSupportTables(db);
  try {
    const r = await db.prepare(`SELECT * FROM email_delivery_logs WHERE id = ? LIMIT 1`).bind(id).first<any>();
    if (!r) return null;
    return {
      id: r.id,
      messageId: r.message_id || '',
      recipient: r.recipient,
      subject: r.subject,
      category: r.category,
      status: r.status,
      error: r.error || '',
      retryCount: Number(r.retry_count || 0),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      payloadJson: r.payload_json
    };
  } catch {
    return null;
  }
}

export async function updateEmailLogStatusD1(
  db: D1Database,
  id: string,
  status: 'Sent to SMTP' | 'Failed' | 'Pending' | 'Retry Scheduled',
  messageId?: string,
  error?: string
): Promise<void> {
  await ensureSupportTables(db);
  const now = new Date().toISOString();
  try {
    await db
      .prepare(
        `UPDATE email_delivery_logs
         SET status = ?, message_id = COALESCE(?, message_id), error = ?, retry_count = retry_count + 1, updated_at = ?
         WHERE id = ?`
      )
      .bind(status, messageId || null, error || '', now, id)
      .run();
  } catch (err) {
    console.warn('[D1 EMAIL LOG UPDATE WARNING]', err);
  }
}

export async function saveSmtpTelemetryD1(
  db: D1Database,
  telemetry: {
    lastSuccessfulTest?: { timestamp: string; recipient: string; messageId?: string } | null;
    lastFailedAttempt?: { timestamp: string; recipient: string; error: string } | null;
    lastProbeStatus?: string;
  }
): Promise<void> {
  await ensureSupportTables(db);
  const now = new Date().toISOString();
  try {
    const existingRow = await db.prepare("SELECT data_json FROM generic_documents WHERE path = '_system/smtp_telemetry' LIMIT 1").first<any>();
    const existing = existingRow?.data_json ? safeJsonParse(existingRow.data_json, {}) : {};
    const merged = { ...existing, ...telemetry, updatedAt: now };
    await db
      .prepare(
        `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
         VALUES ('_system/smtp_telemetry', '_system', 'smtp_telemetry', ?, ?)`
      )
      .bind(JSON.stringify(merged), now)
      .run();
  } catch {}
}

export async function getSmtpTelemetryD1(db: D1Database): Promise<{
  lastSuccessfulTest: { timestamp: string; recipient: string; messageId?: string } | null;
  lastFailedAttempt: { timestamp: string; recipient: string; error: string } | null;
}> {
  await ensureSupportTables(db);
  try {
    const row = await db.prepare("SELECT data_json FROM generic_documents WHERE path = '_system/smtp_telemetry' LIMIT 1").first<any>();
    if (row?.data_json) {
      const parsed = safeJsonParse(row.data_json, {});
      return {
        lastSuccessfulTest: parsed.lastSuccessfulTest || null,
        lastFailedAttempt: parsed.lastFailedAttempt || null
      };
    }
  } catch {}
  return { lastSuccessfulTest: null, lastFailedAttempt: null };
}

export async function getEmailIdempotencyD1(
  db: D1Database,
  key: string
): Promise<{ sent: boolean; messageId?: string; sentAt?: string; recipient?: string } | null> {
  if (!key) return null;
  await ensureSupportTables(db);
  try {
    const cleanKey = `_email_idempotency/${key.replace(/[^a-zA-Z0-9_.:@-]/g, '_')}`;
    const row = await db.prepare('SELECT data_json FROM generic_documents WHERE path = ? LIMIT 1').bind(cleanKey).first<any>();
    if (row?.data_json) {
      return safeJsonParse(row.data_json, null);
    }
  } catch {}
  return null;
}

export async function markEmailIdempotencyD1(
  db: D1Database,
  key: string,
  value: { sent: boolean; messageId?: string; sentAt: string; recipient: string; category?: string }
): Promise<void> {
  if (!key) return;
  await ensureSupportTables(db);
  try {
    const cleanId = key.replace(/[^a-zA-Z0-9_.:@-]/g, '_');
    const cleanPath = `_email_idempotency/${cleanId}`;
    await db
      .prepare(
        `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
         VALUES (?, '_email_idempotency', ?, ?, ?)`
      )
      .bind(cleanPath, cleanId, JSON.stringify(value), value.sentAt)
      .run();
  } catch (err) {
    console.warn('[D1 IDEMPOTENCY SAVE WARNING]', err);
  }
}

function mapCountdownRow(row: any) {
  if (!row) return null;
  const meta = safeJsonParse(row.metadata_json, {});
  const customColors = safeJsonParse(row.custom_colors_json, {});
  const targetDomainsRaw = safeJsonParse(row.target_domains_json, ['*']);
  return {
    id: String(row.id || ''),
    title: String(row.title || ''),
    description: String(row.description || ''),
    category: String(row.category || 'custom'),
    targetDate: String(row.target_date || ''),
    timezone: String(row.timezone || 'UTC'),
    completionMessage: String(row.completion_message || ''),
    backgroundImageUrl: String(row.background_image_url || ''),
    theme: row.theme === 'light' ? 'light' : 'dark',
    colorPreset: String(row.color_preset || 'royal_aurora'),
    customColors: customColors && typeof customColors === 'object' ? customColors : {},
    showBranding: Number(row.show_branding) !== 0,
    brandingText: String(row.branding_text || 'Powered by Tonygists'),
    brandingUrl: String(row.branding_url || 'https://sth.tonygists.name.ng'),
    status: String(row.status || 'draft'),
    isActive: Number(row.is_active) === 1,
    isDefault: Number(row.is_default) === 1,
    publishAt: String(row.publish_at || ''),
    targetDomains: Array.isArray(targetDomainsRaw) && targetDomainsRaw.length > 0 ? targetDomainsRaw.map(String) : ['*'],
    layoutStyle: String(row.layout_style || 'hero_banner'),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    createdBy: String(row.created_by || ''),
    updatedBy: String(row.updated_by || ''),
    ...meta
  };
}

export async function listCountdownsD1(db: D1Database): Promise<any[]> {
  await ensureSupportTables(db);
  try {
    const res = await db
      .prepare('SELECT * FROM countdown_events ORDER BY is_default DESC, updated_at DESC')
      .all<any>();
    return (res.results || []).map(mapCountdownRow).filter(Boolean);
  } catch (err) {
    console.warn('[D1 COUNTDOWN LIST WARNING]', err);
    return [];
  }
}

export async function getCountdownByIdD1(db: D1Database, id: string): Promise<any | null> {
  if (!id) return null;
  await ensureSupportTables(db);
  try {
    const row = await db
      .prepare('SELECT * FROM countdown_events WHERE id = ? LIMIT 1')
      .bind(id)
      .first<any>();
    return mapCountdownRow(row);
  } catch (err) {
    console.warn('[D1 COUNTDOWN GET WARNING]', err);
    return null;
  }
}

export async function upsertCountdownD1(db: D1Database, ev: any): Promise<any> {
  await ensureSupportTables(db);
  if (ev.isDefault) {
    await db
      .prepare('UPDATE countdown_events SET is_default = 0 WHERE id != ?')
      .bind(ev.id)
      .run();
  }
  await db
    .prepare(
      `INSERT OR REPLACE INTO countdown_events (
        id, title, description, category, target_date, timezone,
        completion_message, background_image_url, theme, color_preset,
        custom_colors_json, show_branding, branding_text, branding_url,
        status, is_active, is_default, publish_at, target_domains_json,
        layout_style, created_at, updated_at, created_by, updated_by, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      String(ev.id),
      String(ev.title || ''),
      String(ev.description || ''),
      String(ev.category || 'custom'),
      String(ev.targetDate || ''),
      String(ev.timezone || 'UTC'),
      String(ev.completionMessage || ''),
      String(ev.backgroundImageUrl || ''),
      ev.theme === 'light' ? 'light' : 'dark',
      String(ev.colorPreset || 'royal_aurora'),
      JSON.stringify(ev.customColors || {}),
      ev.showBranding === false ? 0 : 1,
      String(ev.brandingText || 'Powered by Tonygists'),
      String(ev.brandingUrl || 'https://sth.tonygists.name.ng'),
      String(ev.status || 'draft'),
      ev.isActive ? 1 : 0,
      ev.isDefault ? 1 : 0,
      String(ev.publishAt || ''),
      JSON.stringify(Array.isArray(ev.targetDomains) && ev.targetDomains.length > 0 ? ev.targetDomains : ['*']),
      String(ev.layoutStyle || 'hero_banner'),
      String(ev.createdAt || new Date().toISOString()),
      String(ev.updatedAt || new Date().toISOString()),
      String(ev.createdBy || ''),
      String(ev.updatedBy || ''),
      '{}'
    )
    .run();

  return (await getCountdownByIdD1(db, ev.id)) || ev;
}

export async function deleteCountdownD1(db: D1Database, id: string): Promise<void> {
  if (!id) return;
  await ensureSupportTables(db);
  await db.prepare('DELETE FROM countdown_events WHERE id = ?').bind(id).run();
}

export async function getCountdownPermissionsMapD1(db: D1Database): Promise<Record<string, string[]>> {
  await ensureSupportTables(db);
  try {
    const row = await db
      .prepare("SELECT data_json FROM generic_documents WHERE path = '_countdown_config/permissions' LIMIT 1")
      .first<any>();
    if (row?.data_json) {
      const parsed = safeJsonParse(row.data_json, {});
      if (parsed && typeof parsed.permissions === 'object' && parsed.permissions !== null) {
        return parsed.permissions;
      }
    }
  } catch (err) {
    console.warn('[D1 COUNTDOWN PERMS GET WARNING]', err);
  }
  return {};
}

export async function saveCountdownPermissionsMapD1(
  db: D1Database,
  permissions: Record<string, string[]>,
  updatedBy: string
): Promise<Record<string, string[]>> {
  await ensureSupportTables(db);
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
       VALUES ('_countdown_config/permissions', '_countdown_config', 'permissions', ?, ?)`
    )
    .bind(JSON.stringify({ permissions, updatedAt: now, updatedBy }), now)
    .run();
  return permissions;
}

// ==========================================
// 📒 DIGITAL STUDENT ATTENDANCE REGISTER D1 HELPERS
// ==========================================

function mapStudentAttendanceSessionRow(row: any) {
  if (!row) return null;
  const meta = safeJsonParse(row.metadata_json, {});
  return {
    ...meta,
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    schoolName: String(row.school_name || ''),
    classId: String(row.class_id || ''),
    className: String(row.class_name || ''),
    academicSession: String(row.academic_session || ''),
    term: String(row.term || ''),
    attendanceDate: String(row.attendance_date || ''),
    teacherId: String(row.teacher_id || ''),
    markedByEmail: String(row.marked_by_email || ''),
    markedByName: String(row.marked_by_name || ''),
    status: row.status === 'corrected' ? 'corrected' : 'submitted',
    submittedAt: String(row.submitted_at || ''),
    updatedAt: String(row.updated_at || ''),
    totalEnrolled: Number(row.total_enrolled || 0),
    totalPresent: Number(row.total_present || 0),
    totalAbsent: Number(row.total_absent || 0),
    totalLate: Number(row.total_late || 0),
    totalExcused: Number(row.total_excused || 0),
    notes: String(row.notes || '')
  };
}

function mapStudentAttendanceRecordRow(row: any) {
  if (!row) return null;
  const meta = safeJsonParse(row.metadata_json, {});
  return {
    ...meta,
    id: String(row.id || ''),
    sessionId: String(row.session_id || ''),
    schoolId: String(row.school_id || ''),
    schoolName: String(row.school_name || ''),
    classId: String(row.class_id || ''),
    className: String(row.class_name || ''),
    academicSession: String(row.academic_session || ''),
    term: String(row.term || ''),
    attendanceDate: String(row.attendance_date || ''),
    studentId: String(row.student_id || ''),
    studentRegNumber: String(row.student_reg_number || ''),
    studentName: String(row.student_name || ''),
    studentEmail: String(row.student_email || '').toLowerCase().trim(),
    status: (['P', 'A', 'L', 'E'].includes(String(row.status)) ? String(row.status) : 'P') as 'P' | 'A' | 'L' | 'E',
    remarks: String(row.remarks || ''),
    markedBy: String(row.marked_by || ''),
    markedByName: String(row.marked_by_name || ''),
    updatedBy: String(row.updated_by || ''),
    updatedByName: String(row.updated_by_name || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    clientMutationId: String(row.client_mutation_id || '')
  };
}

function mapStudentAttendanceAuditRow(row: any) {
  if (!row) return null;
  const meta = safeJsonParse(row.metadata_json, {});
  return {
    ...meta,
    id: String(row.id || ''),
    recordId: String(row.record_id || ''),
    sessionId: String(row.session_id || ''),
    schoolId: String(row.school_id || ''),
    classId: String(row.class_id || ''),
    academicSession: String(row.academic_session || ''),
    term: String(row.term || ''),
    attendanceDate: String(row.attendance_date || ''),
    studentId: String(row.student_id || ''),
    studentName: String(row.student_name || ''),
    studentRegNumber: String(row.student_reg_number || ''),
    previousStatus: row.previous_status || null,
    newStatus: String(row.new_status || 'P'),
    correctedByEmail: String(row.corrected_by_email || ''),
    correctedByName: String(row.corrected_by_name || ''),
    correctedAt: String(row.corrected_at || ''),
    reason: String(row.reason || ''),
    actionType: String(row.action_type || 'correct')
  };
}

function mapSchoolCalendarRow(row: any) {
  if (!row) return null;
  const meta = safeJsonParse(row.metadata_json, {});
  const weekends = safeJsonParse(row.weekend_days_json, [0, 6]);
  return {
    ...meta,
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    schoolName: String(row.school_name || ''),
    academicSession: String(row.academic_session || ''),
    term: String(row.term || ''),
    openingDate: String(row.opening_date || ''),
    closingDate: String(row.closing_date || ''),
    weekendDays: Array.isArray(weekends) ? weekends.map(Number) : [0, 6],
    publicHolidays: safeJsonParse(row.public_holidays_json, []),
    schoolHolidays: safeJsonParse(row.school_holidays_json, []),
    specialNonSchoolDays: safeJsonParse(row.special_non_school_days_json, []),
    allowStudentView: Number(row.allow_student_view) !== 0,
    lowAttendanceThreshold: Number(row.low_attendance_threshold || 75),
    updatedBy: String(row.updated_by || ''),
    updatedAt: String(row.updated_at || '')
  };
}

export async function listStudentAttendanceSessionsD1(
  db: D1Database,
  filters: { schoolId?: string; classId?: string; academicSession?: string; term?: string; date?: string } = {}
): Promise<any[]> {
  await ensureSupportTables(db);
  const clauses: string[] = [];
  const binds: any[] = [];
  if (filters.schoolId) {
    clauses.push('school_id = ?');
    binds.push(filters.schoolId);
  }
  if (filters.classId) {
    clauses.push('class_id = ?');
    binds.push(filters.classId);
  }
  if (filters.academicSession) {
    clauses.push('academic_session = ?');
    binds.push(filters.academicSession);
  }
  if (filters.term) {
    clauses.push('term = ?');
    binds.push(filters.term);
  }
  if (filters.date) {
    clauses.push('attendance_date = ?');
    binds.push(filters.date);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const sql = `SELECT * FROM student_attendance_sessions ${whereSql} ORDER BY attendance_date DESC, updated_at DESC`;
  try {
    const res = await db.prepare(sql).bind(...binds).all<any>();
    return (res.results || []).map(mapStudentAttendanceSessionRow).filter(Boolean);
  } catch (err) {
    console.warn('[D1 STU ATT SESSIONS WARNING]', err);
    return [];
  }
}

export async function listStudentAttendanceRecordsD1(
  db: D1Database,
  filters: {
    schoolId?: string;
    classId?: string;
    academicSession?: string;
    term?: string;
    attendanceDate?: string;
    studentId?: string;
    studentEmail?: string;
  } = {}
): Promise<any[]> {
  await ensureSupportTables(db);
  const clauses: string[] = [];
  const binds: any[] = [];
  if (filters.schoolId) {
    clauses.push('school_id = ?');
    binds.push(filters.schoolId);
  }
  if (filters.classId) {
    clauses.push('class_id = ?');
    binds.push(filters.classId);
  }
  if (filters.academicSession) {
    clauses.push('academic_session = ?');
    binds.push(filters.academicSession);
  }
  if (filters.term) {
    clauses.push('term = ?');
    binds.push(filters.term);
  }
  if (filters.attendanceDate) {
    clauses.push('attendance_date = ?');
    binds.push(filters.attendanceDate);
  }
  if (filters.studentId) {
    clauses.push('student_id = ?');
    binds.push(filters.studentId);
  }
  if (filters.studentEmail) {
    clauses.push('LOWER(student_email) = ?');
    binds.push(filters.studentEmail.toLowerCase().trim());
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const sql = `SELECT * FROM student_attendance_records ${whereSql} ORDER BY attendance_date ASC, student_name ASC`;
  try {
    const res = await db.prepare(sql).bind(...binds).all<any>();
    return (res.results || []).map(mapStudentAttendanceRecordRow).filter(Boolean);
  } catch (err) {
    console.warn('[D1 STU ATT RECORDS WARNING]', err);
    return [];
  }
}

export async function getStudentAttendanceRecordByIdD1(db: D1Database, id: string): Promise<any | null> {
  if (!id) return null;
  await ensureSupportTables(db);
  try {
    const row = await db.prepare('SELECT * FROM student_attendance_records WHERE id = ? LIMIT 1').bind(id).first<any>();
    return mapStudentAttendanceRecordRow(row);
  } catch {
    return null;
  }
}

export async function getStudentAttendanceSessionByIdD1(db: D1Database, id: string): Promise<any | null> {
  if (!id) return null;
  await ensureSupportTables(db);
  try {
    const row = await db.prepare('SELECT * FROM student_attendance_sessions WHERE id = ? LIMIT 1').bind(id).first<any>();
    return mapStudentAttendanceSessionRow(row);
  } catch {
    return null;
  }
}

export async function saveStudentAttendanceBatchD1(
  db: D1Database,
  session: any,
  records: any[],
  auditLogs: any[]
): Promise<void> {
  await ensureSupportTables(db);
  const stmts: D1PreparedStatement[] = [];

  stmts.push(
    db.prepare(`
      INSERT INTO student_attendance_sessions (
        id, school_id, school_name, class_id, class_name, academic_session, term,
        attendance_date, teacher_id, marked_by_email, marked_by_name, status,
        submitted_at, updated_at, total_enrolled, total_present, total_absent,
        total_late, total_excused, notes, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(school_id, class_id, academic_session, term, attendance_date) DO UPDATE SET
        status = excluded.status,
        updated_at = excluded.updated_at,
        total_enrolled = excluded.total_enrolled,
        total_present = excluded.total_present,
        total_absent = excluded.total_absent,
        total_late = excluded.total_late,
        total_excused = excluded.total_excused,
        notes = excluded.notes,
        metadata_json = excluded.metadata_json
    `).bind(
      String(session.id),
      String(session.schoolId || ''),
      String(session.schoolName || ''),
      String(session.classId || ''),
      String(session.className || ''),
      String(session.academicSession || ''),
      String(session.term || ''),
      String(session.attendanceDate || ''),
      String(session.teacherId || ''),
      String(session.markedByEmail || ''),
      String(session.markedByName || ''),
      String(session.status || 'submitted'),
      String(session.submittedAt || new Date().toISOString()),
      String(session.updatedAt || new Date().toISOString()),
      Number(session.totalEnrolled || 0),
      Number(session.totalPresent || 0),
      Number(session.totalAbsent || 0),
      Number(session.totalLate || 0),
      Number(session.totalExcused || 0),
      String(session.notes || ''),
      '{}'
    )
  );

  for (const r of records) {
    stmts.push(
      db.prepare(`
        INSERT INTO student_attendance_records (
          id, session_id, school_id, school_name, class_id, class_name, academic_session,
          term, attendance_date, student_id, student_reg_number, student_name, student_email,
          status, remarks, marked_by, marked_by_name, updated_by, updated_by_name,
          created_at, updated_at, client_mutation_id, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(school_id, class_id, academic_session, term, attendance_date, student_id) DO UPDATE SET
          session_id = excluded.session_id,
          status = excluded.status,
          remarks = excluded.remarks,
          updated_by = excluded.updated_by,
          updated_by_name = excluded.updated_by_name,
          updated_at = excluded.updated_at,
          client_mutation_id = excluded.client_mutation_id
      `).bind(
        String(r.id),
        String(r.sessionId || session.id),
        String(r.schoolId || ''),
        String(r.schoolName || ''),
        String(r.classId || ''),
        String(r.className || ''),
        String(r.academicSession || ''),
        String(r.term || ''),
        String(r.attendanceDate || ''),
        String(r.studentId || ''),
        String(r.studentRegNumber || ''),
        String(r.studentName || ''),
        String(r.studentEmail || '').toLowerCase().trim(),
        String(r.status || 'P'),
        String(r.remarks || ''),
        String(r.markedBy || ''),
        String(r.markedByName || ''),
        String(r.updatedBy || ''),
        String(r.updatedByName || ''),
        String(r.createdAt || new Date().toISOString()),
        String(r.updatedAt || new Date().toISOString()),
        String(r.clientMutationId || ''),
        '{}'
      )
    );
  }

  for (const log of auditLogs) {
    stmts.push(
      db.prepare(`
        INSERT OR IGNORE INTO student_attendance_audit_logs (
          id, record_id, session_id, school_id, class_id, academic_session, term,
          attendance_date, student_id, student_name, student_reg_number, previous_status,
          new_status, corrected_by_email, corrected_by_name, corrected_at, reason,
          action_type, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        String(log.id),
        String(log.recordId || ''),
        String(log.sessionId || ''),
        String(log.schoolId || ''),
        String(log.classId || ''),
        String(log.academicSession || ''),
        String(log.term || ''),
        String(log.attendanceDate || ''),
        String(log.studentId || ''),
        String(log.studentName || ''),
        String(log.studentRegNumber || ''),
        log.previousStatus ?? null,
        String(log.newStatus || 'P'),
        String(log.correctedByEmail || ''),
        String(log.correctedByName || ''),
        String(log.correctedAt || new Date().toISOString()),
        String(log.reason || ''),
        String(log.actionType || 'correct'),
        '{}'
      )
    );
  }

  if (typeof db.batch === 'function' && stmts.length > 0) {
    // Execute in chunks of 40 statements to respect D1 batch limits
    for (let i = 0; i < stmts.length; i += 40) {
      await db.batch(stmts.slice(i, i + 40));
    }
  } else {
    for (const s of stmts) {
      await s.run();
    }
  }
}

export async function deleteStudentAttendanceSessionD1(
  db: D1Database,
  session: any,
  auditLogs: any[]
): Promise<void> {
  await ensureSupportTables(db);
  const stmts: D1PreparedStatement[] = [
    db.prepare('DELETE FROM student_attendance_records WHERE session_id = ?').bind(String(session.id)),
    db.prepare('DELETE FROM student_attendance_sessions WHERE id = ?').bind(String(session.id))
  ];
  for (const log of auditLogs) {
    stmts.push(
      db.prepare(`
        INSERT OR IGNORE INTO student_attendance_audit_logs (
          id, record_id, session_id, school_id, class_id, academic_session, term,
          attendance_date, student_id, student_name, student_reg_number, previous_status,
          new_status, corrected_by_email, corrected_by_name, corrected_at, reason,
          action_type, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        String(log.id),
        String(log.recordId || ''),
        String(log.sessionId || ''),
        String(log.schoolId || ''),
        String(log.classId || ''),
        String(log.academicSession || ''),
        String(log.term || ''),
        String(log.attendanceDate || ''),
        String(log.studentId || ''),
        String(log.studentName || ''),
        String(log.studentRegNumber || ''),
        log.previousStatus ?? null,
        String(log.newStatus || 'DELETED'),
        String(log.correctedByEmail || ''),
        String(log.correctedByName || ''),
        String(log.correctedAt || new Date().toISOString()),
        String(log.reason || ''),
        'delete',
        '{}'
      )
    );
  }
  if (typeof db.batch === 'function') {
    for (let i = 0; i < stmts.length; i += 40) {
      await db.batch(stmts.slice(i, i + 40));
    }
  } else {
    for (const s of stmts) await s.run();
  }
}

export async function listStudentAttendanceAuditLogsD1(
  db: D1Database,
  filters: { schoolId?: string; classId?: string; studentId?: string } = {}
): Promise<any[]> {
  await ensureSupportTables(db);
  const clauses: string[] = [];
  const binds: any[] = [];
  if (filters.schoolId) {
    clauses.push('school_id = ?');
    binds.push(filters.schoolId);
  }
  if (filters.classId) {
    clauses.push('class_id = ?');
    binds.push(filters.classId);
  }
  if (filters.studentId) {
    clauses.push('student_id = ?');
    binds.push(filters.studentId);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  try {
    const res = await db
      .prepare(`SELECT * FROM student_attendance_audit_logs ${whereSql} ORDER BY corrected_at DESC LIMIT 500`)
      .bind(...binds)
      .all<any>();
    return (res.results || []).map(mapStudentAttendanceAuditRow).filter(Boolean);
  } catch {
    return [];
  }
}

export async function listSchoolAcademicCalendarsD1(db: D1Database, schoolId?: string): Promise<any[]> {
  await ensureSupportTables(db);
  try {
    const sql = schoolId
      ? 'SELECT * FROM school_academic_calendars WHERE school_id = ? ORDER BY academic_session DESC, term ASC'
      : 'SELECT * FROM school_academic_calendars ORDER BY academic_session DESC, term ASC';
    const stmt = schoolId ? db.prepare(sql).bind(schoolId) : db.prepare(sql);
    const res = await stmt.all<any>();
    return (res.results || []).map(mapSchoolCalendarRow).filter(Boolean);
  } catch {
    return [];
  }
}

export async function upsertSchoolAcademicCalendarD1(db: D1Database, cal: any): Promise<any> {
  await ensureSupportTables(db);
  await db
    .prepare(`
      INSERT INTO school_academic_calendars (
        id, school_id, school_name, academic_session, term, opening_date, closing_date,
        weekend_days_json, public_holidays_json, school_holidays_json,
        special_non_school_days_json, allow_student_view, low_attendance_threshold,
        updated_by, updated_at, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(school_id, academic_session, term) DO UPDATE SET
        opening_date = excluded.opening_date,
        closing_date = excluded.closing_date,
        weekend_days_json = excluded.weekend_days_json,
        public_holidays_json = excluded.public_holidays_json,
        school_holidays_json = excluded.school_holidays_json,
        special_non_school_days_json = excluded.special_non_school_days_json,
        allow_student_view = excluded.allow_student_view,
        low_attendance_threshold = excluded.low_attendance_threshold,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `)
    .bind(
      String(cal.id),
      String(cal.schoolId || ''),
      String(cal.schoolName || ''),
      String(cal.academicSession || ''),
      String(cal.term || ''),
      String(cal.openingDate || ''),
      String(cal.closingDate || ''),
      JSON.stringify(cal.weekendDays || [0, 6]),
      JSON.stringify(cal.publicHolidays || []),
      JSON.stringify(cal.schoolHolidays || []),
      JSON.stringify(cal.specialNonSchoolDays || []),
      cal.allowStudentView === false ? 0 : 1,
      Number(cal.lowAttendanceThreshold || 75),
      String(cal.updatedBy || ''),
      String(cal.updatedAt || new Date().toISOString()),
      '{}'
    )
    .run();
  return cal;
}

export async function getAttendancePermissionsMapD1(db: D1Database): Promise<Record<string, string[]>> {
  await ensureSupportTables(db);
  try {
    const row = await db
      .prepare("SELECT data_json FROM generic_documents WHERE path = '_student_attendance_config/permissions' LIMIT 1")
      .first<any>();
    if (row?.data_json) {
      const parsed = safeJsonParse(row.data_json, {});
      if (parsed && typeof parsed.permissions === 'object' && parsed.permissions !== null) {
        return parsed.permissions;
      }
    }
  } catch {}
  return {};
}

export async function saveAttendancePermissionsMapD1(
  db: D1Database,
  permissions: Record<string, string[]>,
  updatedBy: string
): Promise<Record<string, string[]>> {
  await ensureSupportTables(db);
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
       VALUES ('_student_attendance_config/permissions', '_student_attendance_config', 'permissions', ?, ?)`
    )
    .bind(JSON.stringify({ permissions, updatedAt: now, updatedBy }), now)
    .run();
  return permissions;
}

// ==========================================
// 📢 DYNAMIC PROMOTIONAL POPUP D1 HELPERS
// ==========================================

function mapPromotionalPopupRow(row: any) {
  if (!row) return null;
  return {
    id: String(row.id || ''),
    title: String(row.title || ''),
    businessName: String(row.business_name || ''),
    headline: String(row.headline || ''),
    description: String(row.description || ''),
    bannerImage: String(row.banner_image || ''),
    logo: String(row.logo || ''),
    buttonText: String(row.button_text || 'Learn More'),
    buttonActionType: (row.button_action_type === 'EMAIL' || row.button_action_type === 'PHONE' ? row.button_action_type : 'WEBSITE') as 'WEBSITE' | 'EMAIL' | 'PHONE',
    buttonDestination: String(row.button_destination || ''),
    popupStatus: String(row.popup_status || 'draft'),
    isEnabled: Number(row.is_enabled) !== 0,
    displayDelay: Number(row.display_delay || 0),
    displayFrequency: String(row.display_frequency || 'once_per_session'),
    startDate: String(row.start_date || ''),
    endDate: String(row.end_date || ''),
    backgroundColor: String(row.background_color || '#FFFFFF'),
    buttonColor: String(row.button_color || '#DC2626'),
    buttonTextColor: String(row.button_text_color || '#FFFFFF'),
    textColor: String(row.text_color || '#0F172A'),
    fontFamily: String(row.font_family || 'Plus Jakarta Sans'),
    maxWidth: Number(row.max_width || 560),
    minHeight: Number(row.min_height || 0),
    borderRadius: Number(row.border_radius ?? 18),
    openInNewTab: Number(row.open_in_new_tab) !== 0,
    priority: Number(row.priority || 0),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    createdBy: String(row.created_by || ''),
    updatedBy: String(row.updated_by || '')
  };
}

export async function listPopupsD1(db: D1Database): Promise<any[]> {
  await ensureSupportTables(db);
  try {
    const res = await db
      .prepare('SELECT * FROM promotional_popups ORDER BY priority DESC, updated_at DESC')
      .all<any>();
    return (res.results || []).map(mapPromotionalPopupRow).filter(Boolean);
  } catch (err) {
    console.warn('[D1 POPUPS LIST WARNING]', err);
    return [];
  }
}

export async function getPopupByIdD1(db: D1Database, id: string): Promise<any | null> {
  if (!id) return null;
  await ensureSupportTables(db);
  try {
    const row = await db
      .prepare('SELECT * FROM promotional_popups WHERE id = ? LIMIT 1')
      .bind(id)
      .first<any>();
    return mapPromotionalPopupRow(row);
  } catch (err) {
    console.warn('[D1 POPUPS GET WARNING]', err);
    return null;
  }
}

export async function upsertPopupD1(db: D1Database, popup: any): Promise<any> {
  await ensureSupportTables(db);
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR REPLACE INTO promotional_popups (
        id, title, business_name, headline, description, banner_image, logo,
        button_text, button_action_type, button_destination, popup_status, is_enabled,
        display_delay, display_frequency, start_date, end_date,
        background_color, button_color, button_text_color, text_color,
        font_family, max_width, min_height, border_radius, open_in_new_tab,
        priority, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      String(popup.id),
      String(popup.title || ''),
      String(popup.businessName || ''),
      String(popup.headline || ''),
      String(popup.description || ''),
      String(popup.bannerImage || ''),
      String(popup.logo || ''),
      String(popup.buttonText || 'Learn More'),
      String(popup.buttonActionType || 'WEBSITE'),
      String(popup.buttonDestination || ''),
      String(popup.popupStatus || 'draft'),
      popup.isEnabled ? 1 : 0,
      Number(popup.displayDelay || 0),
      String(popup.displayFrequency || 'once_per_session'),
      String(popup.startDate || ''),
      String(popup.endDate || ''),
      String(popup.backgroundColor || '#FFFFFF'),
      String(popup.buttonColor || '#DC2626'),
      String(popup.buttonTextColor || '#FFFFFF'),
      String(popup.textColor || '#0F172A'),
      String(popup.fontFamily || 'Plus Jakarta Sans'),
      Number(popup.maxWidth || 560),
      Number(popup.minHeight || 0),
      Number(popup.borderRadius ?? 18),
      popup.openInNewTab === false ? 0 : 1,
      Number(popup.priority || 0),
      String(popup.createdAt || now),
      String(popup.updatedAt || now),
      String(popup.createdBy || ''),
      String(popup.updatedBy || '')
    )
    .run();

  return (await getPopupByIdD1(db, popup.id)) || popup;
}

export async function deletePopupD1(db: D1Database, id: string): Promise<void> {
  if (!id) return;
  await ensureSupportTables(db);
  await db.prepare('DELETE FROM promotional_popups WHERE id = ?').bind(id).run();
}










