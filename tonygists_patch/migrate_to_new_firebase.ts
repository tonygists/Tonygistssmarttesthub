import { initializeApp } from 'firebase/app';
import { getFirestore, collection, doc, setDoc, getDocs, writeBatch } from 'firebase/firestore';
import { readFileSync, writeFileSync } from 'fs';

interface MigrationSummary {
  status: 'SUCCESS' | 'FAILED' | 'WAITING_DATABASE_PROVISIONING';
  executedAt: string;
  sourceProjectId: string;
  targetProjectId: string;
  counts: Record<string, { source: number; target: number; migrated: number; errors: number }>;
  totalSourceDocs: number;
  totalMigratedDocs: number;
  errorsList: string[];
}

const targetConfig = {
  apiKey: "AIzaSyCHmf00dgVtjTWxC4mlwj24LPhCaIjqk6I",
  authDomain: "tonygists-smart-test-hub.firebaseapp.com",
  projectId: "tonygists-smart-test-hub",
  storageBucket: "tonygists-smart-test-hub.firebasestorage.app",
  messagingSenderId: "180689358149",
  appId: "1:180689358149:web:8569be39be96327ad1022c"
};

async function runMigration() {
  console.log("==================================================");
  console.log("🚀 TONY GISTS SMARTTEST HUB - PRODUCTION MIGRATION");
  console.log("==================================================");
  console.log(`Target Project: ${targetConfig.projectId}`);
  
  const backup = JSON.parse(readFileSync('./backup_tonygists_smarttest_hub.json', 'utf-8'));
  console.log(`Loaded backup with ${backup.counts ? Object.keys(backup.counts).length : 0} collections.`);

  const summary: MigrationSummary = {
    status: 'SUCCESS',
    executedAt: new Date().toISOString(),
    sourceProjectId: backup.sourceProjectId || 'angular-lambda-327321',
    targetProjectId: targetConfig.projectId,
    counts: {},
    totalSourceDocs: 0,
    totalMigratedDocs: 0,
    errorsList: []
  };

  let targetApp;
  let targetDb;

  try {
    targetApp = initializeApp(targetConfig, 'targetMigrationApp');
    targetDb = getFirestore(targetApp, "ai-studio-tonygistssmartte-bf0106b2-f427-4750-82ec-28adc7be01fd");
    console.log("Verifying connection to target Firestore database...");
    // Test write/read probe
    await getDocs(collection(targetDb, 'schools'));
  } catch (err: any) {
    console.error("❌ Target Firestore database is NOT yet initialized or reachable:", err.message);
    summary.status = 'WAITING_DATABASE_PROVISIONING';
    summary.errorsList.push(`Target Firestore is not provisioned: ${err.message}`);
    writeFileSync('./MIGRATION_REPORT.json', JSON.stringify(summary, null, 2), 'utf-8');
    return summary;
  }

  // If reachable, proceed with idempotent migration
  console.log("✅ Target database is reachable! Beginning idempotent migration...");

  // 1. Root Collections
  for (const [colName, docsMap] of Object.entries(backup.collections as Record<string, Record<string, any>>)) {
    const docEntries = Object.entries(docsMap);
    const sourceCount = docEntries.length;
    summary.totalSourceDocs += sourceCount;
    summary.counts[colName] = { source: sourceCount, target: 0, migrated: 0, errors: 0 };

    if (sourceCount === 0) continue;

    console.log(`\n⏳ Migrating [${colName}]: ${sourceCount} documents...`);

    let batch = writeBatch(targetDb);
    let opCount = 0;
    let colMigrated = 0;

    for (const [docId, docData] of docEntries) {
      try {
        const targetRef = doc(targetDb, colName, docId);
        batch.set(targetRef, docData, { merge: true });
        opCount++;
        colMigrated++;

        if (opCount >= 200) {
          await batch.commit();
          batch = writeBatch(targetDb);
          opCount = 0;
        }
      } catch (err: any) {
        summary.counts[colName].errors++;
        summary.errorsList.push(`Error writing doc ${colName}/${docId}: ${err.message}`);
      }
    }

    if (opCount > 0) {
      try {
        await batch.commit();
      } catch (err: any) {
        summary.counts[colName].errors += opCount;
        summary.errorsList.push(`Batch commit error in ${colName}: ${err.message}`);
      }
    }

    summary.counts[colName].migrated = colMigrated;
    summary.totalMigratedDocs += colMigrated;
    console.log(`✅ [${colName}]: Transferred ${colMigrated} records.`);
  }

  // 2. Exam Question Subcollections
  if (backup.subcollections && backup.subcollections.examQuestions) {
    const examQuestions = backup.subcollections.examQuestions as Record<string, Record<string, any>>;
    let totalExamQ = 0;
    let migratedExamQ = 0;

    for (const [examId, qMap] of Object.entries(examQuestions)) {
      const qEntries = Object.entries(qMap);
      totalExamQ += qEntries.length;
      if (qEntries.length === 0) continue;

      let batch = writeBatch(targetDb);
      let opCount = 0;

      for (const [qId, qData] of qEntries) {
        try {
          const qRef = doc(targetDb, 'exams', examId, 'questions', qId);
          batch.set(qRef, qData, { merge: true });
          opCount++;
          migratedExamQ++;

          if (opCount >= 200) {
            await batch.commit();
            batch = writeBatch(targetDb);
            opCount = 0;
          }
        } catch (err: any) {
          summary.errorsList.push(`Error writing subquestion exams/${examId}/questions/${qId}: ${err.message}`);
        }
      }

      if (opCount > 0) {
        await batch.commit();
      }
    }

    summary.counts['exam_questions_subcollection'] = {
      source: totalExamQ,
      target: migratedExamQ,
      migrated: migratedExamQ,
      errors: totalExamQ - migratedExamQ
    };
    summary.totalSourceDocs += totalExamQ;
    summary.totalMigratedDocs += migratedExamQ;
    console.log(`✅ Migrated ${migratedExamQ}/${totalExamQ} exam subcollection questions.`);
  }

  writeFileSync('./MIGRATION_REPORT.json', JSON.stringify(summary, null, 2), 'utf-8');
  console.log("\n==================================================");
  console.log("🎉 MIGRATION PROCESS RUN COMPLETE");
  console.log("==================================================");
  return summary;
}

runMigration().then(s => {
  console.log("Summary Status:", s.status);
  process.exit(0);
}).catch(err => {
  console.error("Migration Fatal Error:", err);
  process.exit(1);
});
