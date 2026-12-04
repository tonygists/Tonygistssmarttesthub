import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc } from 'firebase/firestore';
import { readFileSync, writeFileSync } from 'fs';

const currentConfig = JSON.parse(readFileSync('./firebase-applet-config.json', 'utf-8'));
const currentApp = initializeApp(currentConfig, 'exportSourceApp');
const currentDb = getFirestore(currentApp, currentConfig.firestoreDatabaseId);

const COLLECTIONS = [
  'users',
  'students',
  'exams',
  'questions',
  'exam_results',
  'attendance',
  'chats',
  'schools',
  'backups',
  'notifications',
  'certificates',
  'cbt_registrations',
  'certificate_requests',
  'audit_logs',
  'accessPins',
  'ai_training_qa',
  'active_sessions',
  'exam_enrollments',
  'submitted_questions',
  'forms_recycle_bin',
  'purchases',
  'subscriptions',
  'entitlements',
  'staff',
  'departments',
  'job_positions',
  'promotion_exams',
  'promotion_records',
  'trainings',
  'training_progress',
  'student_promotions',
  'promotion_audit_logs',
  'promotion_settings',
  'counters',
  'pin_audit_logs',
  'classrooms',
  'classroom_tombstones',
  'classes',
  'results',
  'attendance_config',
  'attendance_alerts',
  'attendance_audit_logs',
  'leave_requests',
  'leave_balances',
  'school_leave_configs'
];

interface ExportData {
  exportedAt: string;
  sourceProjectId: string;
  sourceDatabaseId: string;
  counts: Record<string, number>;
  collections: Record<string, Record<string, any>>;
  subcollections: {
    examQuestions: Record<string, Record<string, any>>; // examId -> { questionId -> data }
    classroomMessages?: Record<string, Record<string, any>>;
    classroomParticipants?: Record<string, Record<string, any>>;
  };
}

async function exportAll() {
  console.log('🔄 Starting Full Zero-Data-Loss Export of Former Project...');
  console.log(`Source: ${currentConfig.projectId} (${currentConfig.firestoreDatabaseId})`);

  const exportResult: ExportData = {
    exportedAt: new Date().toISOString(),
    sourceProjectId: currentConfig.projectId,
    sourceDatabaseId: currentConfig.firestoreDatabaseId,
    counts: {},
    collections: {},
    subcollections: {
      examQuestions: {}
    }
  };

  let totalDocs = 0;

  for (const col of COLLECTIONS) {
    try {
      const snap = await getDocs(collection(currentDb, col));
      if (!snap.empty) {
        exportResult.collections[col] = {};
        snap.forEach(d => {
          exportResult.collections[col][d.id] = d.data();
        });
        exportResult.counts[col] = snap.size;
        totalDocs += snap.size;
        console.log(`✅ Exported [${col}]: ${snap.size} documents`);
      }
    } catch (err: any) {
      console.error(`❌ Error exporting [${col}]:`, err.message);
    }
  }

  // Export exam questions subcollections
  console.log('⏳ Exporting /exams/{examId}/questions subcollections...');
  let totalExamQuestions = 0;
  if (exportResult.collections['exams']) {
    for (const examId of Object.keys(exportResult.collections['exams'])) {
      try {
        const qSnap = await getDocs(collection(currentDb, 'exams', examId, 'questions'));
        if (!qSnap.empty) {
          exportResult.subcollections.examQuestions[examId] = {};
          qSnap.forEach(qd => {
            exportResult.subcollections.examQuestions[examId][qd.id] = qd.data();
            totalExamQuestions++;
          });
          console.log(`  📝 Exam "${examId}": ${qSnap.size} questions`);
        }
      } catch (err: any) {
        console.error(`❌ Error exporting questions for exam ${examId}:`, err.message);
      }
    }
  }
  exportResult.counts['exam_questions_subcollection'] = totalExamQuestions;
  console.log(`✅ Total exam subcollection questions exported: ${totalExamQuestions}`);

  writeFileSync('./backup_tonygists_smarttest_hub.json', JSON.stringify(exportResult, null, 2), 'utf-8');
  console.log('\n=============================================');
  console.log(`🎉 BACKUP COMPLETE! File saved to backup_tonygists_smarttest_hub.json`);
  console.log(`Total Root Documents: ${totalDocs}`);
  console.log(`Total Subcollection Questions: ${totalExamQuestions}`);
  console.log('=============================================');
}

exportAll().then(() => process.exit(0)).catch(err => {
  console.error('Fatal export error:', err);
  process.exit(1);
});
