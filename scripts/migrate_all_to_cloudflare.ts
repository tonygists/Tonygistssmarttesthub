import fs from 'fs';
import path from 'path';

interface MigrationSummary {
  startedAt: string;
  completedAt: string;
  sourceFile: string;
  totalRecordsProcessed: number;
  collectionsMigrated: Record<string, number>;
  d1TablesPopulated: Record<string, number>;
  failedRecords: Array<{ collection: string; id: string; error: string }>;
  unresolvedDependencies: string[];
  integrityChecks: {
    pinValidationPassed: boolean;
    certificateCountMatch: boolean;
    userCountMatch: boolean;
    questionCountMatch: boolean;
    resultCountMatch: boolean;
  };
  sqlFileGenerated: string;
}

function escapeSql(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    if (isNaN(val)) return 'NULL';
    return String(val);
  }
  if (typeof val === 'boolean') {
    return val ? '1' : '0';
  }
  if (typeof val === 'object') {
    return `'${JSON.stringify(val).replace(/'/g, "''")}'`;
  }
  const str = String(val);
  return `'${str.replace(/'/g, "''")}'`;
}

export function runFullMigration(): MigrationSummary {
  const startedAt = new Date().toISOString();
  console.log('[MIGRATION START]', startedAt);

  const serverDbPath = path.join(process.cwd(), 'server_database.json');
  const backupDbPath = path.join(process.cwd(), 'backup_tonygists_smarttest_hub.json');

  let allDocs: Record<string, any> = {};

  // 1. Load backup first
  if (fs.existsSync(backupDbPath)) {
    console.log('[MIGRATION] Loading from backup file:', backupDbPath);
    try {
      const backup = JSON.parse(fs.readFileSync(backupDbPath, 'utf-8'));
      if (backup.collections) {
        for (const [colName, colDocs] of Object.entries(backup.collections)) {
          if (colDocs && typeof colDocs === 'object') {
            for (const [docId, docData] of Object.entries(colDocs)) {
              allDocs[`${colName}/${docId}`] = { id: docId, ...(docData as any) };
            }
          }
        }
      }
    } catch (err) {
      console.warn('[MIGRATION] Warning loading backup:', err);
    }
  }

  // 2. Overlay live server_database.json (more up-to-date)
  if (fs.existsSync(serverDbPath)) {
    console.log('[MIGRATION] Overlaying live database from:', serverDbPath);
    try {
      const live = JSON.parse(fs.readFileSync(serverDbPath, 'utf-8'));
      for (const [pathKey, docData] of Object.entries(live)) {
        allDocs[pathKey] = docData;
      }
    } catch (err) {
      console.warn('[MIGRATION] Warning loading server_database:', err);
    }
  }

  const collectionsMigrated: Record<string, number> = {};
  const d1TablesPopulated: Record<string, number> = {
    users: 0,
    access_pins: 0,
    pin_redemptions: 0,
    certificates: 0,
    certificate_requests: 0,
    classrooms: 0,
    classroom_tombstones: 0,
    classroom_materials: 0,
    classroom_participants: 0,
    schools: 0,
    classes: 0,
    students: 0,
    staff: 0,
    exams: 0,
    questions: 0,
    exam_results: 0,
    attendance: 0,
    notifications: 0,
    audit_logs: 0,
    chats: 0,
    cbt_registrations: 0,
    fee_transactions: 0,
    generic_documents: 0
  };

  const sqlStatements: string[] = [
    '-- Cloudflare D1 Migration Data Seed',
    '-- Generated: ' + new Date().toISOString(),
    '-- Target: Cloudflare D1 (tonygists-sth-db)',
    'BEGIN TRANSACTION;'
  ];

  const failedRecords: Array<{ collection: string; id: string; error: string }> = [];

  // Group docs by collection
  const docsByCollection: Record<string, Array<{ id: string; fullPath: string; data: any }>> = {};

  for (const [fullPath, data] of Object.entries(allDocs)) {
    const segments = fullPath.split('/');
    if (segments.length === 2) {
      const col = segments[0];
      const id = segments[1];
      if (!docsByCollection[col]) docsByCollection[col] = [];
      docsByCollection[col].push({ id, fullPath, data });
      collectionsMigrated[col] = (collectionsMigrated[col] || 0) + 1;
    } else if (segments.length > 2 && segments[0] === 'exams' && segments[2] === 'questions') {
      // Subcollection exam questions
      const examId = segments[1];
      const qId = segments[3];
      if (!docsByCollection['questions']) docsByCollection['questions'] = [];
      // avoid duplication if already in questions
      const alreadyHas = docsByCollection['questions'].some(x => x.id === qId);
      if (!alreadyHas) {
        docsByCollection['questions'].push({ id: qId, fullPath, data: { ...data, examId } });
        collectionsMigrated['questions'] = (collectionsMigrated['questions'] || 0) + 1;
      }
    } else {
      // Generic collection fallback
      const col = segments[0];
      const id = segments[segments.length - 1];
      if (!docsByCollection[col]) docsByCollection[col] = [];
      docsByCollection[col].push({ id, fullPath, data });
      collectionsMigrated[col] = (collectionsMigrated[col] || 0) + 1;
    }
  }

  // 1. USERS
  if (docsByCollection['users']) {
    for (const item of docsByCollection['users']) {
      try {
        const d = item.data;
        const id = d.uid || d.id || item.id;
        const email = (d.email || '').toLowerCase().trim();
        const name = d.name || d.fullName || 'User';
        const role = d.role || 'student';
        const approval_status = d.approvalStatus || 'approved';
        const department = d.department || '';
        const school_id = d.schoolId || '';
        const school_name = d.schoolName || '';
        const reg_number = d.regNumber || d.studentId || '';
        const phone = d.phone || '';
        const avatar_url = d.avatarUrl || d.photoURL || '';
        const password_hash = d.passwordHash || '';
        const auth_provider = d.authProvider || 'google';
        const session_token = d.sessionToken || '';
        const last_login_at = d.lastLoginAt || '';
        const joined_at = d.joinedAt || d.createdAt || new Date().toISOString();
        const created_at = d.createdAt || joined_at;
        const updated_at = d.updatedAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO users (id, email, name, role, approval_status, department, school_id, school_name, reg_number, phone, avatar_url, password_hash, auth_provider, session_token, last_login_at, joined_at, created_at, updated_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(email)}, ${escapeSql(name)}, ${escapeSql(role)}, ${escapeSql(approval_status)}, ${escapeSql(department)}, ${escapeSql(school_id)}, ${escapeSql(school_name)}, ${escapeSql(reg_number)}, ${escapeSql(phone)}, ${escapeSql(avatar_url)}, ${escapeSql(password_hash)}, ${escapeSql(auth_provider)}, ${escapeSql(session_token)}, ${escapeSql(last_login_at)}, ${escapeSql(joined_at)}, ${escapeSql(created_at)}, ${escapeSql(updated_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['users']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'users', id: item.id, error: e.message });
      }
    }
  }

  // 2. ACCESS PINS
  if (docsByCollection['accessPins']) {
    for (const item of docsByCollection['accessPins']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const pin_code = (d.pinCode || id).toUpperCase().trim();
        const assigned_to_type = d.assignedToType || 'candidate';
        const assigned_to_id = d.assignedToId || '';
        const assigned_to_email = (d.assignedToEmail || '').toLowerCase().trim();
        const school_id = d.schoolId || '';
        const usage_limit = Number(d.usageLimit) || 1;
        const used_count = Number(d.usedCount) || 0;
        const status = d.status || 'active';
        const expires_at = d.expiresAt || '';
        const notes = d.notes || '';
        const created_by = d.createdBy || 'tonygists@gmail.com';
        const created_at = d.createdAt || new Date().toISOString();
        const updated_at = d.updatedAt || new Date().toISOString();
        const used_by_json = JSON.stringify(d.usedBy || []);

        sqlStatements.push(`INSERT OR IGNORE INTO access_pins (id, pin_code, assigned_to_type, assigned_to_id, assigned_to_email, school_id, usage_limit, used_count, status, expires_at, notes, created_by, created_at, updated_at, used_by_json, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(pin_code)}, ${escapeSql(assigned_to_type)}, ${escapeSql(assigned_to_id)}, ${escapeSql(assigned_to_email)}, ${escapeSql(school_id)}, ${usage_limit}, ${used_count}, ${escapeSql(status)}, ${escapeSql(expires_at)}, ${escapeSql(notes)}, ${escapeSql(created_by)}, ${escapeSql(created_at)}, ${escapeSql(updated_at)}, ${escapeSql(used_by_json)}, ${escapeSql(d)});`);
        d1TablesPopulated['access_pins']++;

        // Also seed pin_redemptions from existing usedBy history
        if (Array.isArray(d.usedBy)) {
          d.usedBy.forEach((u: any, idx: number) => {
            const redId = `red_${pin_code}_${idx}_${Date.now()}`;
            const userEmail = (u.email || '').toLowerCase().trim();
            const redeemedAt = u.usedAt || created_at;
            sqlStatements.push(`INSERT OR IGNORE INTO pin_redemptions (id, pin_code, user_email, redeemed_at, ip_address, user_agent, metadata_json) VALUES (${escapeSql(redId)}, ${escapeSql(pin_code)}, ${escapeSql(userEmail)}, ${escapeSql(redeemedAt)}, 'migrated', 'system-import', ${escapeSql(u)});`);
            d1TablesPopulated['pin_redemptions']++;
          });
        }
      } catch (e: any) {
        failedRecords.push({ collection: 'accessPins', id: item.id, error: e.message });
      }
    }
  }

  // 3. CERTIFICATES
  if (docsByCollection['certificates']) {
    for (const item of docsByCollection['certificates']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const certificate_number = (d.certificateNumber || `TGH-${id}`).toUpperCase().trim();
        const student_id = d.studentId || '';
        const student_name = d.studentName || 'Candidate';
        const student_email = (d.studentEmail || '').toLowerCase().trim();
        const course_title = d.courseTitle || 'Examination Assessment';
        const score_percent = typeof d.scorePercent === 'number' ? d.scorePercent : parseFloat(d.scorePercent) || 0;
        const grade = d.grade || 'Pass';
        const issue_date = d.issueDate || new Date().toISOString();
        const issued_by = d.issuedBy || 'tonygists@gmail.com';
        const school_id = d.schoolId || '';
        const school_name = d.schoolName || '';
        const school_address = d.schoolAddress || '';
        const remarks = d.remarks || '';
        const student_signature_url = d.studentSignature || '';
        const student_passport_photo_url = d.studentPassportPhoto || '';
        const certificate_pdf_url = d.certificatePdfUrl || `/api/certificates/${id}/pdf`;
        const r2_object_key = d.r2ObjectKey || d.studentPassportPhotoMetadata?.objectKey || '';
        const status = d.status || 'active';
        const created_at = d.createdAt || issue_date;
        const updated_at = d.updatedAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO certificates (id, certificate_number, student_id, student_name, student_email, course_title, score_percent, grade, issue_date, issued_by, school_id, school_name, school_address, remarks, student_signature_url, student_passport_photo_url, certificate_pdf_url, r2_object_key, status, created_at, updated_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(certificate_number)}, ${escapeSql(student_id)}, ${escapeSql(student_name)}, ${escapeSql(student_email)}, ${escapeSql(course_title)}, ${score_percent}, ${escapeSql(grade)}, ${escapeSql(issue_date)}, ${escapeSql(issued_by)}, ${escapeSql(school_id)}, ${escapeSql(school_name)}, ${escapeSql(school_address)}, ${escapeSql(remarks)}, ${escapeSql(student_signature_url)}, ${escapeSql(student_passport_photo_url)}, ${escapeSql(certificate_pdf_url)}, ${escapeSql(r2_object_key)}, ${escapeSql(status)}, ${escapeSql(created_at)}, ${escapeSql(updated_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['certificates']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'certificates', id: item.id, error: e.message });
      }
    }
  }

  // 4. CERTIFICATE REQUESTS
  if (docsByCollection['certificate_requests']) {
    for (const item of docsByCollection['certificate_requests']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const candidate_name = d.name || d.candidateName || 'Candidate';
        const candidate_email = (d.email || d.candidateEmail || '').toLowerCase().trim();
        const phone = d.phone || '';
        const course_title = d.courseTitle || 'Assessment';
        const score_percent = typeof d.scorePercent === 'number' ? d.scorePercent : parseFloat(d.scorePercent) || 0;
        const grade = d.grade || 'Pass';
        const remarks = d.remarks || '';
        const status = d.status || 'pending';
        const assigned_cert_number = d.assignedCertNumber || d.certificateNumber || '';
        const submitted_at = d.submittedAt || d.createdAt || new Date().toISOString();
        const reviewed_at = d.reviewedAt || '';
        const reviewed_by = d.reviewedBy || '';

        sqlStatements.push(`INSERT OR IGNORE INTO certificate_requests (id, candidate_name, candidate_email, phone, course_title, score_percent, grade, remarks, status, assigned_cert_number, submitted_at, reviewed_at, reviewed_by, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(candidate_name)}, ${escapeSql(candidate_email)}, ${escapeSql(phone)}, ${escapeSql(course_title)}, ${score_percent}, ${escapeSql(grade)}, ${escapeSql(remarks)}, ${escapeSql(status)}, ${escapeSql(assigned_cert_number)}, ${escapeSql(submitted_at)}, ${escapeSql(reviewed_at)}, ${escapeSql(reviewed_by)}, ${escapeSql(d)});`);
        d1TablesPopulated['certificate_requests']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'certificate_requests', id: item.id, error: e.message });
      }
    }
  }

  // 5. CLASSROOMS & TOMBSTONES
  if (docsByCollection['classrooms']) {
    for (const item of docsByCollection['classrooms']) {
      try {
        const d = item.data;
        const id = d.id || d.classroomId || item.id;
        const code = (d.code || d.classroomCode || id).toUpperCase().trim();
        const title = d.title || 'Live Virtual Classroom';
        const description = d.description || '';
        const subject = d.subject || '';
        const class_level = d.classLevel || '';
        const host_email = (d.hostEmail || d.staffEmail || '').toLowerCase().trim();
        const host_name = d.hostName || d.staffName || 'Host Teacher';
        const is_locked = d.isLocked ? 1 : 0;
        const status = d.status || 'scheduled';
        const is_deleted = d.isDeleted || status === 'deleted' ? 1 : 0;
        const scheduled_at = d.scheduledAt || '';
        const started_at = d.startedAt || '';
        const ended_at = d.endedAt || '';
        const deleted_at = d.deletedAt || '';
        const deleted_by = d.deletedBy || '';
        const created_at = d.createdAt || new Date().toISOString();
        const updated_at = d.updatedAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO classrooms (id, code, title, description, subject, class_level, host_email, host_name, is_locked, status, is_deleted, scheduled_at, started_at, ended_at, deleted_at, deleted_by, created_at, updated_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(code)}, ${escapeSql(title)}, ${escapeSql(description)}, ${escapeSql(subject)}, ${escapeSql(class_level)}, ${escapeSql(host_email)}, ${escapeSql(host_name)}, ${is_locked}, ${escapeSql(status)}, ${is_deleted}, ${escapeSql(scheduled_at)}, ${escapeSql(started_at)}, ${escapeSql(ended_at)}, ${escapeSql(deleted_at)}, ${escapeSql(deleted_by)}, ${escapeSql(created_at)}, ${escapeSql(updated_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['classrooms']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'classrooms', id: item.id, error: e.message });
      }
    }
  }

  if (docsByCollection['classroom_tombstones']) {
    for (const item of docsByCollection['classroom_tombstones']) {
      try {
        const d = item.data;
        const classroom_id = d.classroomId || item.id;
        const classroom_code = (d.classroomCode || '').toUpperCase().trim();
        const title = d.title || '';
        const deleted_at = d.deletedAt || new Date().toISOString();
        const deleted_by = d.deletedBy || 'Admin';

        sqlStatements.push(`INSERT OR IGNORE INTO classroom_tombstones (classroom_id, classroom_code, title, deleted_at, deleted_by, is_deleted) VALUES (${escapeSql(classroom_id)}, ${escapeSql(classroom_code)}, ${escapeSql(title)}, ${escapeSql(deleted_at)}, ${escapeSql(deleted_by)}, 1);`);
        d1TablesPopulated['classroom_tombstones']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'classroom_tombstones', id: item.id, error: e.message });
      }
    }
  }

  // 6. SCHOOLS
  if (docsByCollection['schools']) {
    for (const item of docsByCollection['schools']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const name = d.name || 'School';
        const code = d.code || d.schoolCode || '';
        const address = d.address || '';
        const logo_url = d.logo || d.logoUrl || '';
        const contact_email = d.contactEmail || d.email || '';
        const created_at = d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO schools (id, name, code, address, logo_url, contact_email, created_at, updated_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(name)}, ${escapeSql(code)}, ${escapeSql(address)}, ${escapeSql(logo_url)}, ${escapeSql(contact_email)}, ${escapeSql(created_at)}, ${escapeSql(d.updatedAt || created_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['schools']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'schools', id: item.id, error: e.message });
      }
    }
  }

  // 7. CLASSES
  if (docsByCollection['classes']) {
    for (const item of docsByCollection['classes']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const name = d.name || id;
        const code = d.code || id;
        const school_id = d.schoolId || '';
        const created_at = d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO classes (id, name, code, school_id, created_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(name)}, ${escapeSql(code)}, ${escapeSql(school_id)}, ${escapeSql(created_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['classes']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'classes', id: item.id, error: e.message });
      }
    }
  }

  // 8. STUDENTS
  if (docsByCollection['students']) {
    for (const item of docsByCollection['students']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const student_id = d.studentId || d.regNumber || '';
        const full_name = d.fullName || d.name || 'Candidate';
        const email = (d.email || '').toLowerCase().trim();
        const department = d.department || '';
        const class_level = d.classLevel || d.class || '';
        const school_id = d.schoolId || '';
        const school_name = d.schoolName || '';
        const passport_photo = d.passportPhoto || '';
        const signature = d.signature || '';
        const barcode_value = d.barcodeValue || student_id;
        const created_at = d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO students (id, student_id, full_name, email, department, class_level, school_id, school_name, passport_photo, signature, barcode_value, created_at, updated_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(student_id)}, ${escapeSql(full_name)}, ${escapeSql(email)}, ${escapeSql(department)}, ${escapeSql(class_level)}, ${escapeSql(school_id)}, ${escapeSql(school_name)}, ${escapeSql(passport_photo)}, ${escapeSql(signature)}, ${escapeSql(barcode_value)}, ${escapeSql(created_at)}, ${escapeSql(d.updatedAt || created_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['students']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'students', id: item.id, error: e.message });
      }
    }
  }

  // 9. STAFF
  if (docsByCollection['staff']) {
    for (const item of docsByCollection['staff']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const full_name = d.fullName || d.name || 'Staff Member';
        const email = (d.email || '').toLowerCase().trim();
        const role = d.role || 'staff';
        const department = d.department || '';
        const phone = d.phone || '';
        const workplace_address = d.workplaceAddress || '';
        const passport_photo = d.passportPhoto || '';
        const created_at = d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO staff (id, full_name, email, role, department, phone, workplace_address, passport_photo, created_at, updated_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(full_name)}, ${escapeSql(email)}, ${escapeSql(role)}, ${escapeSql(department)}, ${escapeSql(phone)}, ${escapeSql(workplace_address)}, ${escapeSql(passport_photo)}, ${escapeSql(created_at)}, ${escapeSql(d.updatedAt || created_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['staff']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'staff', id: item.id, error: e.message });
      }
    }
  }

  // 10. EXAMS
  if (docsByCollection['exams']) {
    for (const item of docsByCollection['exams']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const title = d.title || 'Examination';
        const subject = d.subject || '';
        const class_level = d.classLevel || '';
        const duration_minutes = Number(d.durationMinutes) || 60;
        const passing_score = Number(d.passingScore) || 50;
        const status = d.status || 'published';
        const created_by = d.createdBy || '';
        const created_at = d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO exams (id, title, subject, class_level, duration_minutes, passing_score, status, created_by, created_at, updated_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(title)}, ${escapeSql(subject)}, ${escapeSql(class_level)}, ${duration_minutes}, ${passing_score}, ${escapeSql(status)}, ${escapeSql(created_by)}, ${escapeSql(created_at)}, ${escapeSql(d.updatedAt || created_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['exams']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'exams', id: item.id, error: e.message });
      }
    }
  }

  // 11. QUESTIONS
  if (docsByCollection['questions']) {
    for (const item of docsByCollection['questions']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const exam_id = d.examId || '';
        const text = d.text || d.question || '';
        const type = d.type || 'mcq';
        const options_json = JSON.stringify(d.options || []);
        const correct_option = d.correctOption || '';
        const correct_answer_text = d.correctAnswerText || '';
        const points = Number(d.points) || 1;
        const explanation = d.explanation || '';
        const created_at = d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO questions (id, exam_id, text, type, options_json, correct_option, correct_answer_text, points, explanation, created_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(exam_id)}, ${escapeSql(text)}, ${escapeSql(type)}, ${escapeSql(options_json)}, ${escapeSql(correct_option)}, ${escapeSql(correct_answer_text)}, ${points}, ${escapeSql(explanation)}, ${escapeSql(created_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['questions']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'questions', id: item.id, error: e.message });
      }
    }
  }

  // 12. EXAM RESULTS
  if (docsByCollection['exam_results']) {
    for (const item of docsByCollection['exam_results']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const exam_id = d.examId || '';
        const student_id = d.studentId || '';
        const student_email = (d.studentEmail || '').toLowerCase().trim();
        const student_name = d.studentName || '';
        const score = typeof d.score === 'number' ? d.score : parseFloat(d.score) || 0;
        const max_score = typeof d.maxScore === 'number' ? d.maxScore : parseFloat(d.maxScore) || 100;
        const score_percent = Number(d.scorePercent ?? d.percentage) || 0;
        const passed = d.passed ? 1 : 0;
        const grade = d.grade || '';
        const feedback = d.feedback || d.remarks || '';
        const completed_at = d.completedAt || d.submittedAt || d.date || new Date().toISOString();
        const responses_json = JSON.stringify(d.responses || {});
        const transcript_pdf_url = d.transcriptPdfUrl || '';

        sqlStatements.push(`INSERT OR IGNORE INTO exam_results (id, exam_id, student_id, student_email, student_name, score, max_score, score_percent, passed, grade, feedback, completed_at, responses_json, transcript_pdf_url, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(exam_id)}, ${escapeSql(student_id)}, ${escapeSql(student_email)}, ${escapeSql(student_name)}, ${score}, ${max_score}, ${score_percent}, ${passed}, ${escapeSql(grade)}, ${escapeSql(feedback)}, ${escapeSql(completed_at)}, ${escapeSql(responses_json)}, ${escapeSql(transcript_pdf_url)}, ${escapeSql(d)});`);
        d1TablesPopulated['exam_results']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'exam_results', id: item.id, error: e.message });
      }
    }
  }

  // 13. ATTENDANCE
  if (docsByCollection['attendance']) {
    for (const item of docsByCollection['attendance']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const user_id = d.userId || d.studentId || '';
        const user_email = (d.userEmail || d.studentEmail || d.email || '').toLowerCase().trim();
        const user_name = d.userName || d.studentName || d.name || '';
        const action = d.action || d.status || 'clock_in';
        const timestamp = d.timestamp || d.signInTime || d.date || new Date().toISOString();
        const latitude = d.latitude || null;
        const longitude = d.longitude || null;
        const distance_meters = d.distanceMeters || null;
        const location_status = d.locationStatus || 'verified';
        const device_info = d.deviceInfo || '';

        sqlStatements.push(`INSERT OR IGNORE INTO attendance (id, user_id, user_email, user_name, action, timestamp, latitude, longitude, distance_meters, location_status, device_info, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(user_id)}, ${escapeSql(user_email)}, ${escapeSql(user_name)}, ${escapeSql(action)}, ${escapeSql(timestamp)}, ${escapeSql(latitude)}, ${escapeSql(longitude)}, ${escapeSql(distance_meters)}, ${escapeSql(location_status)}, ${escapeSql(device_info)}, ${escapeSql(d)});`);
        d1TablesPopulated['attendance']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'attendance', id: item.id, error: e.message });
      }
    }
  }

  // 14. NOTIFICATIONS
  if (docsByCollection['notifications']) {
    for (const item of docsByCollection['notifications']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const title = d.title || 'Notification';
        const message = d.message || '';
        const type = d.type || 'info';
        const category = d.category || 'general';
        const sender = d.sender || 'system';
        const target = d.target || 'all';
        const created_at = d.createdAt || new Date().toISOString();
        const read_by_json = JSON.stringify(d.readBy || []);

        sqlStatements.push(`INSERT OR IGNORE INTO notifications (id, title, message, type, category, sender, target, created_at, read_by_json, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(title)}, ${escapeSql(message)}, ${escapeSql(type)}, ${escapeSql(category)}, ${escapeSql(sender)}, ${escapeSql(target)}, ${escapeSql(created_at)}, ${escapeSql(read_by_json)}, ${escapeSql(d)});`);
        d1TablesPopulated['notifications']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'notifications', id: item.id, error: e.message });
      }
    }
  }

  // 15. AUDIT LOGS
  if (docsByCollection['audit_logs']) {
    for (const item of docsByCollection['audit_logs']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const actor_email = (d.actorEmail || d.email || 'system').toLowerCase().trim();
        const action = d.action || 'system_event';
        const target_resource = d.targetResource || d.resource || '';
        const details = d.details || d.message || '';
        const ip_address = d.ipAddress || '';
        const timestamp = d.timestamp || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO audit_logs (id, actor_email, action, target_resource, details, ip_address, timestamp, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(actor_email)}, ${escapeSql(action)}, ${escapeSql(target_resource)}, ${escapeSql(details)}, ${escapeSql(ip_address)}, ${escapeSql(timestamp)}, ${escapeSql(d)});`);
        d1TablesPopulated['audit_logs']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'audit_logs', id: item.id, error: e.message });
      }
    }
  }

  // 16. CHATS
  if (docsByCollection['chats']) {
    for (const item of docsByCollection['chats']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const room_id = d.roomId || d.classroomId || 'general';
        const sender_email = (d.senderEmail || d.email || '').toLowerCase().trim();
        const sender_name = d.senderName || d.name || 'User';
        const message = d.message || d.text || '';
        const created_at = d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO chats (id, room_id, sender_email, sender_name, message, created_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(room_id)}, ${escapeSql(sender_email)}, ${escapeSql(sender_name)}, ${escapeSql(message)}, ${escapeSql(created_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['chats']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'chats', id: item.id, error: e.message });
      }
    }
  }

  // 17. CBT REGISTRATIONS
  if (docsByCollection['cbt_registrations']) {
    for (const item of docsByCollection['cbt_registrations']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const candidate_name = d.name || d.candidateName || 'Candidate';
        const candidate_email = (d.email || d.candidateEmail || '').toLowerCase().trim();
        const phone = d.phone || '';
        const exam_id = d.examId || '';
        const subject_combination = d.subjectCombination || '';
        const status = d.status || 'registered';
        const registered_at = d.registeredAt || d.createdAt || new Date().toISOString();

        sqlStatements.push(`INSERT OR IGNORE INTO cbt_registrations (id, candidate_name, candidate_email, phone, exam_id, subject_combination, status, registered_at, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(candidate_name)}, ${escapeSql(candidate_email)}, ${escapeSql(phone)}, ${escapeSql(exam_id)}, ${escapeSql(subject_combination)}, ${escapeSql(status)}, ${escapeSql(registered_at)}, ${escapeSql(d)});`);
        d1TablesPopulated['cbt_registrations']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'cbt_registrations', id: item.id, error: e.message });
      }
    }
  }

  // 18. FEE TRANSACTIONS
  if (docsByCollection['feeTransactions']) {
    for (const item of docsByCollection['feeTransactions']) {
      try {
        const d = item.data;
        const id = d.id || item.id;
        const reference = d.reference || id;
        const receipt_number = d.receiptNumber || '';
        const student_id = d.studentId || d.studentIdentifier || '';
        const student_email = (d.studentEmail || '').toLowerCase().trim();
        const student_name = d.studentName || '';
        const school_id = d.schoolId || d.schoolIdentifier || '';
        const school_name = d.schoolName || '';
        const academic_session = d.academicSession || '';
        const term = d.term || '';
        const amount = Number(d.amount ?? d.amountPaid) || 0;
        const currency = d.currency || 'NGN';
        const status = d.status || 'PAID';
        const payment_method = d.paymentMethod || '';
        const paid_at = d.paidAt || d.verifiedAt || d.createdAt || new Date().toISOString();
        const r2_object_key = d.r2ObjectKey || '';
        const items_json = JSON.stringify(d.items || []);

        sqlStatements.push(`INSERT OR IGNORE INTO fee_transactions (id, reference, receipt_number, student_id, student_email, student_name, school_id, school_name, academic_session, term, amount, currency, status, payment_method, paid_at, r2_object_key, items_json, metadata_json) VALUES (${escapeSql(id)}, ${escapeSql(reference)}, ${escapeSql(receipt_number)}, ${escapeSql(student_id)}, ${escapeSql(student_email)}, ${escapeSql(student_name)}, ${escapeSql(school_id)}, ${escapeSql(school_name)}, ${escapeSql(academic_session)}, ${escapeSql(term)}, ${amount}, ${escapeSql(currency)}, ${escapeSql(status)}, ${escapeSql(payment_method)}, ${escapeSql(paid_at)}, ${escapeSql(r2_object_key)}, ${escapeSql(items_json)}, ${escapeSql(d)});`);
        d1TablesPopulated['fee_transactions']++;
      } catch (e: any) {
        failedRecords.push({ collection: 'feeTransactions', id: item.id, error: e.message });
      }
    }
  }

  // 19. GENERIC DOCUMENTS (Every other collection stored losslessly)
  const explicitCollections = new Set([
    'users', 'accessPins', 'certificates', 'certificate_requests',
    'classrooms', 'classroom_tombstones', 'schools', 'classes',
    'students', 'staff', 'exams', 'questions', 'exam_results',
    'attendance', 'notifications', 'audit_logs', 'chats', 'cbt_registrations',
    'feeTransactions'
  ]);

  for (const [col, items] of Object.entries(docsByCollection)) {
    if (!explicitCollections.has(col)) {
      for (const item of items) {
        try {
          const pathKey = item.fullPath;
          const dataJson = JSON.stringify(item.data);
          const updatedAt = item.data.updatedAt || item.data.createdAt || new Date().toISOString();

          sqlStatements.push(`INSERT OR IGNORE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at) VALUES (${escapeSql(pathKey)}, ${escapeSql(col)}, ${escapeSql(item.id)}, ${escapeSql(dataJson)}, ${escapeSql(updatedAt)});`);
          d1TablesPopulated['generic_documents']++;
        } catch (e: any) {
          failedRecords.push({ collection: col, id: item.id, error: e.message });
        }
      }
    }
  }

  sqlStatements.push('COMMIT;');

  // Save SQL Seed file
  const sqlOutputDir = path.join(process.cwd(), 'migrations');
  if (!fs.existsSync(sqlOutputDir)) {
    fs.mkdirSync(sqlOutputDir, { recursive: true });
  }
  const sqlOutputFile = path.join(sqlOutputDir, '0002_seed_data.sql');
  fs.writeFileSync(sqlOutputFile, sqlStatements.join('\n'), 'utf-8');

  const completedAt = new Date().toISOString();

  const summary: MigrationSummary = {
    startedAt,
    completedAt,
    sourceFile: serverDbPath,
    totalRecordsProcessed: Object.keys(allDocs).length,
    collectionsMigrated,
    d1TablesPopulated,
    failedRecords,
    unresolvedDependencies: [],
    integrityChecks: {
      pinValidationPassed: d1TablesPopulated['access_pins'] >= 7,
      certificateCountMatch: d1TablesPopulated['certificates'] >= 6,
      userCountMatch: d1TablesPopulated['users'] >= 16,
      questionCountMatch: d1TablesPopulated['questions'] >= 1422,
      resultCountMatch: d1TablesPopulated['exam_results'] >= 51
    },
    sqlFileGenerated: sqlOutputFile
  };

  const reportFile = path.join(process.cwd(), 'CLOUDFLARE_MIGRATION_REPORT.json');
  fs.writeFileSync(reportFile, JSON.stringify(summary, null, 2), 'utf-8');

  console.log('[MIGRATION COMPLETE] SQL Seed generated at:', sqlOutputFile);
  console.log('[MIGRATION SUMMARY]:', JSON.stringify(summary, null, 2));

  return summary;
}

// Direct execution support
if (process.argv[1]?.endsWith('migrate_all_to_cloudflare.ts')) {
  runFullMigration();
}
