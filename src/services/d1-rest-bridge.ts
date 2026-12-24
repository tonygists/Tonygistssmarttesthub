/**
 * Cloudflare D1 HTTP REST Bridge for Node/Express Server
 *
 * When CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are present in process.env,
 * connects server.ts directly to the existing Cloudflare D1 database
 * (`9de5ceb4-6d44-4c10-8f16-254e5c424284`) without resetting or overwriting records.
 */

export interface D1RestConfig {
  accountId: string;
  databaseId: string;
  apiToken: string;
}

export function getD1RestConfig(): D1RestConfig | null {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || process.env.R2_ACCOUNT_ID || '').trim();
  const databaseId = (process.env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();

  if (!accountId || !apiToken || !databaseId) {
    return null;
  }
  return { accountId, databaseId, apiToken };
}

export function isD1RestConfigured(): boolean {
  return Boolean(getD1RestConfig());
}

export async function executeD1RestQuery<T = any>(
  sql: string,
  params: any[] = []
): Promise<T[]> {
  const cfg = getD1RestConfig();
  if (!cfg) {
    throw new Error('Cloudflare D1 REST credentials are not configured');
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/d1/database/${encodeURIComponent(cfg.databaseId)}/query`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ sql, params })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`D1 REST query failed (${res.status}): ${errText}`);
  }

  const body: any = await res.json();
  if (!body.success) {
    throw new Error(body.errors?.[0]?.message || 'Cloudflare D1 REST returned unsuccessful response');
  }

  return body.result?.[0]?.results || [];
}

function safeJson(raw: any, fallback: any = {}): any {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Non-destructive startup hydration from existing Cloudflare D1 database into memory map.
 * Preserves existing records and never overwrites newer fields blindly.
 */
export async function hydrateMemoryFromD1(dbDocs: Map<string, any>): Promise<{
  connected: boolean;
  importedCount: number;
  tableCounts: Record<string, number>;
  error?: string;
}> {
  const tableCounts: Record<string, number> = {};
  if (!isD1RestConfigured()) {
    return { connected: false, importedCount: 0, tableCounts };
  }

  let importedCount = 0;
  const tableToCol: Array<{ table: string; col: string; idField?: string }> = [
    { table: 'users', col: 'users' },
    { table: 'students', col: 'students' },
    { table: 'staff', col: 'staff' },
    { table: 'schools', col: 'schools' },
    { table: 'classes', col: 'classes' },
    { table: 'access_pins', col: 'accessPins' },
    { table: 'pin_redemptions', col: 'pin_redemptions' },
    { table: 'certificates', col: 'certificates' },
    { table: 'certificate_requests', col: 'certificate_requests' },
    { table: 'classrooms', col: 'classrooms' },
    { table: 'classroom_tombstones', col: 'classroom_tombstones', idField: 'classroom_id' },
    { table: 'classroom_materials', col: 'classroom_materials' },
    { table: 'classroom_participants', col: 'classroom_participants' },
    { table: 'exams', col: 'exams' },
    { table: 'questions', col: 'questions' },
    { table: 'exam_results', col: 'exam_results' },
    { table: 'attendance', col: 'attendance' },
    { table: 'notifications', col: 'notifications' },
    { table: 'audit_logs', col: 'audit_logs' },
    { table: 'chats', col: 'chats' },
    { table: 'cbt_registrations', col: 'cbt_registrations' },
    { table: 'account_deletions', col: 'account_deletions' },
    { table: 'fee_transactions', col: 'feeTransactions' }
  ];

  try {
    for (const mapping of tableToCol) {
      try {
        const rows = await executeD1RestQuery(`SELECT * FROM ${mapping.table}`);
        tableCounts[mapping.table] = rows.length;
        for (const row of rows) {
          const docId = String(row[mapping.idField || 'id'] || '').trim();
          if (!docId) continue;
          const meta = safeJson(row.metadata_json, {});
          const merged = {
            ...meta,
            id: docId,
            ...(mapping.col === 'users'
              ? {
                  uid: meta.uid || docId,
                  email: (row.email || meta.email || '').toLowerCase().trim(),
                  name: meta.name || row.name,
                  role: row.role || meta.role || 'student',
                  approvalStatus: row.approval_status || meta.approvalStatus || 'approved',
                  regNumber: meta.regNumber || row.reg_number || '',
                  schoolId: meta.schoolId ?? row.school_id ?? '',
                  schoolName: meta.schoolName ?? row.school_name ?? ''
                }
              : {}),
            ...(mapping.col === 'students'
              ? {
                  studentId: meta.studentId || row.student_id || '',
                  fullName: meta.fullName || row.full_name || '',
                  email: (row.email || meta.email || '').toLowerCase().trim(),
                  schoolId: meta.schoolId ?? row.school_id ?? '',
                  schoolName: meta.schoolName ?? row.school_name ?? ''
                }
              : {}),
            ...(mapping.col === 'staff'
              ? {
                  fullName: meta.fullName || row.full_name || '',
                  email: (row.email || meta.email || '').toLowerCase().trim(),
                  role: row.role || meta.role || 'staff'
                }
              : {})
          };
          const pathKey = `${mapping.col}/${docId}`;
          const existing = dbDocs.get(pathKey);
          dbDocs.set(pathKey, existing ? { ...merged, ...existing } : merged);

          if (mapping.col === 'questions' && merged.examId) {
            const subPath = `exams/${merged.examId}/questions/${docId}`;
            const subExisting = dbDocs.get(subPath);
            dbDocs.set(subPath, subExisting ? { ...merged, ...subExisting } : merged);
          }
          importedCount++;
        }
      } catch {
        // Optional tables like account_deletions or fee_transactions may not exist yet before migration 0003
      }
    }

    try {
      const genericRows = await executeD1RestQuery(`SELECT * FROM generic_documents`);
      tableCounts['generic_documents'] = genericRows.length;
      for (const row of genericRows) {
        if (!row.path) continue;
        const parsed = safeJson(row.data_json, {});
        const existing = dbDocs.get(row.path);
        dbDocs.set(row.path, existing ? { ...parsed, ...existing } : { id: row.doc_id, ...parsed });
        importedCount++;
      }
    } catch {
      // Ignore if generic_documents missing
    }

    try {
      const countdownRows = await executeD1RestQuery(`SELECT * FROM countdown_events`);
      tableCounts['countdown_events'] = countdownRows.length;
      for (const row of countdownRows) {
        if (!row.id) continue;
        const ev = {
          id: String(row.id),
          title: String(row.title || ''),
          description: String(row.description || ''),
          category: String(row.category || 'custom'),
          targetDate: String(row.target_date || ''),
          timezone: String(row.timezone || 'UTC'),
          completionMessage: String(row.completion_message || ''),
          backgroundImageUrl: String(row.background_image_url || ''),
          theme: row.theme === 'light' ? 'light' : 'dark',
          colorPreset: String(row.color_preset || 'royal_aurora'),
          customColors: safeJson(row.custom_colors_json, {}),
          showBranding: Number(row.show_branding) !== 0,
          brandingText: String(row.branding_text || 'Powered by Tonygists'),
          brandingUrl: String(row.branding_url || 'https://sth.tonygists.name.ng'),
          status: String(row.status || 'draft'),
          isActive: Number(row.is_active) === 1,
          isDefault: Number(row.is_default) === 1,
          publishAt: String(row.publish_at || ''),
          targetDomains: safeJson(row.target_domains_json, ['*']),
          layoutStyle: String(row.layout_style || 'hero_banner'),
          createdAt: String(row.created_at || ''),
          updatedAt: String(row.updated_at || ''),
          createdBy: String(row.created_by || ''),
          updatedBy: String(row.updated_by || '')
        };
        const pathKey = `countdowns/${ev.id}`;
        if (!dbDocs.has(pathKey)) {
          dbDocs.set(pathKey, ev);
          importedCount++;
        }
      }
    } catch {
      // Ignore if countdown_events table has not been created yet
    }

    try {
      const popupRows = await executeD1RestQuery(`SELECT * FROM promotional_popups`);
      tableCounts['promotional_popups'] = popupRows.length;
      for (const row of popupRows) {
        if (!row.id) continue;
        const p = {
          id: String(row.id),
          title: String(row.title || ''),
          businessName: String(row.business_name || ''),
          headline: String(row.headline || ''),
          description: String(row.description || ''),
          bannerImage: String(row.banner_image || ''),
          logo: String(row.logo || ''),
          buttonText: String(row.button_text || 'Learn More'),
          buttonActionType:
            row.button_action_type === 'EMAIL' || row.button_action_type === 'PHONE'
              ? row.button_action_type
              : 'WEBSITE',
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
        const pathKey = `popups/${p.id}`;
        if (!dbDocs.has(pathKey)) {
          dbDocs.set(pathKey, p);
          importedCount++;
        }
      }
    } catch {
      // Ignore if promotional_popups table has not been created yet
    }

    try {
      const sessRows = await executeD1RestQuery(`SELECT * FROM student_attendance_sessions`);
      tableCounts['student_attendance_sessions'] = sessRows.length;
      for (const row of sessRows) {
        if (!row.id) continue;
        const pathKey = `student_attendance_sessions/${row.id}`;
        if (!dbDocs.has(pathKey)) {
          dbDocs.set(pathKey, {
            id: String(row.id),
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
          });
          importedCount++;
        }
      }

      const recRows = await executeD1RestQuery(`SELECT * FROM student_attendance_records`);
      tableCounts['student_attendance_records'] = recRows.length;
      for (const row of recRows) {
        if (!row.id) continue;
        const pathKey = `student_attendance_records/${row.id}`;
        if (!dbDocs.has(pathKey)) {
          dbDocs.set(pathKey, {
            id: String(row.id),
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
            status: String(row.status || 'P'),
            remarks: String(row.remarks || ''),
            markedBy: String(row.marked_by || ''),
            markedByName: String(row.marked_by_name || ''),
            updatedBy: String(row.updated_by || ''),
            updatedByName: String(row.updated_by_name || ''),
            createdAt: String(row.created_at || ''),
            updatedAt: String(row.updated_at || ''),
            clientMutationId: String(row.client_mutation_id || '')
          });
          importedCount++;
        }
      }

      const auditRows = await executeD1RestQuery(`SELECT * FROM student_attendance_audit_logs`);
      tableCounts['student_attendance_audit_logs'] = auditRows.length;
      for (const row of auditRows) {
        if (!row.id) continue;
        const pathKey = `student_attendance_audit_logs/${row.id}`;
        if (!dbDocs.has(pathKey)) {
          dbDocs.set(pathKey, {
            id: String(row.id),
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
          });
          importedCount++;
        }
      }

      const calRows = await executeD1RestQuery(`SELECT * FROM school_academic_calendars`);
      tableCounts['school_academic_calendars'] = calRows.length;
      for (const row of calRows) {
        if (!row.id) continue;
        const pathKey = `school_academic_calendars/${row.id}`;
        if (!dbDocs.has(pathKey)) {
          dbDocs.set(pathKey, {
            id: String(row.id),
            schoolId: String(row.school_id || ''),
            schoolName: String(row.school_name || ''),
            academicSession: String(row.academic_session || ''),
            term: String(row.term || ''),
            openingDate: String(row.opening_date || ''),
            closingDate: String(row.closing_date || ''),
            weekendDays: safeJson(row.weekend_days_json, [0, 6]),
            publicHolidays: safeJson(row.public_holidays_json, []),
            schoolHolidays: safeJson(row.school_holidays_json, []),
            specialNonSchoolDays: safeJson(row.special_non_school_days_json, []),
            allowStudentView: Number(row.allow_student_view) !== 0,
            lowAttendanceThreshold: Number(row.low_attendance_threshold || 75),
            updatedBy: String(row.updated_by || ''),
            updatedAt: String(row.updated_at || '')
          });
          importedCount++;
        }
      }
    } catch {
      // Ignore if student attendance tables are not created yet
    }

    return { connected: true, importedCount, tableCounts };
  } catch (err: any) {
    return {
      connected: false,
      importedCount,
      tableCounts,
      error: err?.message || 'D1 REST hydration failed'
    };
  }
}

let d1PopupTableEnsured = false;

export async function ensurePopupTableD1Rest(): Promise<void> {
  if (!isD1RestConfigured() || d1PopupTableEnsured) return;
  try {
    await executeD1RestQuery(`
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
    `);
    d1PopupTableEnsured = true;
  } catch (err) {
    console.warn('[D1 REST POPUP TABLE WARNING]', err);
  }
}

export async function upsertPopupInD1Rest(popup: any): Promise<void> {
  if (!isD1RestConfigured()) return;
  await ensurePopupTableD1Rest();
  const now = new Date().toISOString();
  await executeD1RestQuery(
    `INSERT OR REPLACE INTO promotional_popups (
      id, title, business_name, headline, description, banner_image, logo,
      button_text, button_action_type, button_destination, popup_status, is_enabled,
      display_delay, display_frequency, start_date, end_date,
      background_color, button_color, button_text_color, text_color,
      font_family, max_width, min_height, border_radius, open_in_new_tab,
      priority, created_at, updated_at, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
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
    ]
  );
}

export async function deletePopupInD1Rest(id: string): Promise<void> {
  if (!isD1RestConfigured() || !id) return;
  await ensurePopupTableD1Rest();
  await executeD1RestQuery(`DELETE FROM promotional_popups WHERE id = ?`, [String(id)]);
}

