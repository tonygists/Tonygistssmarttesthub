import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { readFileSync } from 'fs';

const currentConfig = JSON.parse(readFileSync('./firebase-applet-config.json', 'utf-8'));
const currentApp = initializeApp(currentConfig, 'currentApp');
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

async function inspect() {
  console.log('=== INSPECTING CURRENT DATABASE ===');
  console.log(`Project: ${currentConfig.projectId}, DB: ${currentConfig.firestoreDatabaseId}`);

  let totalDocs = 0;
  const counts: Record<string, number> = {};

  for (const col of COLLECTIONS) {
    try {
      const snap = await getDocs(collection(currentDb, col));
      if (!snap.empty) {
        counts[col] = snap.size;
        totalDocs += snap.size;
        console.log(`Collection [${col}]: ${snap.size} documents`);
      }
    } catch (e: any) {
      console.log(`Error reading [${col}]:`, e.message);
    }
  }

  // Also check subcollections of exams
  try {
    const examsSnap = await getDocs(collection(currentDb, 'exams'));
    let totalExamQuestions = 0;
    for (const examDoc of examsSnap.docs) {
      const qSnap = await getDocs(collection(currentDb, 'exams', examDoc.id, 'questions'));
      if (!qSnap.empty) {
        totalExamQuestions += qSnap.size;
      }
    }
    console.log(`Subcollection [exams/*/questions]: ${totalExamQuestions} questions across ${examsSnap.size} exams`);
    counts['exam_questions_subcollection'] = totalExamQuestions;
  } catch (e: any) {
    console.log('Error reading exam questions subcollections:', e.message);
  }

  // Also check classrooms subcollections
  try {
    const clsSnap = await getDocs(collection(currentDb, 'classrooms'));
    let totalMessages = 0;
    for (const clsDoc of clsSnap.docs) {
      const mSnap = await getDocs(collection(currentDb, 'classrooms', clsDoc.id, 'messages'));
      totalMessages += mSnap.size;
    }
    if (totalMessages > 0) {
      console.log(`Subcollection [classrooms/*/messages]: ${totalMessages}`);
      counts['classroom_messages'] = totalMessages;
    }
  } catch (e: any) {}

  console.log('\n=== TOTAL SUMMARY ===');
  console.log(JSON.stringify(counts, null, 2));
  console.log(`Total documents found: ${totalDocs}`);
}

inspect().then(() => process.exit(0)).catch(err => {
  console.error(err);
  process.exit(1);
});
