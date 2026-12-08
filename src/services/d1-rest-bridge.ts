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
