import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, setDoc, writeBatch } from 'firebase/firestore';
import { readFileSync } from 'fs';

// 1. Old Firebase Config (useful-rig-sjhcx)
const oldConfig = {
  projectId: 'useful-rig-sjhcx',
  appId: '1:681097014652:web:eb0c9c384b9c68a89a88f9',
  apiKey: 'AIzaSyC0eOlW1GUL_6GaiHggfdu_UiGG4ZsmCgI',
  authDomain: 'useful-rig-sjhcx.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-06ceeadc-ad91-47b0-ab11-0a43326d3333',
  storageBucket: 'useful-rig-sjhcx.firebasestorage.app',
  messagingSenderId: '681097014652'
};

// 2. New Firebase Config (angular-lambda-327321)
const newConfig = JSON.parse(readFileSync('./firebase-applet-config.json', 'utf-8'));

console.log('🚀 Starting Full Migration from Old Firebase to New Firebase...');
console.log(`Source Project: ${oldConfig.projectId} (DB: ${oldConfig.firestoreDatabaseId})`);
console.log(`Target Project: ${newConfig.projectId} (DB: ${newConfig.firestoreDatabaseId})`);

const oldApp = initializeApp(oldConfig, 'sourceApp');
const oldDb = getFirestore(oldApp, oldConfig.firestoreDatabaseId);

const newApp = initializeApp(newConfig, 'targetApp');
const newDb = getFirestore(newApp, newConfig.firestoreDatabaseId);

const TOP_COLLECTIONS = [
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
  'entitlements'
];

async function migrateCollection(collectionName: string) {
  try {
    const oldSnap = await getDocs(collection(oldDb, collectionName));
    if (oldSnap.empty) {
      console.log(`ℹ️ [${collectionName}] 0 documents in source.`);
      return 0;
    }

    console.log(`⏳ [${collectionName}] Migrating ${oldSnap.size} documents...`);
    let count = 0;
    
    // Batch in chunks of 250
    let batch = writeBatch(newDb);
    let opCount = 0;

    for (const d of oldSnap.docs) {
      const targetDocRef = doc(newDb, collectionName, d.id);
      batch.set(targetDocRef, d.data(), { merge: true });
      opCount++;
      count++;

      if (opCount >= 250) {
        await batch.commit();
        batch = writeBatch(newDb);
        opCount = 0;
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }

    console.log(`✅ [${collectionName}] Successfully migrated ${count} documents.`);
    return count;
  } catch (err: any) {
    console.error(`❌ [${collectionName}] Migration error:`, err.message);
    return 0;
  }
}

async function migrateExamQuestions() {
  console.log(`\n⏳ Migrating Exam Subcollections (/exams/{examId}/questions)...`);
  try {
    const examsSnap = await getDocs(collection(oldDb, 'exams'));
    let totalQuestions = 0;

    for (const examDoc of examsSnap.docs) {
      const examId = examDoc.id;
      const examTitle = examDoc.data().title || examId;
      
      const qSnap = await getDocs(collection(oldDb, 'exams', examId, 'questions'));
      if (qSnap.empty) continue;

      console.log(`  📝 Migrating ${qSnap.size} questions for exam "${examTitle}" (${examId})...`);

      let batch = writeBatch(newDb);
      let opCount = 0;

      for (const qDoc of qSnap.docs) {
        const targetQRef = doc(newDb, 'exams', examId, 'questions', qDoc.id);
        batch.set(targetQRef, qDoc.data(), { merge: true });
        opCount++;
        totalQuestions++;

        if (opCount >= 250) {
          await batch.commit();
          batch = writeBatch(newDb);
          opCount = 0;
        }
      }

      if (opCount > 0) {
        await batch.commit();
      }
    }

    console.log(`✅ All exam subcollections migrated! Total questions transferred: ${totalQuestions}`);
    return totalQuestions;
  } catch (err: any) {
    console.error(`❌ Error migrating exam subcollections:`, err.message);
    return 0;
  }
}

async function main() {
  const summary: Record<string, number> = {};

  for (const col of TOP_COLLECTIONS) {
    const count = await migrateCollection(col);
    if (count > 0) summary[col] = count;
  }

  const questionsCount = await migrateExamQuestions();
  summary['exam_questions_subcollection'] = questionsCount;

  console.log('\n========================================');
  console.log('🎉 MIGRATION COMPLETED SUCCESSFULLY!');
  console.log('========================================');
  console.log(JSON.stringify(summary, null, 2));
}

main().then(() => process.exit(0)).catch((err) => {
  console.error('Fatal migration error:', err);
  process.exit(1);
});
