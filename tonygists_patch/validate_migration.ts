import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc } from 'firebase/firestore';
import { readFileSync, writeFileSync } from 'fs';

const targetConfig = {
  apiKey: "AIzaSyCHmf00dgVtjTWxC4mlwj24LPhCaIjqk6I",
  authDomain: "tonygists-smart-test-hub.firebaseapp.com",
  projectId: "tonygists-smart-test-hub",
  storageBucket: "tonygists-smart-test-hub.firebasestorage.app",
  messagingSenderId: "180689358149",
  appId: "1:180689358149:web:8569be39be96327ad1022c"
};

async function validate() {
  console.log("==================================================");
  console.log("🔍 VALIDATING MIGRATION IN TARGET PROJECT");
  console.log("==================================================");

  const backup = JSON.parse(readFileSync('./backup_tonygists_smarttest_hub.json', 'utf-8'));

  try {
    const app = initializeApp(targetConfig, 'targetValidationApp');
    const db = getFirestore(app, "ai-studio-tonygistssmartte-bf0106b2-f427-4750-82ec-28adc7be01fd");

    const report: Record<string, { expected: number; found: number; match: boolean }> = {};
    let allMatch = true;

    for (const [colName, expectedCount] of Object.entries(backup.counts as Record<string, number>)) {
      if (colName === 'exam_questions_subcollection') continue;
      try {
        const snap = await getDocs(collection(db, colName));
        const found = snap.size;
        const match = found >= expectedCount;
        if (!match) allMatch = false;
        report[colName] = { expected: expectedCount, found, match };
      } catch (err: any) {
        report[colName] = { expected: expectedCount, found: 0, match: false };
        allMatch = false;
      }
    }

    console.log("Validation Results:");
    console.table(report);
    console.log(`Overall Status: ${allMatch ? 'PASSED ✅' : 'INCOMPLETE ❌'}`);
    return { allMatch, report };
  } catch (err: any) {
    console.error("Target validation error:", err.message);
    return { allMatch: false, error: err.message };
  }
}

validate().then(() => process.exit(0)).catch(err => {
  console.error(err);
  process.exit(1);
});
